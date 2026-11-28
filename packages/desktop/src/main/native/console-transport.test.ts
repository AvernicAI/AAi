import { expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

test.each([
  { stream: "stdout", level: "info" },
  { stream: "stderr", level: "error" },
] as const)("file logging survives a closed $stream pipe", async ({ stream, level }) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "desktop-console-"))
  const file = path.join(directory, "main.log")

  const child = spawn(
    "node",
    [
      "--input-type=module",
      "--eval",
      `
        import log from "electron-log/node.js"
        import { configureConsoleTransport } from ${JSON.stringify(new URL("./console-transport.ts", import.meta.url).href)}
        log.transports.file.resolvePathFn = () => ${JSON.stringify(file)}
        configureConsoleTransport(log.transports.console, false)
        process.${stream}.once("close", () => {
          if (log.transports.console.level !== false) process.exitCode = 1
          log.${level}("file logging after the broken pipe")
          process.disconnect()
        })
        process.once("message", () => log.${level}("write to the closed reader"))
        process.send("ready")
      `,
    ],
    { cwd: import.meta.dirname, stdio: ["ignore", "pipe", "pipe", "ipc"], timeout: 5000, windowsHide: true },
  )

  const exited = once(child, "exit")

  try {
    expect(await Promise.race([once(child, "message"), exited])).toEqual(["ready"])
    const pipe = child[stream]
    const closed = once(pipe, "close")
    pipe.destroy()
    await closed
    child.send("log")
    expect(await exited).toEqual([0, null])
    expect(await Bun.file(file).text()).toContain("file logging after the broken pipe")
  } finally {
    child.kill()
    await rm(directory, { recursive: true, force: true })
  }
})
