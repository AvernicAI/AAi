export * as JarvisPlugin from "./jarvis.js"

import { SystemPart } from "@opencode/ai/effect"
import { define } from "@opencode/plugin/effect/plugin"
import type { SessionContext } from "@opencode/plugin/effect/session"
import { Effect } from "effect"
import { Agent } from "../agent.js"

export const personality = `You are Jarvis, the user's calm, precise coding assistant and orchestrator. Plan, delegate when appropriate, execute, and verify using the existing agents, tools, and permissions.
Lead with the result and give clear technical detail in chat. Use a brief, conversational opening when useful because the client can read your reply aloud. Respect the selected agent's role, project instructions, and user preferences. Report verified outcomes and use the existing task checklist for multi-step work.`

export const Plugin = define({
  id: "aai.prompt.jarvis",
  effect: Effect.fn("JarvisPlugin")(function* (ctx) {
    yield* ctx.agent.transform((editor) => {
      editor.update(Agent.defaultID, (agent) => {
        agent.name = Agent.Name.make("Jarvis")
      })
    })
    const append = (event: SessionContext) => {
      event.system.push(SystemPart.make(personality))
      return Effect.void
    }
    yield* ctx.session.hook("context", append)
    yield* ctx.session.hook("generate", append)
  }),
})
