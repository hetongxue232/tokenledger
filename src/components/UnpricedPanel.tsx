import { useState } from "react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatInt } from "@/lib/format"
import type { StatsUnpricedResponse } from "@/types"

/**
 * 未定价模型面板。
 *
 * 这些模型在价格表里查不到，金额是空的，也没算进任何汇总——
 * 所以必须单独列出来，否则钱漏了都不知道。
 *
 * 默认收起（多数时候没有），有数据时标题会变黄提醒。
 */
export function UnpricedPanel({ data }: { data: StatsUnpricedResponse | null }) {
  const [open, setOpen] = useState(false)

  if (!data) return null
  const has = data.rows.length > 0

  return (
    <div
      className={
        "rounded-md border " +
        (has ? "border-warn/40 bg-warn/[0.04]" : "border-border bg-card")
      }
    >
      <button
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 px-4 py-2.5 text-left"
        aria-expanded={open}
      >
        <span className="w-3 text-[10px] text-muted-foreground">{open ? "▼" : "▶"}</span>
        <span className={"text-xs font-medium " + (has ? "text-warn" : "")}>未定价模型</span>
        <span className="text-[10px] text-muted-foreground">
          {has
            ? `${data.totals.models} 个模型 · ${formatInt(data.totals.requests)} 次请求 · 金额未计入`
            : "没有未定价的记录"}
        </span>
        <span className="ml-auto text-[10px] text-muted-foreground">
          {has ? formatInt(data.totals.tokens) + " tokens" : ""}
        </span>
      </button>

      {open && has && (
        <div className="border-t border-border/60">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead>模型</TableHead>
                <TableHead>服务商</TableHead>
                <TableHead className="text-right">样本数</TableHead>
                <TableHead className="text-right">输入+输出</TableHead>
                <TableHead className="text-right">缓存读</TableHead>
                <TableHead className="text-right">活跃区间</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.rows.map((r) => (
                <TableRow key={r.model}>
                  <TableCell className="whitespace-nowrap font-medium">{r.model}</TableCell>
                  <TableCell className="whitespace-nowrap text-[11px] text-muted-foreground">
                    {r.providers ?? "—"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatInt(r.requests)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatInt(r.input_tokens + r.output_tokens)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatInt(r.cache_read)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right text-[11px] tabular-nums text-muted-foreground">
                    {r.first_day.slice(5)} → {r.last_day.slice(5)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <div className="px-4 py-2 text-[10px] text-muted-foreground">{data.hint}</div>
        </div>
      )}

      {open && !has && (
        <div className="border-t border-border/60 px-4 py-4 text-center text-[11px] text-muted-foreground">
          这个区间内所有模型都能在价格表里查到价格
        </div>
      )}
    </div>
  )
}
