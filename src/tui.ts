import { Plugin } from "@opencode/plugin/tui";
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
  id: "opencode-copilot-usage-toast",
  async setup(context) {
    let authWarningShown = false;
    const inFlight = new Set<string>();
    const recentlyTriggered = new Map<string, number>();

    const [footerState, setFooterState] = context.storage.memory("copilot-usage-footer", {
      initial: { line: "", detail: "", percentage: 0 },
    });
    const DISPLAY_MODES = ["both", "footer", "sidebar"] as const;
    const [settings, setSettings] = context.storage.store("copilot-usage-settings", {
      initial: { display: "both" as string },
    });
    let stopFooter: () => void = () => {};
    try {
      const mod = await import(new URL("../src/footer.tsx", import.meta.url).href);
      stopFooter = mod.registerFooter(context, footerState, settings);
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

    const showUsage = async () => {
      const token = await getRefreshToken();
      if (!token) {
        if (!authWarningShown) {
          context.ui.toast.show({
            title: "Copilot Usage",
            message: "Not authenticated with GitHub Copilot",
            variant: "warning",
            duration: 5000,
          });
          authWarningShown = true;
        }
        return;
      }

      const usage = await fetchCopilotUsage(token);
      if (!usage) {
        context.ui.toast.show({
          title: "Copilot Usage",
          message: "Failed to fetch quota",
          variant: "warning",
          duration: 5000,
        });
        return;
      }

      updateFooter(usage);
      const { percentage } = usage;
      const variant = percentage >= 90 ? "error" : percentage >= 75 ? "warning" : "info";
      context.ui.toast.show({
        title: "Copilot Premium Requests",
        message: formatUsage(usage),
        variant,
        duration: 8000,
      });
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
        if (assistant?.providerID?.startsWith(GITHUB_COPILOT_PREFIX)) await showUsage();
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
          id: "opencode-copilot-usage-toast.show",
          title: "TUI: show GitHub Copilot usage as a toast",
          group: "Copilot",
          palette: true,
          slash: { name: "copilot-usage-toast" },
          enabled: () => true,
          run: () => showUsage(),
        },
        {
          id: "opencode-copilot-usage-toast.display",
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
      bindings: ["opencode-copilot-usage-toast.show"],
    }));

    return () => {
      clearInterval(timer);
      stopFooter();
      stopStatus();
      stopIdle();
    };
  },
});
