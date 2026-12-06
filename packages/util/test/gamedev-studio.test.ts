import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { installGameDevStudio } from "../src/gamedev-studio.js"

test("adds a project kit once and keeps customized agents and project configuration", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "aai-studio-"))

  try {
    const config = path.join(root, "opencode.jsonc")
    const instructions = path.join(root, "AGENTS.md")
    const agents = path.join(root, ".opencode", "agents")
    const custom = path.join(agents, "game-lead.md")
    await mkdir(agents, { recursive: true })
    await writeFile(config, '{ "default_agent": "build" }')
    await writeFile(instructions, "# Existing instructions")
    await writeFile(custom, "# Existing lead")

    const first = await installGameDevStudio(root)
    const second = await installGameDevStudio(root)
    expect(first.conflicts).toEqual([".opencode/agents/game-lead.md"])
    expect(second).toMatchObject({ added: 0, current: first.added, conflicts: first.conflicts })
    expect(await readFile(config, "utf8")).toBe('{ "default_agent": "build" }')
    expect(await readFile(instructions, "utf8")).toBe("# Existing instructions")
    expect(await readFile(custom, "utf8")).toBe("# Existing lead")
    expect(await readdir(agents)).toHaveLength(58)
    expect(await readdir(path.join(root, ".opencode", "skills"))).toHaveLength(38)
    expect(await readFile(path.join(agents, "gamedev-explore.md"), "utf8")).toContain("mode: subagent")
    const presets = await readFile(path.join(root, ".opencode", "gamedev-studio", "engine-mcp.json"), "utf8")
    expect(presets.match(/"disabled": true/g)).toHaveLength(6)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
