import { WebContentsView, session } from "electron"
import type { Plugin } from "@opencode/plugin/gui/main"
import { guardWorkspaceNavigation } from "../workspace-navigation"
import { Benchmarks, rankings } from "./contract"

const setup: Plugin.MainSetup = (ctx) => {
  const isolated = session.fromPartition("aai-benchmarks")
  isolated.setPermissionCheckHandler(() => false)
  isolated.setPermissionRequestHandler((_contents, _permission, callback) => callback(false))
  const pages = new Map<string, { window: number; close: () => void }>()

  ctx.windows.on("close", (window) => {
    pages.forEach((page) => {
      if (page.window === window.id) page.close()
    })
  })
  ctx.onCleanup(() => pages.forEach((page) => page.close()))

  ctx.provide(Benchmarks, {
    open: async (_input, caller) => {
      caller.signal.throwIfAborted()
      const window = ctx.windows.get(caller.window)

      if (!window || window.isDestroyed()) throw new Error("benchmarks.window")

      const view = new WebContentsView({
        webPreferences: {
          session: isolated,
          nodeIntegration: false,
          contextIsolation: true,
          sandbox: true,
          webSecurity: true,
          webviewTag: false,
        },
      })

      const contents = view.webContents
      guardWorkspaceNavigation(contents, (input) => URL.parse(input)?.origin === "https://openrouter.ai", https)
      contents.setWindowOpenHandler(() => ({ action: "deny" }))

      const embed = ctx.embeds.create(view, window)

      const close = () => {
        pages.delete(embed.id)
        embed.dispose()

        if (!contents.isDestroyed()) contents.close({ waitForBeforeUnload: false })
      }

      pages.set(embed.id, { window: caller.window, close })

      caller.signal.addEventListener("abort", close, { once: true })
      // Closing the view also rejects loadURL if a navigation stalls.
      const timeout = setTimeout(close, 30_000)
      await contents
        .loadURL(rankings)
        .catch((error: Error) => {
          if (pages.has(embed.id)) close()
          throw error
        })
        .finally(() => {
          clearTimeout(timeout)
          caller.signal.removeEventListener("abort", close)
        })

      if (!pages.has(embed.id)) throw new Error("benchmarks.closed")
      embed.show(true)

      return { embed: embed.id }
    },
    close: (input, caller) => {
      const page = pages.get(input.embed)

      if (page?.window === caller.window) page.close()
    },
  })
}

function https(input: string) {
  const url = URL.parse(input)

  return !!url && url.protocol === "https:" && !url.username && !url.password
}

export default setup
