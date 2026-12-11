import path from "node:path"
import { AICore } from "@opencode/core/ai-core"
import { Global } from "@opencode/util/global"
import { Effect, Option } from "effect"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"

export default Runtime.handler(
  Commands.commands["ai-core"],
  Effect.fn("cli.ai-core")(function* (input) {
    const global = yield* Global.Service
    const directory = path.resolve(Option.getOrElse(input.directory, process.cwd))
    const stats = yield* AICore.open(global.state, directory).stats

    process.stdout.write(
      JSON.stringify(
        stats.toSorted((a, b) => a.tool.localeCompare(b.tool)),
        null,
        2,
      ) + "\n",
    )
  }),
)
