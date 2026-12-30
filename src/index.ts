import { Plugin } from "@opencode/plugin";
import {
  fetchCopilotUsage,
  consumeUsageRefreshRequest,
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

    return () => {
      clearInterval(requestTimer);
      void rpc.dispose();
    };
  },
});
