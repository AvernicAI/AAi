export * as AIMemoryBank from "./ai-memory.js"

import { createHash } from "node:crypto"
import { AIMemory } from "@opencode/schema/ai-memory"
import type { Location } from "@opencode/schema/location"
import { NonNegativeInt } from "@opencode/schema/schema"
import { Effect, Option, Schema } from "effect"
import type { KV } from "./kv.js"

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

export function open(kv: KV.Interface, location: Location.Ref) {
  const scope = createHash("sha256")
    .update(JSON.stringify([location.workspaceID ?? "", location.directory]))
    .digest("hex")
  const key = `aai:memory:v1:${scope}`
  const recallKey = `aai:memory:recalls:v1:${scope}`

  const readRecalls = kv
    .get(recallKey)
    .pipe(Effect.map((value): typeof RecallStats.Type => Option.getOrElse(decodeRecalls(value), emptyRecalls)))

  return {
    read: kv
      .get(key)
      .pipe(Effect.map((value): AIMemory.Graph => Option.getOrElse(decode(value), () => ({ nodes: [], links: [] })))),
    write: (graph: AIMemory.Graph) => kv.set(key, graph),
    recalls: readRecalls,
    recordRecalls: (ids: ReadonlyArray<string>) => {
      if (ids.length === 0) return Effect.void

      return readRecalls.pipe(
        Effect.flatMap((current) => {
          const counts = new Map(Object.entries(current.nodes))

          for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1)

          return kv.set(recallKey, { total: current.total + 1, nodes: Object.fromEntries(counts) })
        }),
      )
    },
    pruneRecalls: (keep: ReadonlySet<string>) =>
      readRecalls.pipe(
        Effect.flatMap((current) => {
          const next = Object.fromEntries(Object.entries(current.nodes).filter(([id]) => keep.has(id)))

          return kv.set(recallKey, { total: current.total, nodes: next })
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
