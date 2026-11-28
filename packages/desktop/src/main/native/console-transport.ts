import type log from "electron-log/main.js"

export function configureConsoleTransport(transport: typeof log.transports.console, packaged: boolean) {
  if (packaged) {
    transport.level = false

    return
  }

  const stopOnBrokenPipe = (error: NodeJS.ErrnoException) => {
    if (error.code !== "EPIPE") throw error

    transport.level = false
  }

  // Pipe writes can emit an error after console.log has already returned.
  process.stdout.on("error", stopOnBrokenPipe)
  process.stderr.on("error", stopOnBrokenPipe)

  const write = transport.writeFn.bind(transport)
  transport.writeFn = (options) => {
    try {
      write(options)
    } catch (error) {
      if (!(error instanceof Error)) throw error
      stopOnBrokenPipe(error)
    }
  }
}
