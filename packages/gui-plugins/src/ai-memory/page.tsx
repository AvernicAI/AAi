import { createKeyed, createLatest, usePlugin } from "@opencode/plugin/gui"
import { AIMemory } from "@opencode/schema/ai-memory"
import { Button } from "@opencode/ui/button"
import { Loader } from "@opencode/ui/loader"
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import type definition from "./index"
import { transition, type State } from "./machine"

const kinds: readonly AIMemory.Kind[] = ["memory", "lesson", "mistake", "topic"]

const trackedTools = ["read", "glob", "grep"] as const

type View = "bank" | "graph" | "cache"

type Draft = { -readonly [Key in keyof AIMemory.Node]: AIMemory.Node[Key] }

interface PageState {
  server: string
  directory: string
  workspace: string
  view: View
  zoom: number
  selectedGraphNode: string
  overrideNotice: boolean
  draft: Draft
  query: string
  filter: string
  kind: string
  link: string
  deleting: boolean
  refresh: number
}

const blank = (): Draft => ({ id: "", kind: "memory", title: "", detail: "", pinned: false })

const field =
  "w-full rounded-md border border-v2-border-border-base bg-v2-background-bg-base px-3 py-2 text-[13px] leading-[var(--line-height-base)] text-v2-text-text-base focus-visible:outline-2 focus-visible:outline-[var(--v2-border-border-focus)]"

function kindBadgeClass(kind: AIMemory.Kind) {
  switch (kind) {
    case "memory":
      return "border-v2-state-border-info bg-v2-state-bg-info text-v2-state-fg-info"
    case "lesson":
      return "border-v2-state-border-success bg-v2-state-bg-success text-v2-state-fg-success"
    case "mistake":
      return "border-v2-state-border-danger bg-v2-state-bg-danger text-v2-state-fg-danger"
    case "topic":
      return "border-v2-state-border-warning bg-v2-state-bg-warning text-v2-state-fg-warning"
  }
}

function kindColor(kind: AIMemory.Kind) {
  switch (kind) {
    case "memory":
      return "var(--v2-state-fg-info)"
    case "lesson":
      return "var(--v2-state-fg-success)"
    case "mistake":
      return "var(--v2-state-fg-danger)"
    case "topic":
      return "var(--v2-state-fg-warning)"
  }
}

function pluralKindKey(kind: AIMemory.Kind) {
  switch (kind) {
    case "memory":
      return "memories" as const
    case "lesson":
      return "lessons" as const
    case "mistake":
      return "mistakes" as const
    case "topic":
      return "topics" as const
  }
}

