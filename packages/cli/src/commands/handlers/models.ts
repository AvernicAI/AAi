import { OpenCode } from "@opencode/client"
import { Service } from "@opencode/client/effect/service"
import { displayModelName } from "@opencode/schema/model-display"
import { Effect } from "effect"
import { EOL } from "node:os"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { ServerConnection } from "../../services/server-connection"
import { waitForPlugins } from "../../services/plugin-startup"

export default Runtime.handler(
  Commands.commands.models,
  Effect.fn("cli.models")(function* (input) {
    const server = yield* ServerConnection.resolve()
    const client = OpenCode.make({
      baseUrl: server.endpoint.url,
      headers: Service.headers(server.endpoint),
    })
    yield* waitForPlugins(client, process.cwd())
    const response = yield* Effect.promise(() => client.model.list({ location: { directory: process.cwd() } }))
    const models = response.data
      .map((model) => ({ model, id: `${model.providerID}/${model.id}` }))
      .toSorted((a, b) => a.id.localeCompare(b.id))
      .map(({ model, id }) =>
        input.names ? `${displayModelName(model.providerID, model.id, model.name)}\t${id}` : id,
      )
    if (models.length > 0) process.stdout.write(models.join(EOL) + EOL)
  }),
)
