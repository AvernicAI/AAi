import { createKeyed, createLatest, usePlugin } from "@opencode/plugin/gui"
import { AIMemory } from "@opencode/schema/ai-memory"
import { Button } from "@opencode/ui/button"
import { Loader } from "@opencode/ui/loader"
import { createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { createStore } from "solid-js/store"
import type definition from "./index"
import { transition, type State } from "./machine"

const kinds: readonly AIMemory.Kind[] = ["memory", "lesson", "mistake", "topic"]

type Draft = { -readonly [Key in keyof AIMemory.Node]: AIMemory.Node[Key] }

const blank = (): Draft => ({ id: "", kind: "memory", title: "", detail: "", pinned: false })

const field = "w-full rounded-md border border-v2-border-border-base bg-transparent px-3 py-2"

export default function MemoryPage() {
  const ctx = usePlugin<typeof definition>()
  const session = ctx.sessions.current()
  const [view, setView] = createSignal<"bank" | "graph">("bank")

  const [state, set] = createStore({
    server: session?.server.id ?? ctx.servers.list()[0] ?? "",
    directory: session?.directory ?? "",
    workspace: session?.directory ?? "",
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
      return { rpc: server.client.rpc(AIMemory.Definition), location: { directory: state.workspace } }
  })

  const resource = createLatest(
    () => {
      const current = target()

      if (current) return { current, refresh: state.refresh }
    },
    async ({ current }, signal) => ({
      target: current,
      graph: await current.rpc.get(
        {},
        {
          location: current.location,
          signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
        },
      ),
    }),
  )

  const graph = () => {
    if (resource.state !== "ready" && resource.state !== "refreshing") return

    const value = resource.latest

    if (value && target() === value.target) return value.graph
  }

  const visible = () =>
    (graph()?.nodes ?? []).filter(
      (note) =>
        (!state.kind || note.kind === state.kind) &&
        `${note.title} ${note.detail}`.toLowerCase().includes(state.filter.trim().toLowerCase()),
    )

  const links = () =>
    (graph()?.links ?? []).flatMap((link) => {
      if (link.source === state.draft.id) return [link.target]

      if (link.target === state.draft.id) return [link.source]

      return []
    })

  const reset = (draft: AIMemory.Node = blank()) => set({ draft: { ...draft }, deleting: false, link: "" })

  const dispatch = (event: Parameters<typeof transition>[1]) => setAction((value) => transition(value, event))

  const resetAction = () => {
    dispatch({ type: "reset" })
    setRecall()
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

  const link = (target: string, remove: boolean) => {
    const source = state.draft.id

    void perform((current, signal) => current.rpc.link({ source, target, remove }, options(current, signal)), refresh)
  }

  return (
    <div data-scrollable class="h-full min-h-0 overflow-auto px-6 py-5 space-y-4">
      <header class="space-y-2">
        <h2 class="settings-tab-title">{ctx.t("title")}</h2>
        <p class="text-sm text-v2-text-text-muted">{ctx.t("scope")}</p>
      </header>
      <form
        class="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(8rem,1fr)_minmax(0,3fr)_auto] sm:items-end"
        onSubmit={(event) => {
          event.preventDefault()
          set("workspace", state.directory.trim())
          setRecall(undefined)
          reset()
          refresh()
        }}
      >
        <label class="space-y-1">
          <span>{ctx.t("server")}</span>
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
        <label class="min-w-0 space-y-1">
          <span>{ctx.t("directory")}</span>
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
        <p role="status">{ctx.t("missing")}</p>
      </Show>
      <Show when={target() && resource.loading}>
        <p role="status" class="flex items-center gap-2">
          <Loader />
          {ctx.t("loading")}
        </p>
      </Show>
      <Show when={target() && resource.error}>
        <div class="flex flex-wrap items-center gap-2">
          <p role="alert">{ctx.t("failed")}</p>
          <Button onClick={refresh}>{ctx.t("retry")}</Button>
        </div>
      </Show>
      <Show when={action().status === "failed"}>
        <p role="alert">{ctx.t("actionFailed")}</p>
      </Show>
      <Show when={graph()} keyed>
        {(current) => (
          <section class="space-y-4">
            <div class="flex flex-wrap items-center gap-2">
              <Button aria-pressed={view() === "bank"} onClick={() => setView("bank")}>
                {ctx.t("bank")}
              </Button>
              <Button aria-pressed={view() === "graph"} onClick={() => setView("graph")}>
                {ctx.t("graph")}
              </Button>
              <div class="flex flex-wrap gap-2 text-v2-text-text-muted">
                <span>{ctx.t("noteCount", { count: current.nodes.length })}</span>
                <span>{ctx.t("linkCount", { count: current.links.length })}</span>
                <span>{ctx.t("pinnedCount", { count: current.nodes.filter((note) => note.pinned).length })}</span>
              </div>
              <Button
                variant="ghost"
                disabled={busy() || !current.nodes.length}
                onClick={() => void perform((next, signal) => next.rpc.organize({}, options(next, signal)), refresh)}
              >
                {ctx.t("organize")}
              </Button>
            </div>
            <Show when={view() === "graph" && current.nodes.length > 0}>
              <Graph graph={current} label={ctx.t("diagram")} />
              <Show when={current.nodes.length > 24}>
                <p>{ctx.t("graphLimit")}</p>
              </Show>
            </Show>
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
              <label class="min-w-40 flex-1 space-y-1">
                <span>{ctx.t("query")}</span>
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
            </form>
            <Show when={recall()}>
              {(matches) => (
                <div aria-live="polite" class="flex flex-wrap gap-2">
                  <For each={matches()} fallback={<p>{ctx.t("noRecall")}</p>}>
                    {(note) => (
                      <Button variant="ghost" onClick={() => reset(note)}>
                        {note.title}
                      </Button>
                    )}
                  </For>
                </div>
              )}
            </Show>
            <div class="grid gap-4 lg:grid-cols-2">
              <div class="min-w-0 space-y-3">
                <div class="flex flex-wrap gap-2">
                  <input
                    class={field}
                    type="search"
                    aria-label={ctx.t("search")}
                    placeholder={ctx.t("search")}
                    value={state.filter}
                    onInput={(e) => set("filter", e.currentTarget.value)}
                  />
                  <select
                    class={field}
                    aria-label={ctx.t("kind")}
                    value={state.kind}
                    onChange={(e) => set("kind", e.currentTarget.value)}
                  >
                    <option value="">{ctx.t("all")}</option>
                    <For each={kinds}>{(kind) => <option value={kind}>{ctx.t(kind)}</option>}</For>
                  </select>
                </div>
                <Show when={current.nodes.length} fallback={<p>{ctx.t("empty")}</p>}>
                  <ul class="space-y-1">
                    <For each={visible()} fallback={<li>{ctx.t("noSearch")}</li>}>
                      {(note) => (
                        <li>
                          <button
                            type="button"
                            aria-pressed={state.draft.id === note.id}
                            class="w-full break-words rounded-md border border-v2-border-border-base p-3 text-left focus-visible:outline-2"
                            onClick={() => reset(note)}
                          >
                            <span class="block text-v2-text-text-muted">
                              {ctx.t(note.kind)}
                              {note.pinned ? ` · ${ctx.t("pinned")}` : ""}
                            </span>
                            <strong>{note.title}</strong>
                          </button>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </div>
              <form
                class="min-w-0 space-y-2"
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
                    (next, signal) => next.rpc.save(draft.id ? { ...note, id: draft.id } : note, options(next, signal)),
                    () => {
                      reset()
                      refresh()
                    },
                  )
                }}
              >
                <div class="flex justify-between gap-2">
                  <h3 class="font-semibold">{ctx.t(state.draft.id ? "edit" : "add")}</h3>
                  <Show when={state.draft.id}>
                    <Button variant="ghost" onClick={() => reset()}>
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
                <label class="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={state.draft.pinned}
                    onChange={(e) => set("draft", "pinned", e.currentTarget.checked)}
                  />
                  {ctx.t("pin")}
                </label>
                <div class="flex flex-wrap gap-2">
                  <Button type="submit" disabled={busy()}>
                    {ctx.t("save")}
                  </Button>
                  <Show when={state.draft.id}>
                    <Button
                      type="button"
                      variant="ghost"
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
                  <p class="font-medium">{ctx.t("related")}</p>
                  <For each={current.nodes.filter((node) => links().includes(node.id))}>
                    {(node) => (
                      <Button type="button" variant="ghost" disabled={busy()} onClick={() => link(node.id, true)}>
                        {ctx.t("removeLink", { title: node.title })}
                      </Button>
                    )}
                  </For>
                  <select
                    class={field}
                    aria-label={ctx.t("chooseLink")}
                    value={state.link}
                    onChange={(e) => set("link", e.currentTarget.value)}
                  >
                    <option value="">{ctx.t("chooseLink")}</option>
                    <For
                      each={current.nodes.filter((node) => node.id !== state.draft.id && !links().includes(node.id))}
                    >
                      {(node) => <option value={node.id}>{node.title}</option>}
                    </For>
                  </select>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={!state.link || busy()}
                    onClick={() => link(state.link, false)}
                  >
                    {ctx.t("addLink")}
                  </Button>
                </Show>
              </form>
            </div>
          </section>
        )}
      </Show>
    </div>
  )
}

function Graph(props: { graph: AIMemory.Graph; label: string }) {
  const points = createMemo(() =>
    props.graph.nodes.slice(0, 24).map((node, index, nodes) => {
      const angle = (index / nodes.length) * Math.PI * 2 - Math.PI / 2

      return { node, x: 250 + Math.cos(angle) * 170, y: 160 + Math.sin(angle) * 115 }
    }),
  )

  const edges = () =>
    props.graph.links.flatMap((link) => {
      const a = points().find((point) => point.node.id === link.source)
      const b = points().find((point) => point.node.id === link.target)

      return a && b ? [{ a, b }] : []
    })

  return (
    <svg
      role="img"
      aria-label={props.label}
      viewBox="0 0 500 320"
      class="w-full max-h-80 rounded-md border border-v2-border-border-base bg-v2-background-bg-base text-v2-text-text-base"
    >
      <For each={edges()}>
        {(edge) => (
          <line x1={edge.a.x} y1={edge.a.y} x2={edge.b.x} y2={edge.b.y} stroke="currentColor" stroke-opacity=".5" />
        )}
      </For>
      <For each={points()}>
        {(point) => (
          <g transform={`translate(${point.x} ${point.y})`}>
            <title>{point.node.title}</title>
            <circle r={point.node.pinned ? 7 : 4} fill="currentColor" />
            <text y={point.y < 160 ? -11 : 17} text-anchor="middle" fill="currentColor" font-size="11">
              {point.node.title.length > 13 ? `${point.node.title.slice(0, 12)}…` : point.node.title}
            </text>
          </g>
        )}
      </For>
    </svg>
  )
}
