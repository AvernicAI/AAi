import { expect, test } from "bun:test"
import { mkdir, readdir } from "node:fs/promises"
import path from "node:path"
import { AIMemoryFiles } from "@opencode/core/ai-memory-files"
import { AIMemoryBank } from "@opencode/core/ai-memory"
import { KV } from "@opencode/core/kv"
import { AbsolutePath } from "@opencode/core/schema"
import type { AIMemory } from "@opencode/schema/ai-memory"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Effect } from "effect"
import { testEffect } from "./lib/effect"
import { tmpdirScoped } from "./fixture/tmpdir"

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

it.live("archives complete project memory files and remembers which notes were already imported", () =>
  Effect.gen(function* () {
    const kv = yield* KV.Service
    const temp = yield* tmpdirScoped()
    const directory = AbsolutePath.make(path.join(temp.path, "workspace"))
    const root = path.join(temp.path, "memorybank")
    const folder = path.join(directory, ".agents", "memory")
    const source = path.join(folder, "release-notes.md")
    const content = `# Building releases\n${"Use the current SDK. ".repeat(80)}`
    yield* Effect.tryPromise(async () => {
      await mkdir(folder, { recursive: true })
      await Bun.write(source, content)
      await Bun.write(path.join(folder, ".env"), "fixture=ignore")
    })

    const originals = yield* Effect.tryPromise(() => AIMemoryFiles.project(root, temp.path, directory))
    expect(originals.map((note) => note.title)).toEqual(["Building releases"])
    expect(originals[0].detail.length).toBe(1_000)

    const bank = AIMemoryBank.open(kv, { directory }, root)
    const imported = yield* bank.importNotes(originals)
    expect(imported.nodes).toEqual(originals)
    expect(yield* bank.importNotes(originals)).toEqual(imported)
    yield* bank.write({ nodes: [], links: [] })
    expect((yield* bank.importNotes(originals)).nodes).toEqual([])

    const sources = path.join(root, "sources")
    const archive = yield* Effect.tryPromise(() => readdir(sources))
    expect(archive).toHaveLength(1)
    expect(yield* Effect.tryPromise(() => Bun.file(path.join(sources, archive[0])).json())).toEqual({ source, content })

    const banks = path.join(root, "banks")
    const snapshots = yield* Effect.tryPromise(() => readdir(banks))
    expect(snapshots).toHaveLength(1)
    expect(yield* Effect.tryPromise(() => Bun.file(path.join(banks, snapshots[0])).json())).toEqual({ nodes: [], links: [] })
  }),
)

test("recall keeps pinned notes, follows one link, and leaves unrelated notes out", () => {
  const graph = AIMemoryBank.organize({ nodes: notes, links: [] })

  expect(graph.links).toEqual([{ source: "topic", target: "lesson" }])
  expect(AIMemoryBank.organize(graph)).toEqual(graph)
  expect(AIMemoryBank.recall(graph, "Check the startup log").map((node) => node.id)).toEqual(["pin", "lesson", "topic"])
  expect(AIMemoryBank.recall(graph, "unrelated").map((node) => node.id)).toEqual(["pin"])
})
