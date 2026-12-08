import { Location } from "@opencode/core/location"
import { Agent } from "@opencode/core/agent"
import { CapabilityDiscovery } from "@opencode/core/capability-discovery"
import { LocationServiceMap } from "@opencode/core/location-service-map"
import { Mcp } from "@opencode/core/mcp/index"
import { Permission } from "@opencode/core/permission"
import { PtyTicket } from "@opencode/core/pty/ticket"
import { Skill } from "@opencode/core/skill"
import { Tool } from "@opencode/core/tool"
import { McpTool } from "@opencode/core/tool/mcp"
import { ForbiddenError, McpServerNotFoundError } from "@opencode/protocol/errors"
import { PTY_CONNECT_TOKEN_HEADER, PTY_CONNECT_TOKEN_HEADER_VALUE } from "@opencode/protocol/groups/pty"
import { Context, Effect, Queue, Schema } from "effect"
import { HttpServerResponse } from "effect/http"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Socket } from "effect/socket"
import { Api } from "../api"
import { ServerAuth } from "../auth"
import { CorsConfig, isAllowedRequestOrigin } from "../cors"
import { authorizedRequest } from "../middleware/authorization"
import { locationErrors, requestRef, response } from "../location"
import { holdLocation, type Outbound, runPtySocket } from "./pty-socket"
import { missingSession } from "./session-error"

const notFound = <A, R>(effect: Effect.Effect<A, Mcp.NotFoundError, R>) =>
  effect.pipe(Effect.mapError((error) => new McpServerNotFoundError({ server: error.server, message: error.message })))

const refused = (error: McpTool.AppRefusedError) => new ForbiddenError({ message: error.message })

const decodeRequest = Schema.decodeUnknownOption(
  Schema.Struct({
    jsonrpc: Schema.Literal("2.0"),
    id: Schema.optionalKey(Schema.Union([Schema.String, Schema.Number])),
    method: Schema.String,
    params: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  }),
)

const decodeDiscovery = Schema.decodeUnknownOption(
  Schema.Struct({
    name: Schema.Literal("discover_capabilities"),
    arguments: Schema.Struct({ query: Schema.String }),
  }),
)

const discoveryTool = {
  name: "discover_capabilities",
  description: "Search installed skills and enabled workspace tools by task. Returns a short list of candidates.",
  inputSchema: {
    type: "object",
    properties: { query: { type: "string" } },
    required: ["query"],
  },
  annotations: { readOnlyHint: true },
}

export const McpHostEnabled = Context.Reference("@opencode/McpHostEnabled", {
  defaultValue: () => false,
})

