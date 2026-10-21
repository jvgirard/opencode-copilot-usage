// Loaded as source by the OpenCode host (JSX is transpiled there); excluded from the tsc build.
const COPILOT_PROVIDER_PREFIX = "github-copilot";

export function registerFooter(context: any, state: { line: string }): () => void {
  const usingCopilot = () =>
    context.ui.model.current()?.providerID?.startsWith(COPILOT_PROVIDER_PREFIX) ?? false;

  return context.ui.slot({
    append: "prompt.footer.status",
    render: () => <text>{usingCopilot() ? state.line : ""}</text>,
  });
}
