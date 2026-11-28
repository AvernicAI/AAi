import { Contract, Ipc } from "@opencode/plugin/gui"
import { Schema } from "effect"

export const Jarvis = Contract.define<
  {
    task(input: { id: string; status: string; session: string }): void
  },
  "jarvis.state"
>("jarvis.state")

export const Speech = Ipc.define({
  id: "jarvis.speech",
  methods: {
    synthesize: {
      input: Schema.Struct({ text: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(900)) }),
      output: Schema.String,
    },
  },
})
