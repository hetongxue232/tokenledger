import { createZstdDecompress } from "node:zlib"
import { readFile } from "node:fs/promises"

/**
 * 读取一个可能是 zstd 压缩的日志文件。
 *
 * DeepSeek Harness 每写一批就往文件尾部追加一段压缩数据，所以文件可能
 * 在写入过程中被我们读到，最后一段是「断的」。这种情况不算错误：
 * 把已经解压出来的内容保留，最后一行不完整就丢掉，下次再读。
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