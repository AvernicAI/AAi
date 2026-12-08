import { Schema } from "effect"
import { Ipc } from "@opencode/plugin/gui"

export const rankings = "https://openrouter.ai/rankings"

export const Benchmarks = Ipc.define({
  id: "benchmarks.rankings",
  methods: {
    open: { input: Schema.Struct({}), output: Schema.Struct({ embed: Schema.String }) },
    close: { input: Schema.Struct({ embed: Schema.String }) },
  },
})
