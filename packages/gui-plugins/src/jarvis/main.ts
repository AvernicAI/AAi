import { app } from "electron"
import { existsSync } from "node:fs"
import path from "node:path"
import type { Plugin } from "@opencode/plugin/gui/main"
import { Speech } from "./contract"
import { createVoice } from "./voice"

const setup: Plugin.MainSetup = (ctx) => {
  if (process.platform !== "win32" || process.arch !== "x64") return
  const resources = app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), "resources")
  const directory = path.join(resources, "jarvis-voice")

  if (!existsSync(path.join(directory, "jarvis-voice.exe"))) return

  const voice = createVoice(directory)
  ctx.onCleanup(voice.close)
  ctx.provide(Speech, { synthesize: (input, caller) => voice.synthesize(input.text, caller.signal) })
}

export default setup
