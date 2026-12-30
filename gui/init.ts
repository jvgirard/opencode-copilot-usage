import plugin from "@opencode/plugin"
import ui from "@opencode/ui"

// GitHub's quota counter lags behind the completed response, so retry while the value is unchanged.
const RETRY_SECONDS = [5, 10, 15, 30, 60]

type Usage = { used: number; quota: number; remaining: number; percentage: number }
type Result = { state: string; usage?: Usage }

const PROBLEMS: Record<string, string> = {
  "missing-auth": "Not connected; use /connect",
  "unsupported-auth": "Unsupported credential; reconnect with /connect",
}

const format = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1))

export default plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const changed = ctx.CreateSignal()

  let usage: Usage | undefined
  let problem = ""
  let directory: string | undefined
  let pending: Promise<void> | undefined
  let round = 0

  const fetchUsage = async () => {
    const res = await Server.RpcAsync<any>("copilot-usage", "usage", {}, { directory, timeout: 15000 })
    const body = res.json
    const result: Result | undefined = body && (body.data ?? body.output ?? body)
    if (res.ok && result?.state === "ready" && result.usage) {
      usage = result.usage
      problem = ""
    } else {
      // Keep the last good value unless the account was disconnected.
      const state = result?.state ?? ""
      if (PROBLEMS[state]) usage = undefined
      problem = PROBLEMS[state] ?? "Failed to fetch quota"
      if (!res.ok) console.warn(`[copilot-usage] RPC failed with status ${res.status}`)
    }
    changed.Fire()
  }

  const refresh = () => {
    pending ??= fetchUsage()
      .catch(() => {
        problem = "Failed to fetch quota"
        changed.Fire()
      })
      .then(() => {
        pending = undefined
      })
    return pending
  }

  const refreshAfterResponse = async () => {
    const current = ++round
    const before = usage?.used
    await refresh()
    for (const seconds of RETRY_SECONDS) {
      if (current !== round || usage?.used !== before) return
      await task.wait(seconds)
      if (current !== round) return
      await refresh()
    }
  }

  Server.OnEvent("session.execution.succeeded").Connect((event) => {
    if (event.directory) directory = event.directory
    task.spawn(refreshAfterResponse)
  })

  let started = false
  ctx.AddComposerPill({
    id: "usage",
    show: (props) => {
      if (!started) {
        started = true
        directory = props.directory
        task.spawn(refresh)
      }
      if (!usage) return { label: problem ? "Copilot: unavailable" : "Copilot: loading", title: "Copilot AI credits" }
      return {
        label: `Copilot ${format(usage.percentage)}% • ${format(usage.remaining)} left${problem ? " • stale" : ""}`,
        title: "Copilot AI credits",
        tone: usage.percentage >= 90 ? "danger" : usage.percentage >= 75 ? "warning" : "accent",
      }
    },
    renderMenu: (view) =>
      view.Memo("usage", `${changed.Version()}`, () =>
        ui.col({ pad: 12, gap: 8, w: "full" }, [
          ui.text("Copilot AI credits", { weight: "semibold" }),
          usage
            ? ui.progressBar({
                value: usage.percentage,
                max: 100,
                height: 6,
                tone: usage.percentage >= 90 ? "danger" : usage.percentage >= 75 ? "warning" : "accent",
              })
            : null,
          usage
            ? ui.text(`${format(usage.used)}/${usage.quota} • ${format(usage.remaining)} left`, { color: "text-weak" })
            : null,
          problem ? ui.text(problem, { color: "status-warning", wrap: true }) : null,
          ui.button({ text: "Refresh", size: "small", onPress: view.Handler(() => void task.spawn(refresh)) }),
        ]),
      ),
  })

  ctx.AddCommand({
    id: "refresh",
    title: "Copilot: refresh usage",
    slash: { name: "copilot-usage-refresh" },
    run: () => refresh(),
  })
})
