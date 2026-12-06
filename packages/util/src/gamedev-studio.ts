import { lstat, mkdir, readFile, realpath, writeFile } from "node:fs/promises"
import path from "node:path"
import bundle from "./gamedev-studio/bundle.json" with { type: "json" }
import { gameDevMcpConfig } from "./gamedev-presets.js"

function hasCode(error: unknown, code: string) {
  return error instanceof Error && "code" in error && error.code === code
}

export async function installGameDevStudio(directory: string) {
  const root = await realpath(directory)
  const config = path.join(root, ".opencode")
  const entries = {
    ...bundle.files,
    "gamedev-studio/engine-mcp.json": gameDevMcpConfig() + "\n",
  }
  const folders = new Set<string>()
  const report = { directory: root, added: 0, current: 0, conflicts: [] as string[] }

  for (const [name, contents] of Object.entries(entries)) {
    const segments = name.split("/")
    const file = segments.pop()!
    let parent = root

    for (const segment of [path.basename(config), ...segments]) {
      parent = path.join(parent, segment)
      if (folders.has(parent)) continue

      await mkdir(parent).catch((error) => {
        if (!hasCode(error, "EEXIST")) throw error
      })
      if (!(await lstat(parent)).isDirectory()) throw new Error(`GameDev Studio needs a regular directory at ${parent}`)
      folders.add(parent)
    }

    const target = path.join(parent, file)
    const added = await writeFile(target, contents, { flag: "wx" }).then(
      () => true,
      (error) => {
        if (!hasCode(error, "EEXIST")) throw error
        return false
      },
    )

    if (added) {
      report.added++
      continue
    }

    if ((await lstat(target)).isFile() && (await readFile(target, "utf8")) === contents) {
      report.current++
      continue
    }

    report.conflicts.push(path.posix.join(".opencode", name))
  }

  return report
}
