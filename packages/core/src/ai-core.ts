export * as AICore from "./ai-core.js"

import { createHash, randomUUID } from "node:crypto"
import { readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { Flock } from "@opencode/util/flock"
import { Effect, Option, Schema } from "effect"

const tools = ["read", "glob", "grep"] as const
const Tool = Schema.Literals(tools)
const Count = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 256 }))
const Entry = Schema.Struct({ tool: Tool, completed: Count, failed: Count })
const Snapshot = Schema.fromJsonString(Schema.Array(Entry).check(Schema.isMaxLength(tools.length)))
const decode = Schema.decodeUnknownOption(Snapshot)
const encode = Schema.encodeSync(Snapshot)
const decodeTool = Schema.decodeUnknownOption(Tool)

export function tracks(tool: string): tool is typeof Tool.Type {
  return Option.isSome(decodeTool(tool))
}

export function open(state: string, directory: string) {
  // Never put the workspace path or any part of a prompt on disk.
  const key = createHash("sha256").update(path.resolve(directory)).digest("hex")
  const root = path.join(state, "aai-ai-core-v1")
  const file = path.join(root, `${key}.json`)
  const read = async () => Option.getOrElse(decode(await readFile(file, "utf8")), () => [])

  return {
    stats: Effect.tryPromise(read).pipe(Effect.orElseSucceed(() => [])),
    record(toolName: string, completed: boolean) {
      if (!tracks(toolName)) return Effect.void

      return Effect.tryPromise((signal) =>
        Flock.withLock(
          key,
          async () => {
            const entries = await read().catch((error: NodeJS.ErrnoException) => {
              if (error.code === "ENOENT") return []
              throw error
            })
            const entry = entries.find((item) => item.tool === toolName)
            const successes = entry?.completed ?? 0
            const failures = entry?.failed ?? 0
            const divisor = successes + failures >= 256 ? 2 : 1
            const next = {
              tool: toolName,
              completed: Math.floor(successes / divisor) + Number(completed),
              failed: Math.floor(failures / divisor) + Number(!completed),
            }
            const temp = path.join(root, `${key}.${randomUUID()}.tmp`)

            await writeFile(temp, encode([...entries.filter((item) => item.tool !== toolName), next]), {
              mode: 0o600,
            })
            await rename(temp, file).catch(async (error: unknown) => {
              await rm(temp, { force: true })
              throw error
            })
          },
          { dir: path.join(root, "locks"), timeoutMs: 250, signal },
        ),
      ).pipe(Effect.ignore)
    },
  }
}

export function weight(entries: ReadonlyArray<typeof Entry.Type>, capability: string) {
  const entry = entries.find((item) => item.tool === capability.split(".").at(-1))
  if (!entry || entry.completed + entry.failed < 3) return 0

  return (entry.completed - entry.failed) / (entry.completed + entry.failed + 6)
}
