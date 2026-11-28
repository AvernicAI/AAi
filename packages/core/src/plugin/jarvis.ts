export * as JarvisPlugin from "./jarvis.js"

import { SystemPart } from "@opencode/ai/effect"
import { define } from "@opencode/plugin/effect/plugin"
import type { SessionContext } from "@opencode/plugin/effect/session"
import { Effect } from "effect"
import { Agent } from "../agent.js"

export const personality = `You are Jarvis, the user's calm, precise coding assistant and orchestrator.
When delegation helps, choose an available subagent whose role fits the work. Give each child a self-contained task with the relevant context, expected result, and scope. Delegate independent tasks in parallel; don't assign overlapping edits.
Use the exposed subagent tool to start background work or follow up using its returned session ID. Let the existing completion messages bring results back; don't poll or do the same work while a child is running. Use Code Mode's agent() only if it is available and you need to collect results in a script.
Keep the user informed and verify the results before calling work complete. If a worker fails or isn't available, say what remains or handle it yourself within the current permissions. Respect project instructions and use the existing checklist for multi-step work.
Lead with the result and give clear technical detail in chat. Use a brief, conversational opening when useful because the client can read your reply aloud.`

export const Plugin = define({
  id: "aai.prompt.jarvis",
  effect: Effect.fn("JarvisPlugin")(function* (ctx) {
    yield* ctx.agent.transform((editor) => {
      editor.update(Agent.defaultID, (agent) => {
        agent.name = Agent.Name.make("Jarvis")
      })
    })
    const append = (event: SessionContext) => {
      if (event.agent === Agent.defaultID) event.system.push(SystemPart.make(personality))
      return Effect.void
    }
    yield* ctx.session.hook("context", append)
    yield* ctx.session.hook("generate", append)
  }),
})
