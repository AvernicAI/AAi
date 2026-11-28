export function speechChunks(reply: string) {
  const text = reply
    .replace(/```[\s\S]*?```|~~~[\s\S]*?~~~/g, " ")
    .replace(/!\[([^\]]*)\]\([^\n)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^\n)]*\)/g, "$1")
    .replace(/^[\s>#*-]+/gm, "")
    .replace(/[`*_~]/g, "")
    .replace(/\s+/g, " ")
    .trim()

  return text.match(/.{1,400}(?:[.!?](?=\s)|(?=\s|$))|.{1,400}/gu) ?? []
}

export async function speak(
  chunks: string[],
  synthesize: (text: string) => Promise<string>,
  update: (level: number) => void,
  signal: AbortSignal,
) {
  const context = new AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 256
  analyser.connect(context.destination)
  const samples = new Float32Array(analyser.fftSize)
  const frame = { id: 0, level: 0 }

  const meter = () => {
    analyser.getFloatTimeDomainData(samples)
    const rms = Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length)
    frame.level = frame.level * 0.65 + Math.min(1, rms * 4) * 0.35
    update(frame.level)
    frame.id = requestAnimationFrame(meter)
  }

  const close = () => {
    cancelAnimationFrame(frame.id)
    update(0)

    if (context.state !== "closed") void context.close().catch(() => undefined)
  }

  signal.addEventListener("abort", close, { once: true })

  try {
    for (const chunk of chunks) {
      signal.throwIfAborted()
      const bytes = Uint8Array.from(atob(await synthesize(chunk.trim())), (value) => value.charCodeAt(0))
      signal.throwIfAborted()
      const buffer = await context.decodeAudioData(bytes.buffer)
      signal.throwIfAborted()
      await context.resume()
      signal.throwIfAborted()

      const source = context.createBufferSource()
      source.buffer = buffer
      source.connect(analyser)
      await new Promise<void>((resolve) => {
        const finish = () => {
          signal.removeEventListener("abort", finish)
          source.disconnect()
          resolve()
        }

        signal.addEventListener("abort", finish, { once: true })
        source.onended = finish
        source.start()

        if (!frame.id) meter()
      })
    }
  } finally {
    signal.removeEventListener("abort", close)
    close()
  }
}
