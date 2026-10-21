import { Plugin } from "@opencode/plugin";
import {
  fetchCopilotUsage,
  formatUsage,
  formatUsageLine,
  isTuiSession,
  writeUsageSnapshot,
  type CopilotUsage,
} from "./usage.js";

type UsageResult =
  | { state: "ready"; usage: CopilotUsage }
  | { state: "missing-auth" | "unavailable" };

const REFRESH_INTERVAL_MS = 5 * 60 * 1000;

export default Plugin.define({
  id: "opencode-copilot-usage",
  async setup(context) {
    let inFlight: Promise<UsageResult> | undefined;

    const refreshUsage = (): Promise<UsageResult> => {
      if (inFlight) return inFlight;

      const request = (async (): Promise<UsageResult> => {
        const updatedAt = Date.now();
        await writeUsageSnapshot({ state: "loading", updatedAt });

        try {
          const connection = await context.integration.connection.active("github-copilot");
          const credential = connection ? await context.integration.connection.resolve(connection) : undefined;
          const token = credential?.type === "oauth" ? credential.refresh : undefined;

          if (!token) {
            await writeUsageSnapshot({ state: "missing-auth", updatedAt: Date.now() });
            return { state: "missing-auth" };
          }

          const usage = await fetchCopilotUsage(token);
          if (!usage) {
            await writeUsageSnapshot({ state: "unavailable", updatedAt: Date.now() });
            return { state: "unavailable" };
          }

          await writeUsageSnapshot({ state: "ready", updatedAt: Date.now(), usage });
          return { state: "ready", usage };
        } catch (error) {
          console.error("[copilot-usage] Failed to resolve the GitHub Copilot credential:", error);
          await writeUsageSnapshot({ state: "unavailable", updatedAt: Date.now() });
          return { state: "unavailable" };
        }
      })();

      inFlight = request;
      void request.finally(() => {
        if (inFlight === request) inFlight = undefined;
      });
      return request;
    };

    void refreshUsage();
    const refreshTimer = setInterval(() => void refreshUsage(), REFRESH_INTERVAL_MS);

    await context.command.transform((editor) => {
      editor.add({
        name: "copilot-usage-chat",
        description: "Desktop: post GitHub Copilot AI credits usage in the chat (no model call)",
        async execute({ sessionID, delivery }) {
          if (await isTuiSession(sessionID)) return;
          const result = await refreshUsage();
          const summary = result.state === "ready"
            ? formatUsageLine(result.usage)
            : result.state === "missing-auth"
              ? "Copilot: not authenticated"
              : "Copilot: failed to fetch quota";
          const text = result.state === "ready"
            ? `GitHub Copilot AI credits\n${formatUsage(result.usage)}`
            : result.state === "missing-auth"
              ? "Not authenticated with GitHub Copilot in OpenCode"
              : "Failed to fetch GitHub Copilot quota";
          await context.session.synthetic({ sessionID, delivery, resume: false, description: summary, text });
        },
      });
    });

    return () => clearInterval(refreshTimer);
  },
});
