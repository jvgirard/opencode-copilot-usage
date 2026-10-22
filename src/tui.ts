import { Plugin } from "@opencode/plugin/tui";
import { copilotModelCosts, formatModelCost } from "./models.js";
import { cleanupStaleMarkers, fetchCopilotUsage, formatUsage, formatUsageLine, getRefreshToken, markTuiSession } from "./usage.js";

interface AssistantInfo {
  role?: string;
  providerID?: string;
}

const GITHUB_COPILOT_PREFIX = "github-copilot";

function latestAssistant(messages: readonly unknown[]): AssistantInfo | null {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (!message || typeof message !== "object") continue;

    const record = message as { info?: AssistantInfo };
    const info = record.info && typeof record.info === "object" ? record.info : (message as AssistantInfo);
    if (info.role === "assistant" && typeof info.providerID === "string") return info;
  }
  return null;
}

export default Plugin.define({
  id: "opencode-copilot-usage",
  async setup(context) {
    const inFlight = new Set<string>();
    const recentlyTriggered = new Map<string, number>();

    const [footerState, setFooterState] = context.storage.memory("copilot-usage-footer", {
      initial: { line: "", detail: "", percentage: 0 },
    });
    const DEFAULT_EFFORT = "__default__";
    const DISPLAY_MODES = ["both", "footer", "sidebar"] as const;
    const [settings, setSettings] = context.storage.store("copilot-usage-settings", {
      initial: { display: "both" as string },
    });
    const currentModelCost = (): { name: string; detail: string } | null => {
      const current = context.ui.model.current();
      if (!current) return null;
      const costs = copilotModelCosts(context.data.location.model.list() ?? []);
      const found = costs.find((cost) => cost.modelID === current.modelID);
      return found ? { name: found.name, detail: formatModelCost(found) } : null;
    };
    let stopFooter: () => void = () => {};
    try {
      const mod = await import(new URL("../src/footer.tsx", import.meta.url).href);
      stopFooter = mod.registerFooter(context, footerState, settings, currentModelCost);
    } catch (error) {
      console.error("[copilot-usage] Footer indicator unavailable:", error);
    }
    const updateFooter = (usage: Parameters<typeof formatUsageLine>[0]) =>
      setFooterState((draft) => {
        draft.line = formatUsageLine(usage);
        draft.detail = formatUsage(usage);
        draft.percentage = usage.percentage;
      });
    void getRefreshToken()
      .then((token) => (token ? fetchCopilotUsage(token) : null))
      .then((usage) => usage && updateFooter(usage));

    const refreshUsage = async (manual = false) => {
      const token = await getRefreshToken();
      const usage = token ? await fetchCopilotUsage(token) : null;
      if (usage) {
        updateFooter(usage);
        return;
      }
      if (manual) {
        context.ui.toast.show({
          title: "Copilot Usage",
          message: token ? "Failed to fetch quota" : "Not authenticated with GitHub Copilot",
          variant: "warning",
          duration: 5000,
        });
      }
    };

    const currentSessionID = (): string | null => {
      const route = context.ui.router.current() as { type?: string; sessionID?: string };
      return route.type === "session" && route.sessionID ? route.sessionID : null;
    };
    const heartbeat = () => {
      const id = currentSessionID();
      if (id) void markTuiSession(id);
    };
    void cleanupStaleMarkers();
    heartbeat();
    const timer = setInterval(heartbeat, 10_000);

    const checkSession = async (sessionID: string) => {
      if (sessionID !== currentSessionID()) return;
      const now = Date.now();
      if (inFlight.has(sessionID) || now - (recentlyTriggered.get(sessionID) ?? 0) < 1000) return;
      inFlight.add(sessionID);
      recentlyTriggered.set(sessionID, now);

      try {
        await context.data.session.message.sync(sessionID);
        const messages = context.data.session.message.list(sessionID) ?? [];
        const assistant = latestAssistant(messages);
        if (assistant?.providerID?.startsWith(GITHUB_COPILOT_PREFIX)) await refreshUsage();
      } catch (error) {
        console.error("[copilot-usage] Failed to process idle session:", error);
      } finally {
        inFlight.delete(sessionID);
      }
    };

    const stopStatus = context.data.on("session.status", (event) => {
      if (event.data.status.type === "idle") void checkSession(event.data.sessionID);
    });
    const stopIdle = context.data.on("session.idle", (event) => {
      void checkSession(event.data.sessionID);
    });

    context.keymap.layer(() => ({
      mode: "global",
      priority: 10,
      commands: [
        {
          id: "opencode-copilot-usage.refresh",
          title: "TUI: refresh GitHub Copilot usage",
          group: "Copilot",
          palette: true,
          slash: { name: "copilot-usage-refresh" },
          enabled: () => true,
          run: () => refreshUsage(true),
        },
        {
          id: "opencode-copilot-usage.models",
          title: "TUI: compare GitHub Copilot model costs (AI credits per 1M tokens)",
          group: "Copilot",
          palette: true,
          slash: { name: "copilot-usage-models" },
          enabled: () => true,
          run: async () => {
            await context.data.location.model.sync();
            const costs = copilotModelCosts(context.data.location.model.list() ?? []);
            if (costs.length === 0) {
              context.ui.toast.show({
                title: "Copilot Usage",
                message: "No GitHub Copilot model costs available",
                variant: "warning",
                duration: 5000,
              });
              return;
            }
            const current = context.ui.model.current()?.modelID;
            const picked = await context.ui.dialog.select({
              title: "Copilot model cost (AI credits per 1M tokens). Select to switch this session",
              placeholder: "Search models",
              current,
              options: costs.map((cost) => ({
                title: cost.name,
                value: cost.modelID,
                description: formatModelCost(cost),
              })),
            });
            const target = costs.find((cost) => cost.modelID === picked);
            if (!target || target.modelID === current) return;

            let variant: string | undefined;
            if (target.variants.length > 0) {
              const picked = await context.ui.dialog.select({
                title: `Thinking effort for ${target.name}`,
                placeholder: "Search effort levels",
                options: [
                  { title: "Model default", value: DEFAULT_EFFORT },
                  ...target.variants.map((id) => ({ title: id, value: id })),
                ],
              });
              if (picked === undefined) return;
              variant = picked === DEFAULT_EFFORT ? undefined : picked;
            }

            const sessionID = currentSessionID();
            if (!sessionID) {
              context.ui.toast.show({
                title: "Copilot Usage",
                message: "Open a session to switch its model",
                variant: "warning",
                duration: 5000,
              });
              return;
            }
            try {
              await context.client.session.switchModel({
                sessionID,
                model: { id: target.modelID, providerID: target.providerID, ...(variant ? { variant } : {}) },
              } as never);
              context.ui.toast.show({
                title: "Copilot Usage",
                message: `Session model: ${target.name}${variant ? ` (${variant})` : ""}`,
                variant: "success",
                duration: 4000,
              });
            } catch (error) {
              console.error("[copilot-usage] Failed to switch model:", error);
              context.ui.toast.show({
                title: "Copilot Usage",
                message: "Failed to switch the session model",
                variant: "warning",
                duration: 5000,
              });
            }
          },
        },
        {
          id: "opencode-copilot-usage.display",
          title: "TUI: change where Copilot usage is shown (footer, sidebar, both)",
          group: "Copilot",
          palette: true,
          slash: { name: "copilot-usage-display" },
          enabled: () => true,
          run: async () => {
            const index = DISPLAY_MODES.indexOf(settings.display as (typeof DISPLAY_MODES)[number]);
            const next = DISPLAY_MODES[(index + 1) % DISPLAY_MODES.length];
            await setSettings((draft) => {
              draft.display = next;
            });
            context.ui.toast.show({
              title: "Copilot Usage",
              message: `Showing usage in: ${next}`,
              variant: "info",
              duration: 4000,
            });
          },
        },
      ],
      bindings: ["opencode-copilot-usage.refresh"],
    }));

    return () => {
      clearInterval(timer);
      stopFooter();
      stopStatus();
      stopIdle();
    };
  },
});
