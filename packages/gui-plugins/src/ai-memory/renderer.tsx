import { Command, SettingsPage, type Plugin } from "@opencode/plugin/gui"
import { lazy } from "solid-js"
import type definition from "./index"

const MemoryPage = lazy(() => import("./page"))

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  ctx.add(Command, () => ({
    id: "open",
    title: ctx.t("title"),
    run: () => ctx.layout.settings("ai-memory"),
  }))

  ctx.add(SettingsPage, {
    id: "ai-memory",
    icon: "outline-brain",
    layout: "fill",
    get title() {
      return ctx.t("title")
    },
    get entries() {
      return [
        {
          id: "ai-memory",
          title: ctx.t("title"),
          keywords: "ai core memory bank graph recall cache lessons mistakes topics",
        },
      ]
    },
    render: () => <MemoryPage />,
  })
}

export default setup
