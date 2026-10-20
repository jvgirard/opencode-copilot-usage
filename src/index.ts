import { Plugin } from "@opencode/plugin";
import { fetchCopilotUsage, formatUsage, getRefreshToken, isTuiSession } from "./usage.js";

const TOOL_NAME = "copilot_usage";

async function usageReport(): Promise<string> {
  const token = await getRefreshToken();
  if (!token) return "Not authenticated with GitHub Copilot";
  const usage = await fetchCopilotUsage(token);
  if (!usage) return "Failed to fetch GitHub Copilot quota";
  return `GitHub Copilot premium requests\n${formatUsage(usage)}`;
}

export default Plugin.define({
  id: "opencode-copilot-usage-toast",
  async setup(context) {
    await context.tool.transform((editor) => {
      editor.add({
        name: TOOL_NAME,
        description:
          "Show the user's GitHub Copilot premium requests quota (used, total and remaining). Takes no arguments.",
        input: { type: "object", properties: {}, additionalProperties: false },
        async execute(_input, { sessionID }) {
          if (await isTuiSession(sessionID)) {
            return { content: "Not available in the TUI: usage is shown as a toast there." };
          }
          return { content: await usageReport() };
        },
      });
    });

    await context.command.transform((editor) => {
      editor.add({
        name: "copilot-usage-chat",
        description: "Desktop: post GitHub Copilot premium requests usage in the chat",
        async execute({ sessionID, delivery }) {
          if (await isTuiSession(sessionID)) return;
          await context.session.prompt({
            sessionID,
            delivery,
            text: `Call the ${TOOL_NAME} tool and reply with its output verbatim, with no extra commentary.`,
          });
        },
      });
    });
  },
});
