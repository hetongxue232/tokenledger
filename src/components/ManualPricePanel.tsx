import { useCallback, useEffect, useState } from "react"
import { api } from "@/api/client"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

interface ManualPrice {
  model: string
  input: number
  output: number
  cache_read: number
  cache_write: number
  note: string | null
  created_at: number
  updated_at: number
}

interface AuditRow {
  id: number
  at: number
  action: string
  model: string | null
  detail: string | null
  rows_affected: number
}

const ACTION_LABEL: Record<string, string> = {
  manual_set: "录入/改价",
  manual_delete: "删除手工价",
  reprice: "重算",
  backfill: "回填",
  period_reprice: "按峰谷重算",
}

/**
 * 手工价面板。
 *
 * 录过价的模型不再出现在「未定价」里，所以要单独一块显示，
 * 否则用户会以为价格丢了。
 *
 * 每行可以「恢复官方价」——把用手工价算过的记录改回官方价格表。
 * 官方也查不到时会退回未定价，如实反映。
 */
export function ManualPricePanel({ onChanged }: { onChanged: () => void }) {
  const [rows, setRows] = useState<ManualPrice[]>([])
  const [audit, setAudit] = useState<AuditRow[]>([])
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [m, a] = await Promise.all([api.listManualPrices(), api.listPriceAudit()])
      setRows(m.rows as ManualPrice[])
      setAudit(a.rows)
    } catch {
      /* 后端没起时静默 */
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const restore = async (model: string) => {
    setBusy(model)
    setMsg(null)
    try {
      const r = await api.restoreOfficialPrice(model)
      setMsg(
        r.rows === 0
          ? model + "：没有用手工价算过的记录，已删掉手工价"
          : model + "：" + r.rows + " 条记录改回 " + (r.newSource ?? "未定价")
      )
      await load()
      onChanged()
    } catch (e) {
      setMsg("恢复失败：" + String((e as Error).message ?? e))
    } finally {
      setBusy(null)
    }
  }

  if (rows.length === 0 && audit.length === 0) return null

  return (
    <div className="rounded-md border border-border bg-card">
      <button
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left"
        aria-expanded={open}
      >
        <span className="w-3 text-[10px] text-muted-foreground">{open ? "▼" : "▶"}</span>
        <span className="text-xs font-medium">手工价</span>
        <span className="text-[10px] text-muted-foreground">
          {rows.length} 个模型正在用手工价 · 官方有价时仍以官方为准
        </span>
      </button>

      {msg && (
        <div className="border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">{msg}</div>
      )}

      {open && (
        <div className="border-t border-border/60">
          {rows.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>模型</TableHead>
                  <TableHead className="text-right">输入</TableHead>
                  <TableHead className="text-right">输出</TableHead>
                  <TableHead className="text-right">缓存读</TableHead>
                  <TableHead className="text-right">缓存写</TableHead>
                  <TableHead className="text-right">更新时间</TableHead>
                  <TableHead className="text-right">操作</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.model}>
                    <TableCell className="whitespace-nowrap font-medium">{r.model}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.input}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.output}</TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {r.cache_read}
                    </TableCell>
                    <TableCell className="text-right tabular-nums text-muted-foreground">
                      {r.cache_write}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right text-[11px] text-muted-foreground">
                      {new Date(r.updated_at).toLocaleDateString("zh-CN")}
                    </TableCell>
                    <TableCell className="text-right">
                      <button
                        disabled={busy === r.model}
                        onClick={() => restore(r.model)}
                        className="rounded border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-40"
                      >
                        {busy === r.model ? "处理中…" : "恢复官方价"}
                      </button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          <PeriodRepriceButton onDone={load} />

          {audit.length > 0 && (
            <div className="border-t border-border/60 px-4 py-2.5">
              <div className="mb-1.5 text-[10px] text-muted-foreground">最近操作</div>
              <ul className="flex flex-col gap-1">
                {audit.slice(0, 8).map((a) => (
                  <li key={a.id} className="flex gap-2 text-[11px] text-muted-foreground">
                    <span className="tabular-nums">
                      {new Date(a.at).toLocaleString("zh-CN", { hour12: false }).slice(5)}
                    </span>
                    <span className="text-foreground">{ACTION_LABEL[a.action] ?? a.action}</span>
                    {a.model && <span>{a.model}</span>}
                    {a.rows_affected > 0 && <span className="tabular-nums">{a.rows_affected} 行</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
/** 峰谷重算：只在价格表有分时定价的模型时才值得点 */
function PeriodRepriceButton({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  const run = async () => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await api.repriceByPeriod()
      const before = (r.beforeCents / 100).toFixed(2)
      const after = (r.afterCents / 100).toFixed(2)
      const peakRows = r.results.reduce((s, x) => s + x.peakRows, 0)
      const offRows = r.results.reduce((s, x) => s + x.offpeakRows, 0)
      setMsg("已按峰谷重算：" + before + " → " + after + " 元，峰 " + peakRows + " 条 / 谷 " + offRows + " 条")
      onDone()
    } catch (e) {
      setMsg("重算失败：" + String((e as Error).message ?? e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex items-center gap-2 border-t border-border/60 px-4 py-2">
      <button
        disabled={busy}
        onClick={run}
        className="rounded border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground disabled:opacity-40"
      >
        {busy ? "重算中…" : "按峰谷重算历史"}
      </button>
      <span className="text-[10px] text-muted-foreground">
        {msg ?? "DeepSeek 分时价：工作日 9-12、14-18 高峰，其余半价。点了才改历史金额。"}
      </span>
    </div>
  )
}