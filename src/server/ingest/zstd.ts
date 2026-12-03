import { createZstdDecompress } from "node:zlib"
import { readFile } from "node:fs/promises"

/**
 * DSH 每批写入追加一个独立 zstd frame，尾部可能是撕裂帧。
 * 流式解压 + 容忍 UnexpectedEof：已完成的明文保住，最后一截半行丢掉。
 */
export async function readMaybeZstd(path: string): Promise<string> {
  const buf = await readFile(path)
  if (!path.endsWith(".zstd")) return buf.toString("utf8")

  const text = await new Promise<string>((resolve, reject) => {
    const d = createZstdDecompress()
    const chunks: Buffer[] = []
    let settled = false

    const finish = (err?: Error) => {
      if (settled) return
      settled = true
      const out = Buffer.concat(chunks).toString("utf8")
      if (err && chunks.length === 0 && !/unexpected end|Z_BUF_ERROR/i.test(err.message)) {
        reject(err)
        return
      }
      resolve(out)
    }

    d.on("data", (c: Buffer) => chunks.push(c))
    d.on("end", () => finish())
    d.on("error", (e: Error) => finish(e))
    d.end(buf)
  })

  const cut = text.lastIndexOf("\n")
  return cut >= 0 ? text.slice(0, cut) : ""
}
