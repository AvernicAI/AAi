import path from "node:path"
import { EOL } from "node:os"
import { Effect, Option } from "effect"
import { installGameDevStudio } from "@opencode/util/gamedev-studio"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"

export default Runtime.handler(
  Commands.commands.gamedev,
  Effect.fn("cli.gamedev")(function* (input) {
    const project = path.resolve(Option.getOrElse(input.project, process.cwd))
    const report = yield* Effect.tryPromise({
      try: () => installGameDevStudio(project),
      catch: (error) => error,
    })

    process.stdout.write(
      [
        `AAi GameDev Studio in ${report.directory}`,
        `${report.added} added · ${report.current} already current · ${report.conflicts.length} existing edits kept`,
        ...report.conflicts.map((file) => `Kept ${file}`),
        "Choose game-lead in AAi. Engine presets and setup instructions are in .opencode/gamedev-studio.",
        "",
      ].join(EOL),
    )
  }),
)
