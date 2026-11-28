import { expect } from "bun:test"
import { Effect } from "effect"
import { SystemPart } from "@opencode/ai/effect"
import { Agent } from "@opencode/core/agent"
import { JarvisPlugin } from "@opencode/core/plugin/jarvis"
import { Plugin } from "@opencode/core/plugin"
import { PluginHooks } from "@opencode/core/plugin/hooks"
import { PluginHost } from "@opencode/core/plugin/host"
import { Session } from "@opencode/core/session"
import { Model } from "@opencode/schema/model"
import { Provider } from "@opencode/core/provider"
import type { SessionHooks } from "@opencode/plugin/effect/session"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)

it.effect("Jarvis appends personality without replacing the agent system, tools, model or options", () =>
  Effect.gen(function* () {
    const hooks = yield* PluginHooks.Service
    const plugins = yield* Plugin.Service
    const host = yield* PluginHost.make(plugins, "test")
    yield* JarvisPlugin.Plugin.effect(host)
    const input: SessionHooks["context"] = {
      sessionID: Session.ID.make("ses_jarvis"),
      agent: Agent.defaultID,
      model: Model.Ref.make({ providerID: Provider.ID.make("test"), id: Model.ID.make("test") }),
      system: [SystemPart.make("Existing project and permission instructions")],
      messages: [],
      tools: { shell: { description: "Existing shell", input: { type: "object" } } },
      options: { temperature: 0.2 },
    }
    const result = yield* hooks.trigger("session", "context", input)
    expect(result.system.map((part) => part.text)).toEqual([
      "Existing project and permission instructions",
      JarvisPlugin.personality,
    ])
    expect(result.tools).toEqual(input.tools)
    expect(result.model).toEqual(input.model)
    expect(result.options).toEqual(input.options)
    const secondary = yield* hooks.trigger("session", "generate", {
      ...input,
      system: [SystemPart.make("Existing side chat constraints")],
    })
    expect(secondary.system.map((part) => part.text)).toEqual([
      "Existing side chat constraints",
      JarvisPlugin.personality,
    ])
    expect(secondary.model).toEqual(input.model)
    expect(secondary.tools).toEqual(input.tools)

    const child = yield* hooks.trigger("session", "context", {
      ...input,
      agent: Agent.ID.make("explore"),
      system: [SystemPart.make("Find files and report what you find.")],
    })
    expect(child.system.map((part) => part.text)).toEqual(["Find files and report what you find."])
  }),
)
