import { createSignal, For, Show } from "solid-js"
import { Button } from "@opencode/ui/button"
import { usePlugin } from "@opencode/plugin/gui"
import { gameDevEngineNames, gameDevMcpConfig } from "@opencode/util/gamedev-presets"
import { SkillLibrary } from "./contract"
import type definition from "./index"

type Report = { directory: string; added: number; current: number; conflicts: readonly string[] }

type Status =
  | { type: "idle" }
  | { type: "installing" }
  | { type: "done"; report: Report }
  | { type: "failed"; error: string }

export default function StudioPage() {
  const ctx = usePlugin<typeof definition>()
  const service = ctx.use(SkillLibrary)
  const [status, setStatus] = createSignal<Status>({ type: "idle" })
  const [copied, setCopied] = createSignal("")
  const [copyError, setCopyError] = createSignal("")

  const report = () => {
    const current = status()

    return current.type === "done" ? current.report : undefined
  }

  const error = () => {
    const current = status()

    return current.type === "failed" ? current.error : undefined
  }

  const install = async () => {
    const desktop = ctx.desktop
    const client = service()

    if (!desktop || client.status !== "active" || status().type === "installing") return

    setStatus({ type: "installing" })

    await desktop
      .pick({ directory: true, title: ctx.t("studio.picking") })
      .then(async ([directory]) => {
        if (!directory) return setStatus({ type: "idle" })

        const result = await client.value.installStudio({ directory })

        setStatus({ type: "done", report: result })
      })
      .catch((cause: unknown) => setStatus({ type: "failed", error: String(cause) }))
  }

  const copy = async (engine: (typeof gameDevEngineNames)[number]) => {
    setCopied("")
    setCopyError("")
    await ctx.system.copy(gameDevMcpConfig(engine)).then(
      () => setCopied(ctx.t("studio.copied", { engine })),
      (cause: unknown) => setCopyError(String(cause)),
    )
  }

  return (
    <section class="aai-skill-library">
      <p>{ctx.t("studio.description")}</p>
      <div class="aai-skill-search">
        <Button
          variant="contrast"
          disabled={service().status !== "active" || status().type === "installing"}
          onClick={() => void install()}
        >
          {ctx.t(status().type === "installing" ? "studio.installing" : "studio.pick")}
        </Button>
      </div>
      <Show when={error()}>{(message) => <p role="alert">{message()}</p>}</Show>
      <Show when={report()} keyed>
        {(result) => (
          <div class="aai-skill-preview" role="status">
            <p>
              {ctx.t("studio.finish", { added: result.added, current: result.current, directory: result.directory })}
            </p>
            <p>{ctx.t("studio.next")}</p>
            <Show when={result.conflicts.length > 0}>
              <details>
                <summary>{ctx.t("studio.conflicts")}</summary>
                <ul>
                  <For each={result.conflicts}>{(file) => <li>{file}</li>}</For>
                </ul>
              </details>
            </Show>
          </div>
        )}
      </Show>
      <h3>{ctx.t("studio.engines")}</h3>
      <p>{ctx.t("studio.engineHelp")}</p>
      <div class="aai-skill-search">
        <For each={gameDevEngineNames}>
          {(engine) => <Button onClick={() => void copy(engine)}>{ctx.t("studio.copy", { engine })}</Button>}
        </For>
      </div>
      <Show when={copied()}>
        <p role="status">{copied()}</p>
      </Show>
      <Show when={copyError()}>
        <p role="alert">{copyError()}</p>
      </Show>
    </section>
  )
}
