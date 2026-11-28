#!/usr/bin/env bun
import { $ } from "bun"
import { exists } from "node:fs/promises"
import path from "node:path"
import { copyBuiltCliToResources, getCurrentCli, resolveChannel } from "./utils"
import { verifyBundles } from "./verify-bundles"
import { bundleUltima3d } from "./bundle-ultima3d"
import { bundleJarvisVoice } from "./bundle-jarvis-voice"

// Prepares resources/ (icons, metainfo, the bundled CLI) for OPENCODE_CHANNEL and builds the app into out/.
// A published upstream CLI does not include the fork's built-ins, including Jarvis.
const dir = path.resolve(import.meta.dir, "..")

const cli = path.resolve(process.env.OPENCODE_CLI_DIST ?? path.join(dir, "../cli/dist"))

const channel = resolveChannel()

const target = getCurrentCli()

if (!(await exists(path.join(cli, target.package.replace("@opencode/", "")))))
  throw new Error(`Desktop builds must bundle the AlphaAI CLI for ${target.target} from ${cli}; build it first`)

process.chdir(dir)

if (target.os === "win32" && target.cpu === "x64") await bundleJarvisVoice(path.join(dir, "resources"))

await $`bun ./script/copy-icons.ts ${channel}`

await $`bun ./script/copy-metainfo.ts ${channel}`

await copyBuiltCliToResources(cli)

await bundleUltima3d(path.join(dir, "resources"))

await $`bunx electron-vite build`

await verifyBundles(path.join(dir, "out"))
