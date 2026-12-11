import { expect, test } from "bun:test"
import { AIMemoryBank } from "@opencode/core/ai-memory"
import { KV } from "@opencode/core/kv"
import { AbsolutePath } from "@opencode/core/schema"
import type { AIMemory } from "@opencode/schema/ai-memory"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Effect } from "effect"
import { testEffect } from "./lib/effect"

const it = testEffect(LayerNode.compile(KV.node))
const notes: AIMemory.Node[] = [
  { id: "pin", kind: "memory", title: "Workspace convention", detail: "Run tests before changes.", pinned: true },
  { id: "topic", kind: "topic", title: "Renderer", detail: "UI work", pinned: false },
  { id: "lesson", kind: "lesson", title: "Renderer build", detail: "Check the startup log.", pinned: false },
  { id: "mistake", kind: "mistake", title: "Wrong directory", detail: "Use the worktree root.", pinned: false },
]

it.effect("keeps notes and links in their exact workspace through a second read", () =>
  Effect.gen(function* () {
    const kv = yield* KV.Service
    const location = { directory: AbsolutePath.make("/memory-project") }
    const graph = { nodes: notes, links: [{ source: "topic", target: "lesson" }] }

    yield* AIMemoryBank.open(kv, location).write(graph)

    expect(yield* AIMemoryBank.open(kv, location).read).toEqual(graph)
    expect(yield* AIMemoryBank.open(kv, { directory: AbsolutePath.make("/other-project") }).read).toEqual({
      nodes: [],
      links: [],
    })

    const bank = AIMemoryBank.open(kv, location)
    yield* bank.recordRecalls(["pin", "lesson"])
    yield* bank.recordRecalls(["pin"])
    expect(yield* bank.recalls).toEqual({ total: 2, nodes: { pin: 2, lesson: 1 } })

    yield* bank.pruneRecalls(new Set(["pin"]))
    expect(yield* bank.recalls).toEqual({ total: 2, nodes: { pin: 2 } })
    expect(yield* AIMemoryBank.open(kv, { directory: AbsolutePath.make("/other-project") }).recalls).toEqual({
      total: 0,
      nodes: {},
    })
  }),
)

test("recall keeps pinned notes, follows one link, and leaves unrelated notes out", () => {
  const graph = AIMemoryBank.organize({ nodes: notes, links: [] })

  expect(graph.links).toEqual([{ source: "topic", target: "lesson" }])
  expect(AIMemoryBank.organize(graph)).toEqual(graph)
  expect(AIMemoryBank.recall(graph, "Check the startup log").map((node) => node.id)).toEqual(["pin", "lesson", "topic"])
  expect(AIMemoryBank.recall(graph, "unrelated").map((node) => node.id)).toEqual(["pin"])
})
