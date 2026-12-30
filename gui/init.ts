import plugin from "@opencode/plugin"
import ui from "@opencode/ui"

// GitHub's quota counter lags behind the completed response, so retry while the value is unchanged.
const RETRY_SECONDS = [5, 10, 15, 30, 60]

type Usage = { used: number; quota: number; remaining: number; percentage: number }
type Result = { state: string; usage?: Usage }
type Cost = { input: number; output: number; cache?: { read?: number } }
type Model = { id: string; modelID?: string; providerID: string; name?: string; cost?: Cost[]; variants?: { id: string }[] }

const COPILOT = "github-copilot"
const DEFAULT_EFFORT = "__default__"

const PROBLEMS: Record<string, string> = {
  "missing-auth": "Not connected; use /connect",
  "unsupported-auth": "Unsupported credential; reconnect with /connect",
}

const format = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(1))
const summary = (usage: Usage) => `${format(usage.percentage)}% • ${format(usage.remaining)} left`
const level = (percentage: number) => (percentage >= 90 ? 90 : percentage >= 75 ? 75 : 0)
const toneOf = (percentage: number) => (percentage >= 90 ? "danger" : percentage >= 75 ? "warning" : "accent")
// 1 AI credit is US$ 0.01, and costs come in US$ per million tokens.
const credits = (usd: number) => Math.round(usd * 10000) / 100
const describeCost = ({ input, output, cache }: Cost) =>
  `in ${credits(input)} • out ${credits(output)}${typeof cache?.read === "number" ? ` • cache ${credits(cache.read)}` : ""}`

