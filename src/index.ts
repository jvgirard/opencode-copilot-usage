import { Plugin } from "@opencode/plugin";
import { fetchCopilotUsage, formatUsage, formatUsageLine, getRefreshToken, isTuiSession } from "./usage.js";

async function usageReport(): Promise<{ summary: string; text: string }> {
  const token = await getRefreshToken();
  if (!token) return { summary: "Copilot: not authenticated", text: "Not authenticated with GitHub Copilot" };
  const usage = await fetchCopilotUsage(token);
  if (!usage) return { summary: "Copilot: failed to fetch quota", text: "Failed to fetch GitHub Copilot quota" };
  return { summary: formatUsageLine(usage), text: `GitHub Copilot premium requests\n${formatUsage(usage)}` };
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
          const { summary, text } = await usageReport();
          await context.session.synthetic({ sessionID, delivery, resume: false, description: summary, text });
        },
      });
    });
  },
});
