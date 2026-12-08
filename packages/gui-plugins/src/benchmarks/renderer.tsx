import { createMemo, createSignal, Show } from "solid-js"
import { createLatest, SettingsPage, usePlugin, type Plugin } from "@opencode/plugin/gui"
import { Button } from "@opencode/ui/button"
import { Loader } from "@opencode/ui/loader"
import { Benchmarks, rankings } from "./contract"
import type definition from "./index"

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  ctx.add(SettingsPage, {
    id: "benchmarks",
    icon: "outline-globe",
    layout: "fill",
    get title() {
      return ctx.t("title")
    },
    get entries() {
      return [{ id: "benchmarks", title: ctx.t("rankings"), keywords: "models leaderboard scores benchmarks" }]
    },
    render: () => <BenchmarksPage />,
  })
}

function BenchmarksPage() {
  const ctx = usePlugin<typeof definition>()
  const embeds = ctx.embeds
  const client = ctx.use(Benchmarks)
  const [attempt, setAttempt] = createSignal(0)

  const request = createMemo(() => {
    const live = client()

    if (live.status === "active") return { service: live.value, key: `${live.generation}:${attempt()}` }
  })

  const opened = createLatest(request, async (target, signal) => {
    const page = await target.service.open({}, { signal })
    const close = () => void target.service.close(page).catch(() => undefined)

    if (signal.aborted) {
      close()
      signal.throwIfAborted()
    }

    signal.addEventListener("abort", close, { once: true })

    return { embed: page.embed, key: target.key }
  })

  const embed = () => {
    const current = request()
    const page = opened.latest

    if (current && page?.key === current.key) return page.embed
  }

  const loading = () => client().status === "pending" || opened.loading

  const failed = () =>
    !loading() && (opened.error || (ctx.app.platform === "desktop" && client().status === "inactive"))

  return (
    <div class="flex size-full min-h-0 flex-col">
      <div class="settings-tab-header">
        <div class="settings-tab-header-row flex-wrap">
          <h2 class="settings-tab-title">{ctx.t("title")}</h2>
          <Button size="small" variant="ghost" onClick={() => ctx.system.openExternal(rankings)}>
            {ctx.t("browser")}
          </Button>
        </div>
      </div>
      <Show when={ctx.app.platform !== "desktop"}>
        <p class="px-6 py-4 text-sm text-v2-text-text-muted">{ctx.t("rankings")}</p>
      </Show>
      <Show when={loading()}>
        <div role="status" class="flex items-center gap-2 px-6 py-4 text-sm">
          <Loader />
          {ctx.t("loading")}
        </div>
      </Show>
      <Show when={failed()}>
        <div class="flex flex-wrap items-center gap-2 px-6 py-4 text-sm">
          <p role="alert">{ctx.t("failed")}</p>
          <Show when={request()}>
            <Button size="small" onClick={() => setAttempt(attempt() + 1)}>
              {ctx.t("retry")}
            </Button>
          </Show>
        </div>
      </Show>
      <Show when={embed()}>
        <embeds.View id={embed()} visible class="mt-4 min-h-0 flex-1" />
      </Show>
    </div>
  )
}

export default setup