export default plugin.defineWindow((ctx) => {
  const Server = ctx.GetService("Server")
  const Composer = ctx.GetService("Composer")
  const Sessions = ctx.GetService("Sessions")
  const Dialog = ctx.GetService("Dialog")
  const Toast = ctx.GetService("Toast")
  const changed = ctx.CreateSignal()
  const alerted = ctx.GetService("Store").Value("alerted", 0)

  let usage: Usage | undefined
  let problem = ""
  let directory: string | undefined
  let pending: Promise<void> | undefined
  let round = 0

  // Warns once per threshold; a lower level (a new billing cycle) arms it again.
  const warn = (current: Usage) => {
    const reached = level(current.percentage)
    if (reached > alerted.Get()) {
      Toast.Show({
        title: `Copilot AI credits above ${reached}%`,
        description: `${format(current.used)}/${current.quota} used • ${format(current.remaining)} left`,
        duration: 8000,
      })
    }
    if (reached !== alerted.Get()) alerted.Set(reached)
  }

  const fetchUsage = async () => {
    const res = await Server.RpcAsync<any>("copilot-usage", "usage", {}, { directory, timeout: 15000 })
    const body = res.json
    const result: Result | undefined = body && (body.data ?? body.output ?? body)
    if (res.ok && result?.state === "ready" && result.usage) {
      usage = result.usage
      problem = ""
      warn(usage)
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

  Server.OnEvent<{ sessionID?: string }>("session.execution.succeeded").Connect((event) => {
    const id = event.data?.sessionID
    const provider = id ? Sessions.Get(id)?.providerId : undefined
    if (provider && !provider.startsWith(COPILOT)) return
    if (event.directory) directory = event.directory
    task.spawn(refreshAfterResponse)
  })

  let started = false
  const start = (from?: string) => {
    if (started) return
    started = true
    directory = from
    task.spawn(refresh)
  }

  const listModels = async (): Promise<Model[]> => {
    const query = directory ? `?location%5Bdirectory%5D=${Server.EncodeUri(directory)}` : ""
    const res = await Server.RequestAsync<{ data: Model[] }>("GET", `/api/model${query}`)
    if (!res.ok || !res.json) throw new Error(`model list failed with status ${res.status}`)
    return res.json.data
      .filter((model) => model.providerID.startsWith(COPILOT) && model.cost?.[0])
      .sort((a, b) => a.cost![0].output - b.cost![0].output || a.cost![0].input - b.cost![0].input)
  }

  const chooseModel = async () => {
    const current = Composer.Model()
    if (!current) {
      Toast.Info("Copilot models", "Open a session to switch its model")
      return
    }
    directory = Composer.Directory() || directory
    const models = await listModels()
    const picked = await Dialog.SelectAsync({
      title: "Copilot model cost",
      body: "AI credits per 1M tokens, cheapest first",
      placeholder: "Search models",
      value: `${current.providerId}/${current.modelId}`,
      options: models.map((model) => ({
        value: `${model.providerID}/${model.modelID ?? model.id}`,
        label: model.name ?? model.id,
        description: describeCost(model.cost![0]),
      })),
    })
    const target = models.find((model) => `${model.providerID}/${model.modelID ?? model.id}` === picked)
    if (!target) return

    let variant: string | undefined
    if (target.variants?.length) {
      const effort = await Dialog.SelectAsync({
        title: `Thinking effort for ${target.name ?? target.id}`,
        options: [
          { value: DEFAULT_EFFORT, label: "Model default" },
          ...target.variants.map(({ id }) => ({ value: id, label: id })),
        ],
      })
      if (effort === null) return
      variant = effort === DEFAULT_EFFORT ? undefined : effort
    }
    Composer.SetModel(target.providerID, target.modelID ?? target.id, variant)
    changed.Fire()
  }

  const openModels = () =>
    chooseModel().catch((error) => {
      console.warn("[copilot-usage]", String(error))
      Toast.Error("Copilot models", "Could not list or switch models")
    })

  const details = (view: View) =>
    view.Memo("usage", `${changed.Version()}`, () =>
      ui.col({ pad: 12, gap: 8, w: "full" }, [
        ui.text("Copilot AI credits", { weight: "semibold" }),
        usage ? ui.progressBar({ value: usage.percentage, max: 100, height: 6, tone: toneOf(usage.percentage) }) : null,
        usage
          ? ui.text(`${format(usage.used)}/${usage.quota} • ${format(usage.remaining)} left`, { color: "text-weak" })
          : null,
        problem ? ui.text(problem, { color: "status-warning", wrap: true }) : null,
        ui.row({ gap: 8 }, [
          ui.button({ text: "Refresh", size: "small", onPress: view.Handler(() => void task.spawn(refresh)) }),
          ui.button({ text: "Models", size: "small", onPress: view.Handler(() => void task.spawn(openModels)) }),
        ]),
      ]),
    )

  const pill = ctx.AddComposerPill({
    id: "usage",
    show: (props) => {
      const provider = Composer.Model()?.providerId ?? Sessions.Get(props.sessionId)?.providerId
      if (provider && !provider.startsWith(COPILOT)) return null
      start(props.directory)
      if (!usage) return { label: problem ? "Copilot: unavailable" : "Copilot: loading", title: "Copilot AI credits" }
      return {
        label: `Copilot ${summary(usage)}${problem ? " • stale" : ""}`,
        title: "Copilot AI credits",
        tone: toneOf(usage.percentage),
      }
    },
    renderMenu: details,
  })

  const sidebar = ctx.AddSlot({
    id: "sidebar",
    at: "sidebar.footer",
    render: (view, props) => {
      start(props.directory)
      return details(view)
    },
  })

  changed.Connect(() => {
    pill.Refresh()
    sidebar.Refresh()
  })
  // The host does not announce a model change, so watch the composer's selection.
  let selected = ""
  setInterval(() => {
    const provider = Composer.Model()?.providerId ?? ""
    if (provider === selected) return
    selected = provider
    pill.Refresh()
  }, 1000)

  ctx.AddCommand({
    id: "refresh",
    title: "Copilot: refresh usage",
    slash: { name: "copilot-usage-refresh" },
    run: () => refresh(),
  })

  ctx.AddCommand({
    id: "models",
    title: "Copilot: compare model costs",
    slash: { name: "copilot-usage-models" },
    requiresSession: true,
    run: () => openModels(),
  })
})