export const McpHandler = HttpApiBuilder.group(Api, "server.mcp", (handlers) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    const cors = yield* CorsConfig
    const tickets = yield* PtyTicket.Service
    const auth = yield* ServerAuth.Config
    const hostEnabled = yield* McpHostEnabled

    return handlers
      .handle(
        "mcp.toolCatalog",
        Effect.fn(function* (ctx) {
          const service = yield* Mcp.Service
          return yield* response(
            notFound(service.toolCatalog(ctx.params.server)).pipe(
              Effect.map((tools) => tools.map((tool) => ({ name: tool.name, description: tool.description }))),
            ),
          )
        }),
      )
      .handleRaw(
        "mcp.host",
        Effect.fn(function* (ctx) {
          if (
            !hostEnabled ||
            !ServerAuth.required(auth) ||
            !isAllowedRequestOrigin(ctx.request.headers.origin, ctx.request.headers.host, cors)
          )
            return HttpServerResponse.empty({ status: 403 })
          const decoded = decodeRequest(yield* ctx.request.json.pipe(Effect.orElseSucceed(() => undefined)))
          if (decoded._tag === "None")
            return HttpServerResponse.jsonUnsafe(
              {
                jsonrpc: "2.0",
                id: null,
                error: { code: -32600, message: "Invalid request" },
              },
              { status: 400 },
            )
          const request = decoded.value
          if (request.id === undefined) return HttpServerResponse.empty({ status: 202 })
          const reply = (result: unknown) => HttpServerResponse.jsonUnsafe({ jsonrpc: "2.0", id: request.id, result })
          const fail = (code: number, message: string) =>
            HttpServerResponse.jsonUnsafe({ jsonrpc: "2.0", id: request.id, error: { code, message } })
          switch (request.method) {
            case "initialize":
              return reply({
                protocolVersion: request.params?.protocolVersion === "2025-06-18" ? "2025-06-18" : "2025-11-25",
                capabilities: { tools: {} },
                serverInfo: { name: "aai-desktop", version: "1.0.0" },
              })
            case "ping":
              return reply({})
            case "tools/list":
              return reply({ tools: [discoveryTool] })
            case "tools/call": {
              const input = decodeDiscovery(request.params)
              if (input._tag === "None") return fail(-32602, "Invalid discovery tool or arguments")
              const registry = yield* Tool.Service
              const skills = yield* Skill.Service
              const agents = yield* Agent.Service
              const mcpTools = yield* McpTool.Service
              yield* mcpTools.flush
              const agent = yield* agents.select(undefined)
              if (!agent.info) return fail(-32603, "No default agent is available")
              const policy = Permission.Policy.fromRules(agent.info.permissions)
              const snapshot = yield* registry.snapshot(policy)
              const eligible = Skill.available(yield* skills.list(), policy)
              const matches = CapabilityDiscovery.rank(
                input.value.arguments.query,
                CapabilityDiscovery.inventory(snapshot, eligible),
              )
              return reply({
                content: [
                  {
                    type: "text",
                    text: JSON.stringify(
                      matches.map((item) => ({
                        ...item,
                        description: item.description?.slice(0, 240),
                      })),
                    ),
                  },
                ],
              })
            }
            default:
              return fail(-32601, "Method not found")
          }
        }),
      )
      .handleRaw("mcp.hostStream", () =>
        Effect.succeed(HttpServerResponse.empty({ status: 405, headers: { allow: "POST" } })),
      )
      .handleRaw("mcp.hostSession", () =>
        Effect.succeed(HttpServerResponse.empty({ status: 405, headers: { allow: "POST" } })),
      )
      .handle(
        "mcp.list",
        Effect.fnUntraced(function* () {
          const service = yield* Mcp.Service
          return yield* response(service.servers())
        }),
      )
      .handle(
        "mcp.add",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* Mcp.Service
          yield* service.add(ctx.params.server, ctx.payload.config)
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.remove",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* Mcp.Service
          yield* notFound(service.remove(ctx.params.server))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.connect",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* Mcp.Service
          yield* notFound(service.connect(ctx.params.server))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.disconnect",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* Mcp.Service
          yield* notFound(service.disconnect(ctx.params.server))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.resource.catalog",
        Effect.fnUntraced(function* () {
          const service = yield* Mcp.Service
          return yield* response(service.resourceCatalog())
        }),
      )
      .handle(
        "mcp.app.resource",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* McpTool.Service
          return yield* response(
            service
              .appResource({ sessionID: ctx.payload.sessionID, server: ctx.params.server, uri: ctx.payload.uri })
              .pipe(
                Effect.catchTags({
                  "McpTool.AppRefusedError": (error) => Effect.fail(refused(error)),
                  "Session.NotFoundError": (error) => Effect.fail(missingSession(error)),
                  "MCP.NotFoundError": (error) =>
                    Effect.fail(new McpServerNotFoundError({ server: error.server, message: error.message })),
                }),
              ),
          )
        }),
      )
      .handle(
        "mcp.app.call",
        Effect.fnUntraced(function* (ctx) {
          const service = yield* McpTool.Service
          return yield* response(
            service
              .appCall({
                sessionID: ctx.payload.sessionID,
                server: ctx.params.server,
                name: ctx.payload.name,
                args: ctx.payload.arguments ?? {},
              })
              .pipe(
                Effect.catchTags({
                  "McpTool.AppRefusedError": (error) => Effect.fail(refused(error)),
                  "Session.NotFoundError": (error) => Effect.fail(missingSession(error)),
                }),
              ),
          )
        }),
      )
      .handle(
        "mcp.clientToken",
        Effect.fnUntraced(function* (ctx) {
          // The custom header forces a CORS preflight, so cross-origin pages cannot mint tickets.
          if (
            ctx.headers[PTY_CONNECT_TOKEN_HEADER] !== PTY_CONNECT_TOKEN_HEADER_VALUE ||
            !isAllowedRequestOrigin(ctx.request.headers.origin, ctx.request.headers.host, cors)
          )
            return yield* new ForbiddenError({ message: "Invalid client MCP connect token request" })
          const location = yield* Location.Service
          return yield* response(
            tickets.issue({
              mcpClient: ctx.query.name,
              directory: location.directory,
              workspaceID: location.workspaceID,
            }),
          )
        }),
      )
      .handleRaw(
        "mcp.client",
        Effect.fn("McpHandler.client")(function* (ctx) {
          if (!isAllowedRequestOrigin(ctx.request.headers.origin, ctx.request.headers.host, cors))
            return HttpServerResponse.empty({ status: 403 })

          const name = ctx.query.name
          const ref = LocationServiceMap.canonical(requestRef(ctx.request))
          if (
            ctx.query.ticket &&
            !(yield* tickets.consume({
              ticket: ctx.query.ticket,
              mcpClient: name,
              directory: ref.directory,
              workspaceID: ref.workspaceID,
            }))
          )
            return HttpServerResponse.empty({ status: 403 })
          if (!ctx.query.ticket && ServerAuth.required(auth) && !(yield* authorizedRequest(ctx.request, auth)))
            return HttpServerResponse.empty({ status: 401 })

          return yield* Effect.gen(function* () {
            const mcp = yield* Mcp.Service
            const { McpSocketClient } = yield* Effect.promise(() => import("@opencode/core/mcp/socket-client"))
            const socket = yield* Effect.orDie(ctx.request.upgrade)
            const outbox = yield* Queue.unbounded<Outbound>()
            yield* holdLocation(outbox)
            const state = { attached: false, disconnected: false }
            const transport = McpSocketClient.make({
              send: (text) => Queue.offerUnsafe(outbox, text),
              // A failed attach closes the transport before reporting the error; ignore that close so the
              // socket closes with 1011 below instead of a normal 1000.
              close: (code, reason) => {
                if (state.attached) Queue.offerUnsafe(outbox, new Socket.CloseEvent(code, reason))
              },
            })
            const decoder = new TextDecoder()
            // The attachment lives in this scope, so it ends with the socket.
            yield* mcp.attach(name, transport).pipe(
              Effect.tap(() =>
                Effect.sync(() => {
                  state.attached = true
                }),
              ),
              Effect.catch((error) =>
                state.disconnected
                  ? Effect.logInfo("client MCP disconnected during initialize", { name, error: error.message })
                  : Effect.logError("client MCP attach failed", { name, error: error.message }).pipe(
                      Effect.andThen(
                        Effect.sync(() => Queue.offerUnsafe(outbox, new Socket.CloseEvent(1011, "attach failed"))),
                      ),
                    ),
              ),
              Effect.forkScoped,
            )
            yield* runPtySocket({
              socket,
              outbox,
              // Frames should be text, but binary frames are accepted and decoded as UTF-8.
              onMessage: (message) =>
                Effect.sync(() => transport.deliver(typeof message === "string" ? message : decoder.decode(message))),
              detach: () => {
                state.disconnected = true
                transport.ended()
              },
            })
            return HttpServerResponse.empty()
          }).pipe(Effect.scoped, Effect.provide(locations.get(ref)), locationErrors)
        }),
      )
  }),
)
