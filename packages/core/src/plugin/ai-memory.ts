export * as AIMemoryPlugin from "./ai-memory.js"

import { randomUUID } from "node:crypto"
import { define } from "@opencode/plugin/effect/plugin"
import { AIMemory } from "@opencode/schema/ai-memory"
import { AICore } from "@opencode/util/ai-core"
import { Global } from "@opencode/util/global"
import { Effect, Option, Semaphore } from "effect"
import { AIMemoryFiles } from "../ai-memory-files.js"
import { AIMemoryBank } from "../ai-memory.js"
import { Config } from "../config.js"
import { Flag } from "../flag.js"
import { KV } from "../kv.js"
import { Location } from "../location.js"
import { Project } from "../project.js"

const scanned = new WeakMap<KV.Interface, Set<string>>()

export const Plugin = define({
  id: "aai.ai-memory",
  effect: Effect.fn(function* (ctx) {
    const location = yield* Location.Service
    const kv = yield* KV.Service
    const config = yield* Config.Service
    const flags = yield* Flag.Service
    const global = yield* Global.Service
    const root = AIMemoryFiles.root(global)
    const bank = AIMemoryBank.open(kv, location, root)
    const gate = yield* Semaphore.make(1)
    const projects = yield* Effect.serviceOption(Project.Service)
    const change = <E>(update: (graph: AIMemory.Graph) => Effect.Effect<AIMemory.Graph, E>) =>
      gate.withPermit(bank.read.pipe(Effect.flatMap(update), Effect.tap(bank.write)))
    const refresh = location.workspaceID === undefined
      ? Effect.tryPromise(() => AIMemoryFiles.project(root, global.home, location.directory)).pipe(
          Effect.flatMap((notes) => gate.withPermit(bank.importNotes(notes))),
          Effect.catch(() => Effect.logWarning("Could not scan workspace memory files", { root }).pipe(Effect.andThen(bank.read))),
        )
      : bank.read

    const readStatus = Effect.gen(function* () {
      const enabled = yield* flags.enabled("aai_ai_core")
      const recalls = yield* bank.recalls
      const stats = location.workspaceID === undefined ? yield* AICore.open(global.state, location.directory).stats : []

      return {
        enabled,
        totalRecalls: recalls.total,
        recalls: recalls.nodes,
        tools: stats.map((entry) => ({
          tool: entry.tool,
          completed: entry.completed,
          failed: entry.failed,
          weight: AICore.weight(stats, entry.tool),
        })),
      }
    })

    yield* ctx.rpc
      .register(AIMemory.Definition, {
        get: () => refresh,
        status: () => readStatus,
        toggle: ({ enabled }, context) =>
          Effect.gen(function* () {
            if (!config.update)
              return yield* Effect.fail(
                context.error("invalid", "Config updates are unavailable", { message: "Config updates are unavailable" }),
              )

            yield* config
              .update({ experimental: { aai_ai_core: enabled } })
              .pipe(
                Effect.mapError(() =>
                  context.error("invalid", "Could not update global config", { message: "Could not update global config" }),
                ),
              )

            return yield* readStatus
          }),
        save: (input, context) =>
          change((graph) => {
            const id = input.id ?? randomUUID()
            const title = input.title.trim()
            const detail = input.detail.trim()

            const invalid = (message: string) => Effect.fail(context.error("invalid", message, { message }))

            if (!title || !detail) return invalid("A memory needs a title and text")
            if (input.id && !graph.nodes.some((node) => node.id === id)) return invalid("The memory no longer exists")
            if (!input.id && graph.nodes.length >= 128) return invalid("The Memory Bank is full")

            const node = { id, title, detail, kind: input.kind, pinned: input.pinned }
            const nodes = input.id
              ? graph.nodes.map((current) => (current.id === id ? node : current))
              : [...graph.nodes, node]

            return Effect.succeed({ ...graph, nodes })
          }),
        remove: ({ id }) =>
          change((graph) =>
            Effect.succeed({
              nodes: graph.nodes.filter((node) => node.id !== id),
              links: graph.links.filter((link) => link.source !== id && link.target !== id),
            }),
          ).pipe(
            Effect.tap((graph) => bank.pruneRecalls(new Set(graph.nodes.map((node) => node.id))).pipe(Effect.ignore)),
          ),
        link: (input, context) =>
          change((graph) => {
            const edge = { source: input.source, target: input.target }
            const links = graph.links.filter((link) => !AIMemoryBank.sameLink(link, edge))

            if (input.remove) return Effect.succeed({ ...graph, links })
            const invalid = (message: string) => Effect.fail(context.error("invalid", message, { message }))

            if (
              edge.source === edge.target ||
              ![edge.source, edge.target].every((id) => graph.nodes.some((n) => n.id === id))
            )
              return invalid("Choose two different memories")
            if (links.length >= 256) return invalid("The Memory Bank has too many links")

            return Effect.succeed({ ...graph, links: [...links, edge] })
          }),
        organize: () => change((graph) => Effect.succeed(AIMemoryBank.organize(graph))),
        recall: (input) => refresh.pipe(Effect.map((graph) => AIMemoryBank.recall(graph, input.query))),
      })
      .pipe(Effect.orDie)

    if (location.workspaceID !== undefined) return

    const roots = scanned.get(kv) ?? new Set<string>()
    scanned.set(kv, roots)
    if (!roots.has(root)) {
      roots.add(root)
      yield* Effect.gen(function* () {
        yield* AIMemoryBank.backup(kv, root)
        const registered = Option.isSome(projects) ? yield* projects.value.list({ archived: true }) : []
        const directories = new Set(
          registered.filter((project) => project.id !== Project.ID.global)
            .flatMap((project) => [project.canonical, ...project.sandboxes]),
        )
        directories.delete(location.directory)
        yield* Effect.tryPromise(async () => {
          await AIMemoryFiles.machine(root, global)
          for (const directory of directories) await AIMemoryFiles.project(root, global.home, directory)
        }).pipe(Effect.catch(() => Effect.logWarning("Could not complete machine memory discovery", { root })))
      }).pipe(Effect.forkScoped)
    }
    yield* refresh.pipe(Effect.forkScoped)
  }),
})
