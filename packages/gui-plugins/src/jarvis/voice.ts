import { spawn, type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import path from "node:path"
import { createInterface } from "node:readline"
import { Option, Schema } from "effect"

const Handshake = Schema.fromJsonString(
  Schema.Struct({ port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })) }),
)

const decode = Schema.decodeUnknownOption(Handshake)

type VoiceProcess = {
  child?: ChildProcess
  ready?: Promise<string>
  closed: boolean
}

export function createVoice(directory: string) {
  const current: VoiceProcess = { closed: false }
  const authorization = `Bearer ${randomBytes(32).toString("hex")}`

  const start = () => {
    if (current.ready) return current.ready

    const child = spawn(
      path.join(directory, "jarvis-voice.exe"),
      [
        "--token-stdin",
        "--provider",
        "cpu",
        "--model",
        path.join(directory, "kokoro-v1.0.int8.onnx"),
        "--voices",
        path.join(directory, "voices-v1.0.bin"),
        "--voices-dir",
        directory,
        "--voice",
        "jarvis-prime",
      ],
      { windowsHide: true, stdio: ["pipe", "pipe", "ignore"] },
    )

    current.child = child
    current.ready = new Promise<string>((resolve, reject) => {
      const lines = createInterface({ input: child.stdout })

      // The Windows voice executable extracts its bundled runtime before announcing its port.
      const timer = setTimeout(() => {
        stop(child)
        fail()
      }, 120_000)

      const cleanup = () => {
        clearTimeout(timer)
        lines.close()
      }

      const fail = () => {
        cleanup()

        if (current.child === child) {
          current.child = undefined
          current.ready = undefined
        }

        reject(new Error("Jarvis voice process stopped"))
      }

      child.once("error", fail)
      child.once("exit", fail)
      child.stdin.on("error", () => {})
      lines.once("line", (line) => {
        const handshake = decode(line)

        if (Option.isNone(handshake)) {
          stop(child)
          fail()

          return
        }

        cleanup()
        child.stdout.resume()
        resolve(`http://127.0.0.1:${handshake.value.port}`)
      })
      child.stdin.end(`${authorization.slice(7)}\n`)
    })

    return current.ready
  }

  return {
    async synthesize(text: string, signal: AbortSignal) {
      signal.throwIfAborted()

      if (current.closed) throw new Error("Jarvis voice is closed")
      const url = await start()
      signal.throwIfAborted()

      const response = await fetch(`${url}/synthesize`, {
        method: "POST",
        headers: { authorization, "content-type": "application/json" },
        body: JSON.stringify({ text, voice_id: "jarvis-prime", style: "jarvis" }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
        redirect: "error",
      })

      if (
        !response.ok ||
        response.headers.get("x-voice-id") !== "jarvis-prime" ||
        response.headers.get("x-voice-style") !== "jarvis" ||
        response.headers.get("content-type") !== "audio/wav"
      ) {
        throw new Error("Jarvis Prime synthesis failed")
      }

      return Buffer.from(await response.arrayBuffer()).toString("base64")
    },
    async close() {
      current.closed = true
      const child = current.child

      if (!child) return
      const ready = current.ready
      const timer = setTimeout(() => stop(child), 2500)
      timer.unref()
      child.once("exit", () => clearTimeout(timer))
      await ready
        ?.then((url) =>
          fetch(`${url}/shutdown`, {
            method: "POST",
            headers: { authorization },
            signal: AbortSignal.timeout(1500),
            redirect: "error",
          }),
        )
        .catch(() => stop(child))
    },
  }
}

function stop(child: ChildProcess) {
  // PyInstaller uses a Windows bootloader with a worker process of its own.
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  const taskkill = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe")
  spawn(taskkill, ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" }).on("error", () =>
    child.kill(),
  )
}
