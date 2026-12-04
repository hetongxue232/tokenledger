import type { Db } from "../db/schema"

/**
 * provider → 它实际服务过的模型名列表。
 *
 * 为什么需要这个：中位价兜底要「同 provider 取中位」，但价格表本身不带
 * provider 信息。只有数据库知道谁服务过哪些模型，所以从 requests 里捞一份索引。
 *
 * 这是观察事实，不是猜测：某个 provider 下出现过的模型，说明它确实提供这些模型。
 */
export type ProviderPeers = Map<string, string[]>

export function buildProviderPeers(db: Db): ProviderPeers {
  const rows = db
    .prepare("SELECT DISTINCT provider, model FROM requests WHERE provider IS NOT NULL")
    .all() as Array<{ provider: string; model: string }>

  const peers: ProviderPeers = new Map()
  for (const r of rows) {
    const list = peers.get(r.provider)
    if (list) {
      if (!list.includes(r.model)) list.push(r.model)
    } else {
      peers.set(r.provider, [r.model])
    }
  }
  return peers
}
