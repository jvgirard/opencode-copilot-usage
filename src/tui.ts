import { Plugin } from "@opencode/plugin/tui";
import { copilotModelCosts, formatModelCost } from "./models.js";
import {
  cleanupStaleMarkers,
  formatSnapshotAge,
  formatUsage,
  formatUsageLine,
  markTuiSession,
  readUsageSnapshot,
  requestUsageRefresh,
  type UsageSnapshot,
} from "./usage.js";

interface AssistantInfo {
  role?: string;
  providerID?: string;
}

const GITHUB_COPILOT_PREFIX = "github-copilot";
const SNAPSHOT_WAIT_MS = 12_000;
const SNAPSHOT_POLL_MS = 250;
const FOOTER_POLL_MS = 15_000;
// GitHub's quota counter lags behind the completed response, so retry while the value is unchanged.
const POST_RESPONSE_RETRY_MS = [5_000, 15_000, 30_000, 60_000, 120_000];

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
      initial: { line: "", detail: "", percentage: 0, stale: false, notice: "" },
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
    // Set when the server did not answer the last refresh request; a failed fetch is recorded in the snapshot itself.
    let serverUnresponsive = false;
    const updateFooter = (snapshot: Extract<UsageSnapshot, { state: "ready" }>) =>
      setFooterState((draft) => {
        const { usage, updatedAt } = snapshot;
        const stale = serverUnresponsive || snapshot.refreshFailedAt !== undefined;
        draft.line = `${formatUsageLine(usage)}${stale ? " • stale" : ""}`;
        draft.detail = formatUsage(usage);
        draft.percentage = usage.percentage;
        draft.stale = stale;
        draft.notice = stale ? `Last refresh failed; value from ${formatSnapshotAge(updatedAt)} ago` : "";
      });
    const clearFooter = () =>
      setFooterState((draft) => {
        draft.line = "";
        draft.detail = "";
        draft.percentage = 0;
        draft.stale = false;
        draft.notice = "";
      });
    let footerSyncInFlight = false;
    const syncFooterFromSnapshot = async () => {
      if (footerSyncInFlight) return;
      footerSyncInFlight = true;
      try {
        const snapshot = await readUsageSnapshot();
        if (snapshot?.state === "ready") updateFooter(snapshot);
        else if (snapshot?.state === "missing-auth" || snapshot?.state === "unsupported-auth") clearFooter();
      } finally {
        footerSyncInFlight = false;
      }
    };
    void syncFooterFromSnapshot();
    const footerTimer = setInterval(() => void syncFooterFromSnapshot(), FOOTER_POLL_MS);

    const completedAt = (snapshot: NonNullable<Awaited<ReturnType<typeof readUsageSnapshot>>>) =>
      Math.max(snapshot.updatedAt, snapshot.state === "ready" ? snapshot.refreshFailedAt ?? 0 : 0);
    const readSnapshotAfter = async (requestedAt: number) => {
      const deadline = Date.now() + SNAPSHOT_WAIT_MS;
      let snapshot = await readUsageSnapshot();
      while (
        (!snapshot || snapshot.state === "loading" || completedAt(snapshot) < requestedAt) &&
        Date.now() < deadline
      ) {
        await new Promise((resolve) => setTimeout(resolve, SNAPSHOT_POLL_MS));
        snapshot = await readUsageSnapshot();
      }
      return snapshot;
    };

    const reportRefreshProblem = async (snapshot: Awaited<ReturnType<typeof readUsageSnapshot>>, refreshed: boolean) => {
      if (!snapshot) {
        context.ui.toast.show({
          title: "Copilot Usage",
          message: "No usage snapshot is available yet. Check that the server plugin (index.ts) is installed, then try again shortly.",
          variant: "warning",
          duration: 5000,
        });
        return;
      }

      if (snapshot.state === "missing-auth") {
        context.ui.toast.show({
          title: "Copilot Usage",
          message: "GitHub Copilot is not connected in OpenCode; use /connect to sign in",
          variant: "warning",
          duration: 5000,
        });
        clearFooter();
        return;
      }

      if (snapshot.state === "unsupported-auth") {
        context.ui.toast.show({
          title: "Copilot Usage",
          message: "GitHub Copilot is connected with an unsupported credential type; reconnect using /connect",
          variant: "warning",
          duration: 5000,
        });
        clearFooter();
        return;
      }

      if (snapshot.state === "loading") {
        context.ui.toast.show({
          title: "Copilot Usage",
          message: "No refreshed usage result is available yet; the server may be unavailable. Try again shortly.",
          variant: "warning",
          duration: 5000,
        });
        return;
      }

      if (snapshot.state === "unavailable") {
        context.ui.toast.show({
          title: "Copilot Usage",
          message: "Failed to fetch quota",
          variant: "warning",
          duration: 5000,
        });
        return;
      }

      updateFooter(snapshot);
      const failedRefresh = refreshed && snapshot.refreshFailedAt !== undefined;
      if (refreshed && !failedRefresh) return;
      context.ui.toast.show({
        title: "Copilot Usage",
        message: `${failedRefresh ? "Failed to fetch quota" : "Refresh did not complete"}; showing the last known value from ${formatSnapshotAge(snapshot.updatedAt)} ago`,
        variant: "warning",
        duration: 5000,
      });
    };

    const refreshUsage = async (manual = false) => {
      const requestedAt = Date.now();
      try {
        await requestUsageRefresh();
      } catch {
        if (manual) {
          context.ui.toast.show({
            title: "Copilot Usage",
            message: "Could not request a server-side usage refresh",
            variant: "warning",
            duration: 5000,
          });
        }
        return;
      }

      const snapshot = await readSnapshotAfter(requestedAt);
      const refreshed = Boolean(snapshot && snapshot.state !== "loading" && completedAt(snapshot) >= requestedAt);
      serverUnresponsive = !refreshed;
      if (snapshot?.state === "ready") updateFooter(snapshot);
      else if (snapshot?.state === "missing-auth" || snapshot?.state === "unsupported-auth") clearFooter();
      if (manual) await reportRefreshProblem(snapshot, refreshed);
    };

    void refreshUsage();

    let followUpTimers: ReturnType<typeof setTimeout>[] = [];
    const usedOf = (snapshot: UsageSnapshot | null) => (snapshot?.state === "ready" ? snapshot.usage.used : null);
    const refreshAfterResponse = async () => {
      for (const timer of followUpTimers) clearTimeout(timer);
      followUpTimers = [];
      const before = usedOf(await readUsageSnapshot());
      await refreshUsage();
      if (usedOf(await readUsageSnapshot()) !== before) return;
      const retry = (index: number) => {
        if (index >= POST_RESPONSE_RETRY_MS.length) return;
        const timer = setTimeout(async () => {
          await refreshUsage();
          if (usedOf(await readUsageSnapshot()) === before) retry(index + 1);
        }, POST_RESPONSE_RETRY_MS[index] - (index > 0 ? POST_RESPONSE_RETRY_MS[index - 1] : 0));
        followUpTimers.push(timer);
      };
      retry(0);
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

    const isCopilotSession = async (sessionID: string): Promise<boolean> => {
      if (context.ui.model.current()?.providerID?.startsWith(GITHUB_COPILOT_PREFIX)) return true;
      try {
        await Promise.race([
          context.data.session.message.sync(sessionID),
          new Promise((resolve) => setTimeout(resolve, 3_000)),
        ]);
        const assistant = latestAssistant(context.data.session.message.list(sessionID) ?? []);
        return Boolean(assistant?.providerID?.startsWith(GITHUB_COPILOT_PREFIX));
      } catch {
        return false;
      }
    };

    const checkSession = async (sessionID: string) => {
      const now = Date.now();
      if (inFlight.has(sessionID) || now - (recentlyTriggered.get(sessionID) ?? 0) < 1000) return;
      inFlight.add(sessionID);
      recentlyTriggered.set(sessionID, now);

      try {
        if (await isCopilotSession(sessionID)) await refreshAfterResponse();
      } catch (error) {
        console.error("[copilot-usage] Failed to process idle session:", error);
      } finally {
        inFlight.delete(sessionID);
      }
    };

    const stopStatus = context.data.on("session.status", (event) => {
      if (event.data.status.type === "idle") void checkSession(event.data.sessionID);
    });
    const stopSucceeded = context.data.on("session.execution.succeeded", (event) => {
      void checkSession(event.data.sessionID);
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
      clearInterval(footerTimer);
      for (const t of followUpTimers) clearTimeout(t);
      stopFooter();
      stopStatus();
      stopIdle();
      stopSucceeded();
    };
  },
});
