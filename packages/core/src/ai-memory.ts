export * as AIMemoryBank from "./ai-memory.js"

import { createHash } from "node:crypto"
import { AIMemory } from "@opencode/schema/ai-memory"
import type { Location } from "@opencode/schema/location"
import { NonNegativeInt } from "@opencode/schema/schema"
import { Effect, Option, Schema } from "effect"
import { AIMemoryFiles } from "./ai-memory-files.js"
import { KV } from "./kv.js"

const decode = Schema.decodeUnknownOption(AIMemory.Graph)
const RecallStats = Schema.Struct({
  total: NonNegativeInt,
  nodes: Schema.Record(Schema.String, NonNegativeInt),
})
const decodeRecalls = Schema.decodeUnknownOption(RecallStats)
const emptyRecalls = (): typeof RecallStats.Type => ({ total: 0, nodes: {} })
const stop = new Set(["also", "and", "for", "from", "that", "the", "this", "with", "would", "your"])
const words = (text: string) =>
  new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((w) => !stop.has(w)))

const graphPrefix = "aai:memory:v1:"
const recallPrefix = "aai:memory:recalls:v1:"
const importPrefix = "aai:memory:imports:v1:"
const decodeImports = Schema.decodeUnknownOption(Schema.Array(Schema.String))

function mirror(root: string, bucket: AIMemoryFiles.Bucket, key: string, value: unknown, onlyIfMissing = false) {
  return Effect.tryPromise(() => AIMemoryFiles.write(root, bucket, key, value, onlyIfMissing)).pipe(
    Effect.catch(() => Effect.logWarning("Could not write the AAi Memory Bank backup", { root, bucket })),
  )
}

export const backup = Effect.fn("AIMemoryBank.backup")(function* (kv: KV.Interface, root: string) {
  for (const [bucket, prefix] of [["banks", graphPrefix], ["recalls", recallPrefix], ["imports", importPrefix]] as const) {
    const entries = yield* KV.scanAll(kv, prefix)

    for (const entry of entries) {
      const key = entry.key.slice(prefix.length)

      if (/^[a-f0-9]{64}$/.test(key)) yield* mirror(root, bucket, key, entry.value, true)
    }
  }
})

export function open(kv: KV.Interface, location: Location.Ref, root?: string) {
  const scope = createHash("sha256")
    .update(JSON.stringify([location.workspaceID ?? "", location.directory]))
    .digest("hex")
  const key = `${graphPrefix}${scope}`
  const recallKey = `${recallPrefix}${scope}`
  const importKey = `${importPrefix}${scope}`
  const load = (key: string, bucket: AIMemoryFiles.Bucket) =>
    kv.get(key).pipe(Effect.flatMap((value) =>
      value === undefined && root ? Effect.promise(() => AIMemoryFiles.read(root, bucket, scope)) : Effect.succeed(value),
    ))
  const persist = (key: string, bucket: AIMemoryFiles.Bucket, value: KV.Value) =>
    kv.set(key, value).pipe(Effect.tap(() => (root ? mirror(root, bucket, scope, value) : Effect.void)))
  const read = load(key, "banks")
    .pipe(Effect.map((value): AIMemory.Graph => Option.getOrElse(decode(value), () => ({ nodes: [], links: [] }))))
  const write = (graph: AIMemory.Graph) => persist(key, "banks", graph)
  const writeRecalls = (value: typeof RecallStats.Type) => persist(recallKey, "recalls", value)

  const readRecalls = load(recallKey, "recalls")
    .pipe(Effect.map((value): typeof RecallStats.Type => Option.getOrElse(decodeRecalls(value), emptyRecalls)))

  return {
    read,
    write,
    importNotes: Effect.fn("AIMemoryBank.importNotes")(function* (notes: readonly AIMemory.Node[]) {
      const graph = yield* read
      const prior = yield* load(importKey, "imports")
      const seen = new Set(Option.getOrElse(decodeImports(prior), () => []))
      const known = new Set(graph.nodes.map((node) => node.id))
      const candidates = [...new Map(notes.map((note) => [note.id, note])).values()]
        .filter((note) => !seen.has(note.id) && !known.has(note.id))
        .slice(0, 128 - graph.nodes.length)

      if (!candidates.length) return graph

      const next = { ...graph, nodes: [...graph.nodes, ...candidates] }
      yield* write(next)
      yield* persist(importKey, "imports", [...seen, ...candidates.map((note) => note.id)])
      return next
    }),
    recalls: readRecalls,
    recordRecalls: (ids: ReadonlyArray<string>) => {
      if (ids.length === 0) return Effect.void

      return readRecalls.pipe(
        Effect.flatMap((current) => {
          const counts = new Map(Object.entries(current.nodes))

          for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)

          return writeRecalls({ total: current.total + 1, nodes: Object.fromEntries(counts) })
        }),
      )
    },
    pruneRecalls: (keep: ReadonlySet<string>) =>
      readRecalls.pipe(
        Effect.flatMap((current) => {
          const next = Object.fromEntries(Object.entries(current.nodes).filter(([id]) => keep.has(id)))

          return writeRecalls({ total: current.total, nodes: next })
        }),
      ),
  }
}

export function recall(graph: AIMemory.Graph, query: string) {
  const terms = words(query.slice(0, 16_384))
  const candidates = graph.nodes.map((node) => {
    const title = words(node.title)
    const detail = words(node.detail)
    const score = [...terms].reduce((sum, term) => sum + (title.has(term) ? 4 : detail.has(term) ? 1 : 0), 0)

    return { node, score }
  })
  const direct = new Set(candidates.filter((item) => item.score > 0).map((item) => item.node.id))
  const related = new Set(
    graph.links.flatMap((link) => [
      ...(direct.has(link.source) ? [link.target] : []),
      ...(direct.has(link.target) ? [link.source] : []),
    ]),
  )

  return candidates
    .filter((item) => item.node.pinned || item.score > 0 || related.has(item.node.id))
    .sort(
      (a, b) =>
        Number(b.node.pinned) - Number(a.node.pinned) || b.score - a.score || a.node.id.localeCompare(b.node.id),
    )
    .slice(0, 6)
    .map((item) => item.node)
}

export function sameLink(a: AIMemory.Link, b: AIMemory.Link) {
  return (a.source === b.source && a.target === b.target) || (a.source === b.target && a.target === b.source)
}

export function organize(graph: AIMemory.Graph): AIMemory.Graph {
  const links = [...graph.links]
  const topics = graph.nodes.filter((node) => node.kind === "topic")

  for (const topic of topics) {
    const tags = [...words(topic.title)]

    if (tags.length === 0) continue

    for (const node of graph.nodes) {
      if (links.length >= 256) return { nodes: graph.nodes, links }
      if (node.kind === "topic") continue

      const content = words(`${node.title} ${node.detail}`)
      const edge = { source: topic.id, target: node.id }

      if (tags.every((tag) => content.has(tag)) && !links.some((link) => sameLink(link, edge))) links.push(edge)
    }
  }

  return { nodes: graph.nodes, links }
}
