import { Plugin } from "@opencode/plugin";
import { fetchCopilotUsage, formatUsage, getRefreshToken, isTuiSession } from "./usage.js";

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
    await context.command.transform((editor) => {
      editor.add({
        name: "copilot-usage-chat",
        description: "Desktop: post GitHub Copilot premium requests usage in the chat (no model call)",
        async execute({ sessionID, delivery }) {
          if (await isTuiSession(sessionID)) return;
          await context.session.synthetic({
            sessionID,
            delivery,
            resume: false,
            description: "GitHub Copilot usage",
            text: await usageReport(),
          });
        },
      });
    });
  },
});
