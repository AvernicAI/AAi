import { createMemo, createSignal, onCleanup, Show } from "solid-js"
import { createKeyed, Style, type Plugin } from "@opencode/plugin/gui"
import { BuiltinSlot } from "@opencode/plugin/gui/builtin"
import { Changes } from "@opencode/plugin/gui/review"
import { showToast } from "@opencode/ui/toast"
import { IdeEditor } from "../ide/contract"
import { AgentTerminal } from "../terminal/contract"
import { activity } from "./activity"
import { Jarvis, Speech } from "./contract"
import { orbPixels } from "./orb-pixels"
import { speak, speechChunks } from "./playback"
import type definition from "./index"
import css from "./styles.css?inline"

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  const preferences = ctx.stores.preferences
  const voice = ctx.use(Speech)
  const editor = ctx.use(IdeEditor)
  const terminal = ctx.use(AgentTerminal)
  const changes = ctx.use(Changes)
  const [level, setLevel] = createSignal(0)
  const [task, setTask] = createSignal<{ id: string; status: string; session: string }>()

  const current = () => ctx.sessions.current()

  const messages = () => {
    const session = current()

    return session ? session.server.data.session.message.list(session.id) : []
  }

  const work = createMemo(() => activity(messages()))

  const commandFailed = () => {
    const session = current()
    const started = session?.server.data.session.get(session.id)?.time.busy

    if (!session || started === undefined) return false

    const latest = session.server.data.shell
      .listBySession(session.id)
      .filter((shell) => shell.time.started >= started)
      .toSorted((a, b) => b.time.started - a.time.started)[0]

    return !!latest && latest.status !== "running" && (latest.status !== "exited" || latest.exit !== 0)
  }

  const announce = () => showToast({ variant: "success", title: ctx.t("title"), description: ctx.t("success") })

  const label = () => {
    const session = current()

    if (!session) return "idle"

    if (!session.server.connected) return "disconnected"

    if (session.server.data.session.permission.list(session.id)?.length) return "waiting"

    if (task()?.session === session.key && task()?.status === "running") return "running"

    if (session.server.data.session.status(session.id) === "running" || session.background.length) {
      if (work().editing) return "editing"

      if (work().shell) return "running"

      return work().responding ? "typing" : "thinking"
    }

    const outcome = session.server.data.session.get(session.id)?.outcome

    if (outcome === "failed" || commandFailed() || (task()?.session === session.key && task()?.status === "failed"))
      return "error"

    return outcome === "succeeded" ? "success" : "idle"
  }

  ctx.provide(Jarvis, {
    task(next) {
      const previous = task()
      setTask(next)

      if (previous?.id === next.id && previous.status === "running" && next.status === "completed") announce()
    },
  })

  // The idle record ends one run. Starting with the current tail leaves restored chat history silent.
  createKeyed(
    () => current()?.key,
    () => {
      const [started, setStarted] = createSignal<number>()
      createKeyed(() => {
        const session = current()

        if (session?.server.data.session.status(session.id) === "running") {
          return session.server.data.session.get(session.id)?.time.busy
        }
      }, setStarted)

      const seen = new Set(
        messages()
          .filter((message) => message.type === "idle")
          .map((message) => message.id),
      )

      const completed = createMemo(() => {
        const runStarted = started()

        if (runStarted === undefined) return
        const list = messages()
        const end = list.findLastIndex((message) => message.type === "idle")
        const idle = list[end]

        if (!idle || idle.type !== "idle" || idle.time.created < runStarted || seen.has(idle.id)) return
        const begin = list.slice(0, end).findLastIndex((message) => message.type === "idle" || message.type === "user")
        const reply = list.slice(begin + 1, end).findLast((message) => message.type === "assistant")

        if (!reply || reply.type !== "assistant" || !reply.time.completed) return

        return {
          id: idle.id,
          outcome: idle.outcome,
          text: reply.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(" "),
        }
      })

      createKeyed(
        completed,
        (reply) => {
          if (reply.outcome === "succeeded" && !commandFailed()) announce()

          if (reply.outcome === "interrupted" || !preferences.value.speech) return

          const playback = { started: false }
          createKeyed(
            () => (preferences.value.speech && voice().status === "active" ? true : undefined),
            () => {
              const service = voice()

              if (service.status !== "active" || playback.started) return
              const chunks = speechChunks(reply.text)

              if (!chunks.length) return
              playback.started = true
              const controller = new AbortController()
              onCleanup(() => controller.abort())
              const signal = controller.signal
              void speak(chunks, (text) => service.value.synthesize({ text }, { signal }), setLevel, signal).catch(
                () => {
                  if (!signal.aborted && !ctx.signal.aborted) {
                    showToast({ title: ctx.t("title"), description: ctx.t("unavailable"), variant: "error" })
                  }
                },
              )
            },
          )
        },
        { equals: (previous, next) => previous?.id === next?.id },
      )
    },
  )

  createKeyed(
    () => current()?.key,
    () => {
      const revealed = new Set(work().files.map((file) => `${file.id}:${file.path}`))
      createKeyed(
        () => JSON.stringify(work().files),
        () => {
          const session = current()
          const bridge = editor()

          if (!session || bridge.status !== "active") return
          work().files.forEach((file) => {
            const id = `${file.id}:${file.path}`

            if (revealed.has(id)) return
            revealed.add(id)
            bridge.value.reveal({ session: session.key, path: file.path, revision: file.id })
            const screen = ctx.screen.current()
            const review = changes()

            if (screen && review.status === "active") onCleanup(review.value.watch(screen, "files"))
          })
        },
      )
    },
  )
  createKeyed(
    () => {
      const tool = work().running
      const session = current()

      return session && tool?.name === "shell" ? `${session.key}:${tool.id}` : undefined
    },
    () => {
      const session = current()
      const bridge = terminal()

      if (session && bridge.status === "active") bridge.value.open(session)
    },
  )

  const Orb = () => <span aria-hidden="true" class="jarvis-orb" style={{ "--jarvis-level": level() }} />
  ctx.add(Style, `${css}\n.jarvis-orb { --jarvis-pixels: ${orbPixels()}; }`)
  ctx.add(BuiltinSlot, {
    at: "session.header",
    render: (input) => (
      <Show when={input.active}>
        <span class="jarvis-status">
          <Show when={voice().status === "active"} fallback={<Orb />}>
            <button
              type="button"
              aria-label={ctx.t("voice")}
              title={ctx.t("voice")}
              aria-pressed={preferences.value.speech}
              onClick={() =>
                void preferences.update((draft) => {
                  draft.speech = !draft.speech
                })
              }
            >
              <Orb />
            </button>
          </Show>
          <span role="status">
            {ctx.t("title")} · {ctx.t(label())}
          </span>
          <Show when={work().files.at(-1)}>
            {(file) => (
              <button
                type="button"
                disabled={changes().status !== "active"}
                onClick={() => {
                  const review = changes()

                  if (review.status === "active")
                    review.value.focus(input.session, input.screen.file.resolve(file().path))
                }}
              >
                {ctx.t("changes")}
              </button>
            )}
          </Show>
        </span>
      </Show>
    ),
  })
  ctx.add(BuiltinSlot, { at: "session.composer.todo.icon", render: () => <Orb /> })
}

export default setup
