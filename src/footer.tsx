// Loaded as source by the OpenCode host (JSX is transpiled there); excluded from the tsc build.
const COPILOT_PROVIDER_PREFIX = "github-copilot";

export function registerFooter(
  context: any,
  state: { line: string; detail: string; percentage: number; notice: string },
  settings: { display: string },
  modelCost: () => { name: string; detail: string } | null,
): () => void {
  const usingCopilot = () =>
    context.ui.model.current()?.providerID?.startsWith(COPILOT_PROVIDER_PREFIX) ?? false;

  const stopFooter = context.ui.slot({
    append: "prompt.footer.status",
    render: () => <text>{usingCopilot() && settings.display !== "sidebar" ? state.line : ""}</text>,
  });
  const level = () => (state.percentage >= 90 ? "error" : state.percentage >= 75 ? "warning" : "info");
  const FALLBACK = { error: "#ef4444", warning: "#f59e0b", info: "#60a5fa" };
  const accentColor = () => {
    const themed = context.theme?.[level()];
    return typeof themed === "string" ? themed : FALLBACK[level()];
  };
  const stopSidebar = context.ui.slot({
    append: "sidebar.content",
    render: () => {
      if (settings.display === "footer") return <box />;
      const [bar = "", counts = ""] = state.detail.split("\n");
      return (
        <box flexDirection="column" paddingTop={1}>
          <text fg={accentColor()}>Copilot AI Credits</text>
          <text fg={accentColor()}>{state.detail ? bar : "Waiting for usage..."}</text>
          <text fg="#9ca3af">{counts}</text>
          {state.notice ? <text fg="#f59e0b">{state.notice}</text> : null}
          {modelCost() ? <text fg="#9ca3af">{modelCost()!.name}</text> : null}
          {modelCost() ? <text fg="#9ca3af">{modelCost()!.detail}</text> : null}
        </box>
      );
    },
  });
  return () => {
    stopFooter();
    stopSidebar();
  };
}
