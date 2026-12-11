export * as AIMemory from "./ai-memory.js"

import { Schema } from "effect"
import { Rpc } from "./rpc.js"
import { NonNegativeInt, optional } from "./schema.js"

export const Kind = Schema.Literals(["memory", "lesson", "mistake", "topic"])
export type Kind = typeof Kind.Type

export const Note = Schema.Struct({
  kind: Kind,
  title: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100)),
  detail: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1_000)),
  pinned: Schema.Boolean,
})

export interface Node extends Schema.Schema.Type<typeof Node> {}
export const Node = Schema.Struct({ id: Schema.String, ...Note.fields }).annotate({ identifier: "AIMemory.Node" })

export interface Link extends Schema.Schema.Type<typeof Link> {}
export const Link = Schema.Struct({ source: Schema.String, target: Schema.String }).annotate({
  identifier: "AIMemory.Link",
})

export interface Graph extends Schema.Schema.Type<typeof Graph> {}
export const Graph = Schema.Struct({
  nodes: Schema.Array(Node).check(Schema.isMaxLength(128)),
  links: Schema.Array(Link).check(Schema.isMaxLength(256)),
}).annotate({ identifier: "AIMemory.Graph" })

export interface ToolStat extends Schema.Schema.Type<typeof ToolStat> {}
export const ToolStat = Schema.Struct({
  tool: Schema.String,
  completed: NonNegativeInt,
  failed: NonNegativeInt,
  weight: Schema.Number,
}).annotate({ identifier: "AIMemory.ToolStat" })

export interface Status extends Schema.Schema.Type<typeof Status> {}
export const Status = Schema.Struct({
  enabled: Schema.Boolean,
  totalRecalls: NonNegativeInt,
  recalls: Schema.Record(Schema.String, NonNegativeInt),
  tools: Schema.Array(ToolStat),
}).annotate({ identifier: "AIMemory.Status" })

const graph = Schema.toStandardSchemaV1(Graph)
const status = Schema.toStandardSchemaV1(Status)
const empty = Schema.toStandardSchemaV1(Schema.Struct({}))
const errors = { invalid: Schema.toStandardSchemaV1(Schema.Struct({ message: Schema.String })) }

export const Definition = Rpc.define({
  id: "aai.ai-memory",
  methods: {
    get: { input: empty, output: graph },
    status: { input: empty, output: status },
    toggle: {
      input: Schema.toStandardSchemaV1(Schema.Struct({ enabled: Schema.Boolean })),
      output: status,
      errors,
    },
    save: {
      input: Schema.toStandardSchemaV1(Schema.Struct({ ...Note.fields, id: optional(Schema.String) })),
      output: graph,
      errors,
    },
    remove: { input: Schema.toStandardSchemaV1(Schema.Struct({ id: Schema.String })), output: graph },
    link: {
      input: Schema.toStandardSchemaV1(Schema.Struct({ ...Link.fields, remove: Schema.Boolean })),
      output: graph,
      errors,
    },
    organize: { input: empty, output: graph },
    recall: {
      input: Schema.toStandardSchemaV1(Schema.Struct({ query: Schema.String.check(Schema.isMaxLength(2_000)) })),
      output: Schema.toStandardSchemaV1(Schema.Array(Node)),
    },
  },
  events: {},
})