export default function MemoryPage() {
  const ctx = usePlugin<typeof definition>()
  const session = ctx.sessions.current()

  const [state, set] = createStore<PageState>({
    server: session?.server.id ?? ctx.servers.list()[0] ?? "",
    directory: session?.directory ?? "",
    workspace: session?.directory ?? "",
    view: "bank",
    zoom: 1,
    selectedGraphNode: "",
    overrideNotice: false,
    draft: blank(),
    query: "",
    filter: "",
    kind: "",
    link: "",
    deleting: false,
    refresh: 0,
  })

  const [recall, setRecall] = createSignal<readonly AIMemory.Node[]>()
  const [action, setAction] = createSignal<State>({ status: "idle" })

  const controller = new AbortController()

  onCleanup(() => controller.abort())

  const target = createMemo(() => {
    const server = ctx.servers.get(state.server)

    if (server?.connected && state.workspace)
      return {
        rpc: server.client.rpc(AIMemory.Definition),
        location: { directory: state.workspace },
        key: Symbol(),
      }
  })

  const resource = createLatest(
    () => {
      const current = target()

      if (current) return { current, refresh: state.refresh }
    },
    async ({ current }, signal) => {
      const requestOptions = {
        location: current.location,
        signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
      }

      const [loadedGraph, loadedStatus] = await Promise.all([
        current.rpc.get({}, requestOptions),
        current.rpc.status({}, requestOptions).catch(() => undefined),
      ])

      return { key: current.key, graph: loadedGraph, status: loadedStatus }
    },
  )

  const loaded = () => {
    const value = resource.latest

    if (value && target()?.key === value.key) return value
  }

  const graph = () => loaded()?.graph
  const status = () => loaded()?.status

  const recallCounts = createMemo(() => {
    const current = status()

    if (!current) return new Map<string, number>()

    return new Map(Object.entries(current.recalls))
  })

  const recalledIds = createMemo(() => new Set((recall() ?? []).map((note) => note.id)))

  const linkCounts = createMemo(() => {
    const counts = new Map<string, number>()

    for (const edge of graph()?.links ?? []) {
      counts.set(edge.source, (counts.get(edge.source) ?? 0) + 1)
      counts.set(edge.target, (counts.get(edge.target) ?? 0) + 1)
    }

    return counts
  })

  const kindCounts = createMemo(() => {
    const counts = new Map<AIMemory.Kind, number>()

    for (const node of graph()?.nodes ?? []) counts.set(node.kind, (counts.get(node.kind) ?? 0) + 1)

    return counts
  })

  const visible = () =>
    (graph()?.nodes ?? []).filter(
      (note) =>
        (!state.kind || note.kind === state.kind) &&
        `${note.title} ${note.detail}`.toLowerCase().includes(state.filter.trim().toLowerCase()),
    )

  const links = () =>
    (graph()?.links ?? []).flatMap((edge) => {
      if (edge.source === state.draft.id) return [edge.target]

      if (edge.target === state.draft.id) return [edge.source]

      return []
    })

  const selectedGraphItem = () => (graph()?.nodes ?? []).find((node) => node.id === state.selectedGraphNode)

  const reset = (draft: AIMemory.Node = blank()) =>
    set({ draft: { ...draft }, deleting: false, link: "", selectedGraphNode: draft.id })

  const dispatch = (event: Parameters<typeof transition>[1]) => setAction((value) => transition(value, event))

  const resetAction = () => {
    dispatch({ type: "reset" })
    setRecall()
    set({ overrideNotice: false, selectedGraphNode: "" })
  }

  createKeyed(target, resetAction, { otherwise: resetAction })

  const busy = () => action().status === "pending"

  async function perform<T>(
    run: (current: NonNullable<ReturnType<typeof target>>, signal: AbortSignal) => Promise<T>,
    done: (value: T) => void,
  ) {
    const current = target()

    if (!current || busy()) return

    const attempt = Symbol()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)])

    dispatch({ type: "start", attempt })

    try {
      const result = await run(current, signal)

      if (controller.signal.aborted || target() !== current) return

      done(result)
      dispatch({ type: "settled", attempt, ok: true })
    } catch {
      if (!controller.signal.aborted && target() === current) dispatch({ type: "settled", attempt, ok: false })
    }
  }

  const options = (current: NonNullable<ReturnType<typeof target>>, signal: AbortSignal) => ({
    location: current.location,
    signal,
  })

  const refresh = () => set("refresh", (value) => value + 1)

  const link = (other: string, remove: boolean) => {
    const source = state.draft.id

    void perform(
      (current, signal) => current.rpc.link({ source, target: other, remove }, options(current, signal)),
      () => {
        set("link", "")
        refresh()
      },
    )
  }

  const toggleAiCore = () => {
    const next = !(status()?.enabled ?? false)

    set("overrideNotice", false)
    void perform(
      (current, signal) => current.rpc.toggle({ enabled: next }, options(current, signal)),
      (updated) => {
        set("overrideNotice", updated.enabled !== next)
        refresh()
      },
    )
  }

  const quickTogglePin = (note: AIMemory.Node) => {
    void perform(
      (current, signal) =>
        current.rpc.save(
          { id: note.id, title: note.title, detail: note.detail, kind: note.kind, pinned: !note.pinned },
          options(current, signal),
        ),
      () => {
        if (state.draft.id === note.id) set("draft", "pinned", !note.pinned)

        refresh()
      },
    )
  }

  const toolRows = createMemo(() => {
    const existing = new Map((status()?.tools ?? []).map((entry) => [entry.tool, entry]))

    return trackedTools.map((name) => {
      const entry = existing.get(name)

      return {
        tool: name,
        completed: entry?.completed ?? 0,
        failed: entry?.failed ?? 0,
        weight: entry?.weight ?? 0,
      }
    })
  })

  return (
    <div data-scrollable class="h-full min-h-0 overflow-auto px-6 py-5 space-y-5">
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0 space-y-1">
          <div class="flex flex-wrap items-center gap-2.5">
            <h2 class="settings-tab-title">{ctx.t("title")}</h2>
            <Show when={status()}>
              {(current) => (
                <span
                  class={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-medium leading-[var(--line-height-compact)] ${
                    current().enabled
                      ? "border-v2-state-border-success bg-v2-state-bg-success text-v2-state-fg-success"
                      : "border-v2-border-border-base bg-v2-background-bg-layer-01 text-v2-text-text-muted"
                  }`}
                >
                  <span
                    aria-hidden="true"
                    class="size-1.5 rounded-full"
                    style={{
                      background: current().enabled ? "var(--v2-state-fg-success)" : "var(--v2-text-text-faint)",
                    }}
                  />
                  {ctx.t(current().enabled ? "statusActive" : "statusOff")}
                </span>
              )}
            </Show>
          </div>
          <p class="text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">{ctx.t("scope")}</p>
        </div>
        <Show when={status()}>
          {(current) => (
            <Button
              size="small"
              variant={current().enabled ? "ghost" : "contrast"}
              disabled={busy()}
              onClick={toggleAiCore}
            >
              {ctx.t(current().enabled ? "disable" : "enable")}
            </Button>
          )}
        </Show>
      </header>
      <Show when={state.overrideNotice}>
        <p role="status" class="rounded-md border border-v2-state-border-warning bg-v2-state-bg-warning px-3 py-2 text-[13px] leading-[var(--line-height-base)] text-v2-state-fg-warning">
          {ctx.t("overridden")}
        </p>
      </Show>
      <form
        class="grid grid-cols-1 gap-3 rounded-lg border border-v2-border-border-muted bg-v2-background-bg-layer-01 p-3.5 sm:grid-cols-[minmax(8rem,1fr)_minmax(0,3fr)_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault()
          set("workspace", state.directory.trim())
          setRecall(undefined)
          reset()
          refresh()
        }}
      >
        <label class="space-y-1 text-[13px] leading-[var(--line-height-compact)]">
          <span class="block text-v2-text-text-muted">{ctx.t("server")}</span>
          <select
            class={field}
            value={state.server}
            onChange={(e) => {
              set("server", e.currentTarget.value)
              setRecall(undefined)
              reset()
            }}
          >
            <For each={ctx.servers.list()}>{(id) => <option value={id}>{ctx.servers.get(id)?.name ?? id}</option>}</For>
          </select>
        </label>
        <label class="min-w-0 space-y-1 text-[13px] leading-[var(--line-height-compact)]">
          <span class="block text-v2-text-text-muted">{ctx.t("directory")}</span>
          <input
            class={field}
            required
            value={state.directory}
            onInput={(e) => set("directory", e.currentTarget.value)}
          />
        </label>
        <Button type="submit">{ctx.t("openWorkspace")}</Button>
      </form>
      <Show when={!target()}>
        <p role="status" class="text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
          {ctx.t("missing")}
        </p>
      </Show>
      <Show when={target() && resource.loading}>
        <p role="status" class="flex items-center gap-2 text-[13px] leading-[var(--line-height-base)]">
          <Loader />
          {ctx.t("loading")}
        </p>
      </Show>
      <Show when={target() && resource.error}>
        <div class="flex flex-wrap items-center gap-2">
          <p role="alert" class="text-[13px] leading-[var(--line-height-base)] text-v2-state-fg-danger">
            {ctx.t("failed")}
          </p>
          <Button size="small" onClick={refresh}>
            {ctx.t("retry")}
          </Button>
        </div>
      </Show>
      <Show when={action().status === "failed"}>
        <p role="alert" class="text-[13px] leading-[var(--line-height-base)] text-v2-state-fg-danger">
          {ctx.t("actionFailed")}
        </p>
      </Show>
      <Show when={graph()} keyed>
        {(current) => (
          <section class="space-y-4">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div class="flex flex-wrap items-center gap-1.5">
                <Button
                  size="small"
                  variant={state.view === "bank" ? "contrast" : "ghost"}
                  aria-pressed={state.view === "bank"}
                  onClick={() => set("view", "bank")}
                >
                  {ctx.t("bank")}
                </Button>
                <Button
                  size="small"
                  variant={state.view === "graph" ? "contrast" : "ghost"}
                  aria-pressed={state.view === "graph"}
                  onClick={() => set("view", "graph")}
                >
                  {ctx.t("graph")}
                </Button>
                <Button
                  size="small"
                  variant={state.view === "cache" ? "contrast" : "ghost"}
                  aria-pressed={state.view === "cache"}
                  onClick={() => set("view", "cache")}
                >
                  {ctx.t("cache")}
                </Button>
              </div>
              <div class="flex flex-wrap items-center gap-3 text-[12px] leading-[var(--line-height-compact)] tabular-nums text-v2-text-text-muted">
                <span>{ctx.t("noteCount", { count: current.nodes.length })}</span>
                <span>{ctx.t("linkCount", { count: current.links.length })}</span>
                <span>{ctx.t("pinnedCount", { count: current.nodes.filter((note) => note.pinned).length })}</span>
                <Show when={status()}>
                  {(info) => <span>{ctx.t("recallTotal", { count: info().totalRecalls })}</span>}
                </Show>
                <Button
                  size="small"
                  variant="outline"
                  disabled={busy() || !current.nodes.length}
                  onClick={() => void perform((next, signal) => next.rpc.organize({}, options(next, signal)), refresh)}
                >
                  {ctx.t("organize")}
                </Button>
              </div>
            </div>
            <Show when={state.view !== "cache"}>
              <form
                class="flex flex-wrap items-end gap-2"
                onSubmit={(event) => {
                  event.preventDefault()
                  void perform(
                    (next, signal) => next.rpc.recall({ query: state.query }, options(next, signal)),
                    setRecall,
                  )
                }}
              >
                <label class="min-w-40 flex-1 space-y-1 text-[13px] leading-[var(--line-height-compact)]">
                  <span class="block text-v2-text-text-muted">{ctx.t("query")}</span>
                  <input
                    class={field}
                    value={state.query}
                    maxLength={2000}
                    onInput={(e) => set("query", e.currentTarget.value)}
                  />
                </label>
                <Button type="submit" disabled={busy()}>
                  {ctx.t("recall")}
                </Button>
                <Show when={recall()}>
                  <Button type="button" variant="ghost" onClick={() => setRecall(undefined)}>
                    {ctx.t("clearRecall")}
                  </Button>
                </Show>
              </form>
              <Show when={recall()}>
                {(matches) => (
                  <div
                    aria-live="polite"
                    class="flex flex-wrap items-center gap-2 rounded-md border border-v2-border-border-muted bg-v2-background-bg-layer-01 px-3 py-2"
                  >
                    <For
                      each={matches()}
                      fallback={
                        <p class="text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
                          {ctx.t("noRecall")}
                        </p>
                      }
                    >
                      {(note) => (
                        <Button
                          size="small"
                          variant="ghost"
                          onClick={() => {
                            reset(note)

                            if (state.view === "graph") set("selectedGraphNode", note.id)
                          }}
                        >
                          {note.title}
                        </Button>
                      )}
                    </For>
                  </div>
                )}
              </Show>
            </Show>
            <Show when={state.view === "graph"}>
              <div class="space-y-3 rounded-lg border border-v2-border-border-base bg-v2-background-bg-layer-01 p-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex flex-wrap items-center gap-3 text-[12px] leading-[var(--line-height-compact)] text-v2-text-text-muted">
                    <For each={kinds}>
                      {(kind) => (
                        <span class="inline-flex items-center gap-1.5 tabular-nums">
                          <span
                            aria-hidden="true"
                            class="size-2 rounded-full"
                            style={{ background: kindColor(kind) }}
                          />
                          {ctx.t(pluralKindKey(kind))} {kindCounts().get(kind) ?? 0}
                        </span>
                      )}
                    </For>
                    <span class="inline-flex items-center gap-1.5 tabular-nums">
                      <span
                        aria-hidden="true"
                        class="size-2 rounded-full"
                        style={{ background: "var(--v2-border-border-focus)" }}
                      />
                      {ctx.t("tools")} {(status()?.tools ?? []).length}
                    </span>
                  </div>
                  <div class="flex items-center gap-1">
                    <Button
                      size="small"
                      variant="ghost"
                      aria-label={ctx.t("zoomOut")}
                      onClick={() => set("zoom", (value) => Math.max(0.7, Math.round((value - 0.15) * 100) / 100))}
                    >
                      -
                    </Button>
                    <span class="min-w-11 text-center text-[12px] leading-[var(--line-height-compact)] tabular-nums text-v2-text-text-muted">
                      {Math.round(state.zoom * 100)}%
                    </span>
                    <Button
                      size="small"
                      variant="ghost"
                      aria-label={ctx.t("zoomIn")}
                      onClick={() => set("zoom", (value) => Math.min(1.8, Math.round((value + 0.15) * 100) / 100))}
                    >
                      +
                    </Button>
                    <Button size="small" variant="ghost" onClick={() => set("zoom", 1)}>
                      {ctx.t("zoomFit")}
                    </Button>
                  </div>
                </div>
                <Show
                  when={current.nodes.length > 0 || (status()?.tools.length ?? 0) > 0}
                  fallback={
                    <p class="py-8 text-center text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
                      {ctx.t("graphEmpty")}
                    </p>
                  }
                >
                  <NeuralGraph
                    graph={current}
                    tools={status()?.tools ?? []}
                    recalled={recalledIds()}
                    selectedId={state.selectedGraphNode}
                    zoom={state.zoom}
                    label={ctx.t("diagram")}
                    centerLabel={ctx.t("graphCenter")}
                    kindLabel={(kind) => ctx.t(pluralKindKey(kind))}
                    toolsLabel={ctx.t("tools")}
                    toolTitle={(tool) =>
                      ctx.t("cacheTooltip", {
                        tool: tool.tool,
                        completed: tool.completed,
                        failed: tool.failed,
                      })
                    }
                    onSelect={(node) => set("selectedGraphNode", node.id)}
                  />
                  <Show when={current.nodes.length > 24}>
                    <p class="text-[12px] leading-[var(--line-height-compact)] text-v2-text-text-muted">
                      {ctx.t("graphLimit")}
                    </p>
                  </Show>
                </Show>
                <Show when={selectedGraphItem()}>
                  {(node) => (
                    <div class="flex flex-wrap items-start justify-between gap-3 rounded-md border border-v2-border-border-base bg-v2-background-bg-base p-3">
                      <div class="min-w-0 flex-1 space-y-1">
                        <div class="flex flex-wrap items-center gap-2 text-[12px] leading-[var(--line-height-compact)]">
                          <span class={`rounded border px-1.5 py-0.5 font-medium ${kindBadgeClass(node().kind)}`}>
                            {ctx.t(node().kind)}
                          </span>
                          <Show when={node().pinned}>
                            <span class="text-v2-text-text-muted">{ctx.t("pinned")}</span>
                          </Show>
                          <Show when={(recallCounts().get(node().id) ?? 0) > 0}>
                            <span class="tabular-nums text-v2-text-text-muted">
                              {ctx.t("nodeRecalls", { count: recallCounts().get(node().id) ?? 0 })}
                            </span>
                          </Show>
                        </div>
                        <p class="font-medium text-[14px] leading-[var(--line-height-base)]">{node().title}</p>
                        <p class="text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
                          {node().detail}
                        </p>
                      </div>
                      <Button
                        size="small"
                        variant="outline"
                        onClick={() => {
                          reset(node())
                          set("view", "bank")
                        }}
                      >
                        {ctx.t("editInBank")}
                      </Button>
                    </div>
                  )}
                </Show>
              </div>
            </Show>
            <Show when={state.view === "cache"}>
              <div class="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div class="space-y-3 rounded-lg border border-v2-border-border-base bg-v2-background-bg-layer-01 p-4">
                  <div class="space-y-1">
                    <h3 class="font-semibold text-[14px] leading-[var(--line-height-base)]">{ctx.t("cacheTitle")}</h3>
                    <p class="text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
                      {ctx.t("cacheDescription")}
                    </p>
                  </div>
                  <div class="overflow-x-auto">
                    <table class="w-full border-collapse text-left text-[13px] leading-[var(--line-height-compact)]">
                      <thead>
                        <tr class="border-b border-v2-border-border-muted text-v2-text-text-muted">
                          <th class="py-2 pe-3 font-medium">{ctx.t("cacheTool")}</th>
                          <th class="py-2 px-3 font-medium">{ctx.t("cacheCompleted")}</th>
                          <th class="py-2 px-3 font-medium">{ctx.t("cacheFailed")}</th>
                          <th class="py-2 px-3 font-medium">{ctx.t("cacheObservations")}</th>
                          <th class="py-2 ps-3 font-medium">{ctx.t("cacheWeight")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        <For each={toolRows()}>
                          {(row) => {
                            const total = row.completed + row.failed

                            const weightLabel =
                              total === 0
                                ? ctx.t("cacheIdle")
                                : total < 3
                                  ? ctx.t("cacheWarming")
                                  : `${row.weight >= 0 ? "+" : ""}${row.weight.toFixed(2)}`

                            return (
                              <tr class="border-b border-v2-border-border-muted last:border-b-0 tabular-nums">
                                <td class="py-2.5 pe-3 font-mono">{row.tool}</td>
                                <td class="py-2.5 px-3">{row.completed}</td>
                                <td class="py-2.5 px-3">{row.failed}</td>
                                <td class="py-2.5 px-3">{total} / 256</td>
                                <td class="py-2.5 ps-3 text-v2-text-text-muted">{weightLabel}</td>
                              </tr>
                            )
                          }}
                        </For>
                      </tbody>
                    </table>
                  </div>
                  <Show when={(status()?.tools.length ?? 0) === 0}>
                    <p class="text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
                      {ctx.t("cacheEmpty")}
                    </p>
                  </Show>
                  <p class="font-mono text-[12px] leading-[var(--line-height-compact)] text-v2-text-text-faint">
                    {ctx.t("cacheCliHint")}
                  </p>
                </div>
                <div class="space-y-3 rounded-lg border border-v2-border-border-base bg-v2-background-bg-layer-01 p-4">
                  <h3 class="font-semibold text-[14px] leading-[var(--line-height-base)]">
                    {ctx.t("breakdownTitle")}
                  </h3>
                  <dl class="space-y-2 text-[13px] leading-[var(--line-height-compact)] tabular-nums">
                    <For each={kinds}>
                      {(kind) => (
                        <div class="flex items-center justify-between gap-2">
                          <dt class="inline-flex items-center gap-2 text-v2-text-text-muted">
                            <span
                              aria-hidden="true"
                              class="size-2 rounded-full"
                              style={{ background: kindColor(kind) }}
                            />
                            {ctx.t(pluralKindKey(kind))}
                          </dt>
                          <dd class="font-medium">{kindCounts().get(kind) ?? 0}</dd>
                        </div>
                      )}
                    </For>
                    <div class="flex items-center justify-between gap-2 border-t border-v2-border-border-muted pt-2">
                      <dt class="text-v2-text-text-muted">{ctx.t("pinned")}</dt>
                      <dd class="font-medium">{current.nodes.filter((note) => note.pinned).length}</dd>
                    </div>
                    <div class="flex items-center justify-between gap-2">
                      <dt class="text-v2-text-text-muted">{ctx.t("related")}</dt>
                      <dd class="font-medium">{current.links.length}</dd>
                    </div>
                    <div class="flex items-center justify-between gap-2">
                      <dt class="text-v2-text-text-muted">{ctx.t("recallTotal", { count: status()?.totalRecalls ?? 0 })}</dt>
                      <dd class="font-medium">{status()?.totalRecalls ?? 0}</dd>
                    </div>
                  </dl>
                </div>
              </div>
            </Show>
            <Show when={state.view === "bank"}>
              <div class="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
                <div class="min-w-0 space-y-3">
                  <div class="space-y-2">
                    <input
                      class={field}
                      type="search"
                      aria-label={ctx.t("search")}
                      placeholder={ctx.t("search")}
                      value={state.filter}
                      onInput={(e) => set("filter", e.currentTarget.value)}
                    />
                    <div class="flex flex-wrap gap-1.5">
                      <Button
                        size="small"
                        variant={state.kind === "" ? "contrast" : "ghost"}
                        aria-pressed={state.kind === ""}
                        onClick={() => set("kind", "")}
                      >
                        {ctx.t("all")} ({current.nodes.length})
                      </Button>
                      <For each={kinds}>
                        {(kind) => (
                          <Button
                            size="small"
                            variant={state.kind === kind ? "contrast" : "ghost"}
                            aria-pressed={state.kind === kind}
                            onClick={() => set("kind", state.kind === kind ? "" : kind)}
                          >
                            {ctx.t(kind)} ({kindCounts().get(kind) ?? 0})
                          </Button>
                        )}
                      </For>
                    </div>
                  </div>
                  <Show
                    when={current.nodes.length}
                    fallback={
                      <p class="rounded-lg border border-v2-border-border-muted bg-v2-background-bg-layer-01 p-4 text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
                        {ctx.t("empty")}
                      </p>
                    }
                  >
                    <ul class="space-y-2">
                      <For
                        each={visible()}
                        fallback={
                          <li class="text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
                            {ctx.t("noSearch")}
                          </li>
                        }
                      >
                        {(note) => {
                          const hits = () => recallCounts().get(note.id) ?? 0
                          const edgeCount = () => linkCounts().get(note.id) ?? 0
                          const active = () => state.draft.id === note.id
                          const matched = () => recalledIds().has(note.id)

                          return (
                            <li
                              class={`rounded-lg border transition-colors ${
                                active()
                                  ? "border-v2-border-border-focus bg-v2-background-bg-layer-01"
                                  : matched()
                                    ? "border-v2-state-border-info bg-v2-background-bg-layer-01"
                                    : "border-v2-border-border-base bg-v2-background-bg-base"
                              }`}
                            >
                              <div class="flex items-start gap-2 p-3">
                                <button
                                  type="button"
                                  aria-pressed={active()}
                                  class="min-w-0 flex-1 space-y-1.5 break-words text-left focus-visible:outline-2 focus-visible:outline-[var(--v2-border-border-focus)]"
                                  onClick={() => reset(note)}
                                >
                                  <span class="flex flex-wrap items-center gap-1.5 text-[12px] leading-[var(--line-height-compact)]">
                                    <span class={`rounded border px-1.5 py-0.5 font-medium ${kindBadgeClass(note.kind)}`}>
                                      {ctx.t(note.kind)}
                                    </span>
                                    <Show when={note.pinned}>
                                      <span class="text-v2-text-text-muted">{ctx.t("pinned")}</span>
                                    </Show>
                                    <Show when={matched()}>
                                      <span class="rounded border border-v2-state-border-info bg-v2-state-bg-info px-1.5 py-0.5 font-medium text-v2-state-fg-info">
                                        {ctx.t("recalledBadge")}
                                      </span>
                                    </Show>
                                    <Show when={hits() > 0}>
                                      <span class="tabular-nums text-v2-text-text-muted">
                                        {ctx.t("nodeRecalls", { count: hits() })}
                                      </span>
                                    </Show>
                                    <Show when={edgeCount() > 0}>
                                      <span class="tabular-nums text-v2-text-text-faint">
                                        {ctx.t("nodeLinks", { count: edgeCount() })}
                                      </span>
                                    </Show>
                                  </span>
                                  <strong class="block text-[14px] leading-[var(--line-height-base)]">
                                    {note.title}
                                  </strong>
                                  <span class="line-clamp-2 block text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
                                    {note.detail}
                                  </span>
                                </button>
                                <Button
                                  size="small"
                                  variant="ghost"
                                  disabled={busy()}
                                  onClick={() => quickTogglePin(note)}
                                >
                                  {ctx.t(note.pinned ? "unpin" : "pinShort")}
                                </Button>
                              </div>
                            </li>
                          )
                        }}
                      </For>
                    </ul>
                  </Show>
                </div>
                <form
                  class="min-w-0 space-y-3 self-start rounded-lg border border-v2-border-border-base bg-v2-background-bg-layer-01 p-4"
                  onSubmit={(event) => {
                    event.preventDefault()
                    const draft = state.draft

                    const note = {
                      title: draft.title.trim(),
                      detail: draft.detail.trim(),
                      kind: draft.kind,
                      pinned: draft.pinned,
                    }

                    void perform(
                      (next, signal) =>
                        next.rpc.save(draft.id ? { ...note, id: draft.id } : note, options(next, signal)),
                      () => {
                        reset()
                        refresh()
                      },
                    )
                  }}
                >
                  <div class="flex items-center justify-between gap-2">
                    <h3 class="font-semibold text-[14px] leading-[var(--line-height-base)]">
                      {ctx.t(state.draft.id ? "edit" : "add")}
                    </h3>
                    <Show when={state.draft.id}>
                      <Button size="small" variant="ghost" onClick={() => reset()}>
                        {ctx.t("add")}
                      </Button>
                    </Show>
                  </div>
                  <select
                    class={field}
                    aria-label={ctx.t("kind")}
                    value={state.draft.kind}
                    onChange={(e) => {
                      const kind = kinds.find((item) => item === e.currentTarget.value)

                      if (kind) set("draft", "kind", kind)
                    }}
                  >
                    <For each={kinds}>{(kind) => <option value={kind}>{ctx.t(kind)}</option>}</For>
                  </select>
                  <input
                    class={field}
                    required
                    maxLength={100}
                    aria-label={ctx.t("heading")}
                    placeholder={ctx.t("heading")}
                    value={state.draft.title}
                    onInput={(e) => set("draft", "title", e.currentTarget.value)}
                  />
                  <textarea
                    class={field}
                    required
                    rows={4}
                    maxLength={1000}
                    aria-label={ctx.t("detail")}
                    placeholder={ctx.t("detail")}
                    value={state.draft.detail}
                    onInput={(e) => set("draft", "detail", e.currentTarget.value)}
                  />
                  <label class="flex items-center gap-2 text-[13px] leading-[var(--line-height-compact)]">
                    <input
                      type="checkbox"
                      checked={state.draft.pinned}
                      onChange={(e) => set("draft", "pinned", e.currentTarget.checked)}
                    />
                    {ctx.t("pin")}
                  </label>
                  <div class="flex flex-wrap gap-2">
                    <Button type="submit" variant="contrast" disabled={busy()}>
                      {ctx.t("save")}
                    </Button>
                    <Show when={state.draft.id}>
                      <Button
                        type="button"
                        variant={state.deleting ? "danger" : "ghost-danger"}
                        disabled={busy()}
                        onClick={() => {
                          if (!state.deleting) return set("deleting", true)
                          const id = state.draft.id
                          void perform(
                            (next, signal) => next.rpc.remove({ id }, options(next, signal)),
                            () => {
                              reset()
                              refresh()
                            },
                          )
                        }}
                      >
                        {ctx.t(state.deleting ? "confirm" : "remove")}
                      </Button>
                      <Show when={state.deleting}>
                        <Button type="button" variant="ghost" onClick={() => set("deleting", false)}>
                          {ctx.t("cancel")}
                        </Button>
                      </Show>
                    </Show>
                  </div>
                  <Show when={state.draft.id}>
                    <div class="space-y-2 border-t border-v2-border-border-muted pt-3">
                      <p class="font-medium text-[13px] leading-[var(--line-height-compact)]">{ctx.t("related")}</p>
                      <div class="flex flex-wrap gap-1.5">
                        <For each={current.nodes.filter((node) => links().includes(node.id))}>
                          {(node) => (
                            <div class="inline-flex items-center gap-1 rounded-md border border-v2-border-border-base bg-v2-background-bg-base ps-2 pe-1 py-0.5 text-[12px] leading-[var(--line-height-compact)]">
                              <button
                                type="button"
                                aria-label={ctx.t("openLinked", { title: node.title })}
                                class="hover:underline focus-visible:outline-2 focus-visible:outline-[var(--v2-border-border-focus)]"
                                onClick={() => reset(node)}
                              >
                                {node.title}
                              </button>
                              <Button
                                size="small"
                                variant="ghost"
                                disabled={busy()}
                                aria-label={ctx.t("removeLink", { title: node.title })}
                                onClick={() => link(node.id, true)}
                              >
                                ×
                              </Button>
                            </div>
                          )}
                        </For>
                      </div>
                      <select
                        class={field}
                        aria-label={ctx.t("chooseLink")}
                        value={state.link}
                        onChange={(e) => set("link", e.currentTarget.value)}
                      >
                        <option value="">{ctx.t("chooseLink")}</option>
                        <For
                          each={current.nodes.filter(
                            (node) => node.id !== state.draft.id && !links().includes(node.id),
                          )}
                        >
                          {(node) => <option value={node.id}>{node.title}</option>}
                        </For>
                      </select>
                      <Button
                        type="button"
                        variant="outline"
                        size="small"
                        disabled={!state.link || busy()}
                        onClick={() => link(state.link, false)}
                      >
                        {ctx.t("addLink")}
                      </Button>
                    </div>
                  </Show>
                </form>
              </div>
            </Show>
          </section>
        )}
      </Show>
    </div>
  )
}

interface NeuralGraphProps {
  graph: AIMemory.Graph
  tools: readonly AIMemory.ToolStat[]
  recalled: ReadonlySet<string>
  selectedId: string
  zoom: number
  label: string
  centerLabel: string
  kindLabel: (kind: AIMemory.Kind) => string
  toolsLabel: string
  toolTitle: (tool: AIMemory.ToolStat) => string
  onSelect: (node: AIMemory.Node) => void
}

function NeuralGraph(props: NeuralGraphProps) {
  const cx = 320
  const cy = 200

  const layout = createMemo(() => {
    const shownNodes = props.graph.nodes.slice(0, 24)
    const grouped = new Map<AIMemory.Kind, AIMemory.Node[]>()

    for (const node of shownNodes) {
      const bucket = grouped.get(node.kind)

      if (bucket) bucket.push(node)
      else grouped.set(node.kind, [node])
    }

    const activeHubs: Array<
      | { id: string; label: string; color: string; kind: AIMemory.Kind; nodes: AIMemory.Node[] }
      | { id: string; label: string; color: string; kind: "tools"; tools: readonly AIMemory.ToolStat[] }
    > = []

    for (const kind of kinds) {
      const items = grouped.get(kind)

      if (items?.length)
        activeHubs.push({ id: `hub:${kind}`, label: props.kindLabel(kind), color: kindColor(kind), kind, nodes: items })
    }

    if (props.tools.length > 0)
      activeHubs.push({
        id: "hub:tools",
        label: props.toolsLabel,
        color: "var(--v2-border-border-focus)",
        kind: "tools",
        tools: props.tools,
      })

    const hubs = activeHubs.map((hub, index) => {
      const angle = (index / Math.max(activeHubs.length, 1)) * Math.PI * 2 - Math.PI / 2
      const rx = activeHubs.length <= 2 ? 120 : 125
      const ry = activeHubs.length <= 2 ? 70 : 88

      return { ...hub, angle, x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry }
    })

    const notePoints: Array<{ node: AIMemory.Node; x: number; y: number; hubX: number; hubY: number; color: string }> =
      []

    const toolPoints: Array<{ tool: AIMemory.ToolStat; x: number; y: number; hubX: number; hubY: number }> = []

    for (const hub of hubs) {
      if (hub.kind === "tools") {
        hub.tools.forEach((tool, index) => {
          const spread = Math.min(Math.PI * 0.9, Math.max(0.5, hub.tools.length * 0.35))

          const offset = hub.tools.length === 1 ? 0 : (index / (hub.tools.length - 1) - 0.5) * spread

          const angle = hub.angle + offset

          toolPoints.push({
            tool,
            x: hub.x + Math.cos(angle) * 68,
            y: hub.y + Math.sin(angle) * 56,
            hubX: hub.x,
            hubY: hub.y,
          })
        })
        continue
      }

      hub.nodes.forEach((node, index) => {
        const count = hub.nodes.length
        const spread = Math.min(Math.PI * 1.1, Math.max(0.45, count * 0.36))
        const offset = count === 1 ? 0 : (index / (count - 1) - 0.5) * spread
        const angle = hub.angle + offset
        const ring = index % 2 === 0 ? 78 : 104

        notePoints.push({
          node,
          x: Math.max(54, Math.min(586, hub.x + Math.cos(angle) * ring)),
          y: Math.max(32, Math.min(368, hub.y + Math.sin(angle) * (ring * 0.72))),
          hubX: hub.x,
          hubY: hub.y,
          color: hub.color,
        })
      })
    }

    const byId = new Map(notePoints.map((point) => [point.node.id, point]))

    const edges = props.graph.links.flatMap((edge) => {
      const a = byId.get(edge.source)
      const b = byId.get(edge.target)

      return a && b ? [{ a, b }] : []
    })

    return { hubs, notePoints, toolPoints, edges }
  })

  const viewBox = () => {
    const width = 640 / props.zoom
    const height = 400 / props.zoom

    return `${cx - width / 2} ${cy - height / 2} ${width} ${height}`
  }

  return (
    <svg
      role="img"
      aria-label={props.label}
      viewBox={viewBox()}
      class="w-full max-h-[26rem] rounded-md border border-v2-border-border-muted bg-v2-background-bg-base text-v2-text-text-base"
    >
      <For each={layout().hubs}>
        {(hub) => (
          <path
            d={`M ${cx} ${cy} L ${hub.x} ${hub.y}`}
            stroke="currentColor"
            stroke-opacity="0.18"
            stroke-width="1.2"
          />
        )}
      </For>
      <For each={layout().notePoints}>
        {(point) => (
          <path
            d={`M ${point.hubX} ${point.hubY} L ${point.x} ${point.y}`}
            stroke={point.color}
            stroke-opacity="0.28"
            stroke-width="1"
          />
        )}
      </For>
      <For each={layout().toolPoints}>
        {(point) => (
          <path
            d={`M ${point.hubX} ${point.hubY} L ${point.x} ${point.y}`}
            stroke="var(--v2-border-border-focus)"
            stroke-opacity="0.3"
            stroke-width="1"
          />
        )}
      </For>
      <For each={layout().edges}>
        {(edge) => {
          const hot = props.recalled.has(edge.a.node.id) || props.recalled.has(edge.b.node.id)

          return (
            <line
              x1={edge.a.x}
              y1={edge.a.y}
              x2={edge.b.x}
              y2={edge.b.y}
              stroke={hot ? "var(--v2-border-border-focus)" : "currentColor"}
              stroke-opacity={hot ? "0.9" : "0.55"}
              stroke-width={hot ? "2" : "1.25"}
            />
          )
        }}
      </For>
      <g transform={`translate(${cx} ${cy})`}>
        <circle r="11" fill="var(--v2-background-bg-layer-02)" stroke="var(--v2-border-border-focus)" stroke-width="2" />
        <text y="24" text-anchor="middle" fill="currentColor" font-size="11" font-weight="600">
          {props.centerLabel}
        </text>
      </g>
      <For each={layout().hubs}>
        {(hub) => (
          <g transform={`translate(${hub.x} ${hub.y})`}>
            <circle r="6" fill="var(--v2-background-bg-base)" stroke={hub.color} stroke-width="2" />
            <text y="-10" text-anchor="middle" fill="currentColor" fill-opacity="0.82" font-size="10" font-weight="600">
              {hub.label}
            </text>
          </g>
        )}
      </For>
      <For each={layout().toolPoints}>
        {(point) => (
          <g transform={`translate(${point.x} ${point.y})`}>
            <title>{props.toolTitle(point.tool)}</title>
            <circle r="4.5" fill="var(--v2-border-border-focus)" />
            <text y="15" text-anchor="middle" fill="currentColor" fill-opacity="0.8" font-size="10">
              {point.tool.tool}
            </text>
          </g>
        )}
      </For>
      <For each={layout().notePoints}>
        {(point) => {
          const isRecalled = () => props.recalled.has(point.node.id)
          const isSelected = () => props.selectedId === point.node.id

          return (
            <g
              role="button"
              tabIndex={0}
              aria-label={point.node.title}
              transform={`translate(${point.x} ${point.y})`}
              class="cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--v2-border-border-focus)]"
              onClick={() => props.onSelect(point.node)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault()
                  props.onSelect(point.node)
                }
              }}
            >
              <title>{`${point.node.title}: ${point.node.detail}`}</title>
              <Show when={isRecalled() || isSelected()}>
                <circle
                  r={point.node.pinned ? 12 : 9.5}
                  fill="none"
                  stroke="var(--v2-border-border-focus)"
                  stroke-width={isSelected() ? "2" : "1.5"}
                  stroke-dasharray={isSelected() ? undefined : "3 2"}
                />
              </Show>
              <circle r={point.node.pinned ? 7 : 5} fill={point.color} />
              <text
                y={point.y < cy ? -11 : 17}
                text-anchor="middle"
                fill="currentColor"
                font-size="11"
                font-weight={isSelected() || isRecalled() ? "600" : "400"}
              >
                {point.node.title.length > 18 ? `${point.node.title.slice(0, 17)}…` : point.node.title}
              </text>
            </g>
          )
        }}
      </For>
    </svg>
  )
}
