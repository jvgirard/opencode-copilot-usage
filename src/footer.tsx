// Loaded as source by the OpenCode host (JSX is transpiled there); excluded from the tsc build.
export function registerFooter(context: any, state: { line: string }): () => void {
  return context.ui.slot({
    append: "prompt.footer.status",
    render: () => <text>{state.line}</text>,
  });
}
