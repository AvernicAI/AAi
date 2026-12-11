import { expect, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { AICore } from "@opencode/util/ai-core"
import { CapabilityDiscovery } from "../src/capability-discovery.js"

test("persists only supported outcome counts, with concurrent writes isolated by workspace", async () => {
  const state = await mkdtemp(path.join(os.tmpdir(), "aai-core-test-"))
  try {
    const workspace = path.join(state, "private-workspace")
    const cache = AICore.open(state, workspace)
    await Effect.runPromise(
      Effect.all([cache.record("read", true), cache.record("read", false), cache.record("private-tool", true)], {
        concurrency: "unbounded",
      }),
    )
    expect(await Effect.runPromise(AICore.open(state, workspace).stats)).toEqual([
      { tool: "read", completed: 1, failed: 1 },
    ])
    expect(await Effect.runPromise(AICore.open(state, path.join(state, "other")).stats)).toEqual([])

    const directory = path.join(state, "aai-ai-core-v1")
    const files = (await readdir(directory)).filter((file) => file.endsWith(".json"))
    expect(files).toHaveLength(1)
    expect(files[0]).toMatch(/^[a-f0-9]{64}\.json$/)
    expect(await readFile(path.join(directory, files[0]!), "utf8")).toBe('[{"tool":"read","completed":1,"failed":1}]')
  } finally {
    await rm(state, { recursive: true, force: true })
  }
})

test("recall changes ties only and never adds an unavailable or irrelevant capability", () => {
  const inventory = [
    { name: "glob", description: "Search the workspace" },
    { name: "read", description: "Search the workspace" },
    { name: "search", description: "Search the workspace" },
    { name: "shell", description: "Run a command" },
  ]
  const stats = [
    { tool: "read", completed: 9, failed: 0 },
    { tool: "grep", completed: 20, failed: 0 },
  ] as const
  const rank = (weight: typeof stats | []) =>
    CapabilityDiscovery.rank("search the workspace", inventory, 6, (item) => AICore.weight(weight, item.name)).map(
      (item) => item.name,
    )

  expect(rank([])).toEqual(["search", "glob", "read"])
  expect(rank(stats)).toEqual(["search", "read", "glob"])
})
