import { Plugin } from "@opencode/plugin";
import {
  fetchCopilotUsage,
  formatUsage,
  formatUsageLine,
  consumeUsageRefreshRequest,
  isTuiSession,
  writeUsageSnapshot,
  type CopilotUsage,
} from "./usage.js";

type UsageResult =
  | { state: "ready"; usage: CopilotUsage }
  | { state: "missing-auth" | "unsupported-auth" | "unavailable" };

const REFRESH_REQUEST_POLL_MS = 500;

export default Plugin.define({
  id: "opencode-copilot-usage",
  async setup(context) {
    let inFlight: Promise<UsageResult> | undefined;

    const refreshUsage = (): Promise<UsageResult> => {
      if (inFlight) return inFlight;

      const request = (async (): Promise<UsageResult> => {
        const requestStartedAt = Date.now();
        const writeStatus = async (state: "missing-auth" | "unsupported-auth" | "unavailable") =>
          writeUsageSnapshot({ state, updatedAt: Date.now(), requestStartedAt });
        await writeUsageSnapshot({
          state: "loading",
          updatedAt: requestStartedAt,
          requestStartedAt,
        });

        try {
          const connection = await context.integration.connection.active("github-copilot");
          if (!connection) {
            await writeStatus("missing-auth");
            return { state: "missing-auth" };
          }

          const credential = await context.integration.connection.resolve(connection);
          if (!credential) {
            await writeStatus("missing-auth");
            return { state: "missing-auth" };
          }

          if (credential.type !== "oauth") {
            await writeStatus("unsupported-auth");
            return { state: "unsupported-auth" };
          }

          const token = credential.refresh;
          if (!token) {
            await writeStatus("missing-auth");
            return { state: "missing-auth" };
          }

          const usage = await fetchCopilotUsage(token);
          if (!usage) {
            await writeStatus("unavailable");
            return { state: "unavailable" };
          }

          await writeUsageSnapshot({
            state: "ready",
            updatedAt: Date.now(),
            requestStartedAt,
            usage,
          });
          return { state: "ready", usage };
        } catch {
          // Do not log error objects: credential/API errors may contain sensitive request details.
          console.error("[copilot-usage] Failed to refresh GitHub Copilot usage");
          await writeStatus("unavailable");
          return { state: "unavailable" };
        }
      })();

      inFlight = request;
      void request.finally(() => {
        if (inFlight === request) inFlight = undefined;
      });
      return request;
    };

    const requestTimer = setInterval(() => {
      void consumeUsageRefreshRequest().then((requested) => {
        if (requested) void refreshUsage();
      });
    }, REFRESH_REQUEST_POLL_MS);

    // The desktop GUI cannot reach credentials, so it asks the server for the numbers only.
    const rpc = await context.rpc.register(
      {
        id: "copilot-usage",
        methods: {
          usage: {
            input: { type: "object", additionalProperties: false },
            output: { type: "object" },
          },
        },
        events: {},
      },
      { usage: async () => ({ ...(await refreshUsage()) }) },
    );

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
              : result.state === "unsupported-auth"
                ? "Copilot: unsupported credential type"
                : "Copilot: failed to fetch quota";
          const text = result.state === "ready"
            ? `GitHub Copilot AI credits\n${formatUsage(result.usage)}`
            : result.state === "missing-auth"
              ? "Not authenticated with GitHub Copilot in OpenCode"
              : result.state === "unsupported-auth"
                ? "GitHub Copilot is connected with a credential type this plugin cannot use; reconnect using /connect"
                : "Failed to fetch GitHub Copilot quota";
          await context.session.synthetic({ sessionID, delivery, resume: false, description: summary, text });
        },
      });
    });

    return () => {
      clearInterval(requestTimer);
      void rpc.dispose();
    };
  },
});
