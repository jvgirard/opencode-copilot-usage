import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { Plugin } from "@opencode/plugin/tui";

interface QuotaSnapshot {
  entitlement: number;
  remaining: number;
  unlimited: boolean;
}

interface CopilotUserResponse {
  quota_snapshots?: {
    premium_interactions?: QuotaSnapshot;
  };
}

interface OpenCodeAuth {
  "github-copilot"?: {
    refresh?: string;
  };
}

interface AssistantInfo {
  role?: string;
  providerID?: string;
}

const GITHUB_COPILOT_PREFIX = "github-copilot";

async function getRefreshToken(): Promise<string | null> {
  try {
    const authPath = join(homedir(), ".local", "share", "opencode", "auth.json");
    const content = await readFile(authPath, "utf8");
    const auth = JSON.parse(content) as OpenCodeAuth;
    return auth["github-copilot"]?.refresh ?? null;
  } catch {
    return null;
  }
}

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

async function fetchCopilotUsage(token: string) {
  try {
    const response = await fetch("https://api.github.com/copilot_internal/user", {
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
    });

    if (!response.ok) return null;

    const data = (await response.json()) as CopilotUserResponse;
    const premium = data.quota_snapshots?.premium_interactions;
    if (!premium || premium.unlimited || premium.entitlement <= 0) return null;

    return {
      used: premium.entitlement - premium.remaining,
      quota: premium.entitlement,
      remaining: premium.remaining,
    };
  } catch (error) {
    console.error("[copilot-usage] Failed to fetch usage:", error);
    return null;
  }
}

function progressBar(used: number, total: number, width = 20): string {
  const percentage = Math.max(0, Math.min(100, Math.round((used / total) * 100)));
  const filled = Math.round((percentage / 100) * width);
  return `${"█".repeat(filled)}${"░".repeat(width - filled)}`;
}

function displayNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export default Plugin.define({
  id: "opencode-copilot-usage-toast",
  async setup(context) {
    const token = await getRefreshToken();
    let authWarningShown = false;
    const inFlight = new Set<string>();
    const recentlyTriggered = new Map<string, number>();

    const showUsage = async () => {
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

      const { used, quota, remaining } = usage;
      const percentage = (used / quota) * 100;
      const variant = percentage >= 90 ? "error" : percentage >= 75 ? "warning" : "info";
      context.ui.toast.show({
        title: "Copilot Premium Requests",
        message: `${progressBar(used, quota)} ${displayNumber(percentage)}%\n${displayNumber(used)}/${quota} • ${displayNumber(remaining)} left`,
        variant,
        duration: 8000,
      });
    };

    const checkSession = async (sessionID: string) => {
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
          title: "Show GitHub Copilot usage",
          group: "Copilot",
          palette: true,
          slash: { name: "copilot-usage" },
          enabled: () => true,
          run: () => showUsage(),
        },
      ],
      bindings: ["opencode-copilot-usage-toast.show"],
    }));

    return () => {
      stopStatus();
      stopIdle();
    };
  },
});
