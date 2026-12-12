export * as AIMemoryFiles from "./ai-memory-files.js"

import { createHash, randomUUID } from "node:crypto"
import { existsSync } from "node:fs"
import { lstat, mkdir, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import type { AIMemory } from "@opencode/schema/ai-memory"
import type { Global } from "@opencode/util/global"

const folders = ["memory", "memories", ".memory", ".memories", "memory-bank", ".memory-bank", "memorybank"]
const agents = [".agents", ".claude", ".codex", ".opencode", ".aai"]
const excluded = new Set([".git", "node_modules", "history", "sessions", "logs"])
const hash = (value: string) => createHash("sha256").update(value).digest("hex")
const claudeProjects = (home: string) =>
  path.join((!process.env.OPENCODE_TEST_HOME && process.env.CLAUDE_CONFIG_DIR) || path.join(home, ".claude"), "projects")

export type Bucket = "banks" | "recalls" | "imports" | "sources"

export function root(global: Pick<Global.Interface, "state">) {
  const configured = process.env.AAI_MEMORY_BANK?.trim()
  if (configured) return path.resolve(configured)
  if (process.platform === "win32" && !process.env.OPENCODE_TEST_HOME && existsSync("Q:\\")) return "Q:\\memorybank"
  return path.join(global.state, "aai-memorybank")
}

export function read(root: string, bucket: Bucket, key: string): Promise<unknown> {
  return Bun.file(path.join(root, bucket, `${key}.json`)).json().catch(() => undefined)
}

export async function write(root: string, bucket: Bucket, key: string, value: unknown, onlyIfMissing = false) {
  const directory = path.join(root, bucket)
  const file = path.join(directory, `${key}.json`)
  const contents = `${JSON.stringify(value, null, 2)}\n`
  const previous = await readFile(file, "utf8").catch(() => undefined)
  if (previous === contents || (onlyIfMissing && previous !== undefined)) return

  await mkdir(directory, { recursive: true, mode: 0o700 })
  const staging = path.join(directory, `${randomUUID()}.tmp`)
  await writeFile(staging, contents, { mode: 0o600, flag: "wx" })
  await rename(staging, file).catch(async (error: unknown) => {
    await rm(staging, { force: true })
    throw error
  })
}

export async function project(root: string, home: string, directory: string) {
  const slug = path.resolve(directory).replace(/[^a-z0-9]/gi, "-")
  const locations = ["MEMORY.md", ...folders, ...agents.flatMap((agent) => folders.map((item) => path.join(agent, item)))]
  const discovered = await Promise.all([
    collect(root, directory, locations),
    collect(root, claudeProjects(home), [path.join(slug, "memory")]),
  ])
  return discovered.flat()
}

export async function machine(root: string, global: Pick<Global.Interface, "home" | "config">) {
  await mkdir(root, { recursive: true, mode: 0o700 })
  const claude = claudeProjects(global.home)
  const workspaces = await readdir(claude, { withFileTypes: true }).catch(() => [])
  await collect(root, claude, workspaces.filter((item) => item.isDirectory()).map((item) => path.join(item.name, "memory")))
  await collect(root, global.home, [path.join(".agents", "memory"), path.join(".agents", "memories")])
  await collect(root, (!process.env.OPENCODE_TEST_HOME && process.env.CODEX_HOME) || path.join(global.home, ".codex"), ["memories"])
  await collect(root, global.config, folders)
}

async function collect(root: string, parent: string, locations: readonly string[]) {
  const base = await realpath(parent).catch(() => undefined)
  if (!base) return []

  const found: AIMemory.Node[] = []
  const pending = locations.map((location) => path.join(base, location))
  for (let file = pending.pop(); file; file = pending.pop()) {
    const info = await lstat(file).catch(() => undefined)
    if (!info || info.isSymbolicLink()) continue

    const resolved = await realpath(file).catch(() => undefined)
    if (!resolved) continue

    const relative = path.relative(base, resolved)
    if (relative === ".." || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) continue
    if (info.isDirectory()) {
      const entries = await readdir(resolved).catch(() => [])
      pending.push(...entries.filter((name) => !excluded.has(name.toLowerCase())).sort().map((name) => path.join(resolved, name)))
      continue
    }

    if (!info.isFile() || !/\.(md|markdown|txt)$/i.test(resolved) || info.size > 1024 * 1024) continue

    const content = await readFile(resolved, "utf8").catch(() => undefined)
    if (!content?.trim() || content.includes("\0")) continue

    const key = hash(process.platform === "win32" ? resolved.toLowerCase() : resolved)
    await write(root, "sources", key, { source: resolved, content })
    const title = content.match(/^#\s+(.+)$/m)?.[1].trim() || path.basename(resolved, path.extname(resolved))
    found.push({ id: `file:${key}`, title: title.slice(0, 100), detail: content.trim().slice(0, 1_000), kind: "memory", pinned: false })
  }
  return found
}
