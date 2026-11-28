import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { copyFile, mkdir, stat } from "node:fs/promises"
import path from "node:path"
import { NativeArch } from "../../../script/native-arch"

const assets = {
  "jarvis-voice.exe": "e7581f057c73b3b005f43b7ee8fbbc6454dfbe45b9279cafa8b26ac2f56bda8c",
  "kokoro-v1.0.int8.onnx": "6e742170d309016e5891a994e1ce1559c702a2ccd0075e67ef7157974f6406cb",
  "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
  "jarvis-prime.npy": "02cb0c7f09527a3e6f6fc8d1fdbce4dd8b51c0cb309e536d2247a7cd36bed0bd",
}

export async function bundleJarvisVoice(resources: string) {
  const source = process.env.AAI_JARVIS_VOICE_ASSETS
  const destination = path.join(resources, "jarvis-voice")

  if (source && path.resolve(source) !== destination) {
    await verifyJarvisVoice(source)
    await mkdir(destination, { recursive: true })
    await Promise.all(
      [...Object.keys(assets), "LICENSE", "NOTICE"].map((file) =>
        copyFile(path.join(source, file), path.join(destination, file)),
      ),
    )
  }

  await verifyJarvisVoice(destination)
}

export async function verifyJarvisVoice(directory: string) {
  await Promise.all(
    Object.entries(assets).map(async ([name, expected]) => {
      const file = path.join(directory, name)

      if (!(await stat(file).catch(() => undefined))?.isFile()) {
        throw new Error(
          `Missing Jarvis voice asset ${file}; set AAI_JARVIS_VOICE_ASSETS to the prepared Windows x64 assets directory`,
        )
      }

      const hash = createHash("sha256")

      for await (const chunk of createReadStream(file)) hash.update(chunk)

      if (hash.digest("hex") !== expected) throw new Error(`Jarvis voice asset failed checksum verification: ${file}`)
    }),
  )
  await NativeArch.verify(path.join(directory, "jarvis-voice.exe"), "x64")

  for (const name of ["LICENSE", "NOTICE"]) {
    const file = await stat(path.join(directory, name)).catch(() => undefined)

    if (!file?.isFile() || file.size === 0) throw new Error(`Missing Jarvis voice ${name}`)
  }
}
