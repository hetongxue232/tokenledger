import { useState } from "react"
import { api } from "@/api/client"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatInt } from "@/lib/format"
import type { StatsUnpricedResponse, StatsUnpricedRow } from "@/types"

/**
 * 未定价模型面板。
 *
 * 这些模型在价格表里查不到，金额是空的，也没算进任何汇总——
 * 所以必须单独列出来，否则钱漏了都不知道。
 *
 * 每行可以录价：填四个字段 → 提交 → 后端立刻重算该模型的未定价记录 →
 * 面板刷新，那一行消失。
 */
export function UnpricedPanel({
  data,
  currency,
  onRepriced,
}: {
  data: StatsUnpricedResponse | null
  currency?: string
  /** 录完价让父组件重新拉数据 */
  onRepriced: () => void
}) {
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<StatsUnpricedRow | null>(null)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  if (!data) return null
  const has = data.rows.length > 0
  const unit = currency === "USD" ? "$" : "¥"

  const submit = async (form: {
    input: string
    output: string
    cacheRead: string
    cacheWrite: string
  }) => {
    if (!editing) return
    setSaving(true)
    setMsg(null)
    try {
      const res = await api.saveManualPrice({
        model: editing.model,
        input: Number(form.input || 0),
        output: Number(form.output || 0),
        cacheRead: Number(form.cacheRead || 0),
        cacheWrite: Number(form.cacheWrite || 0),
      })
      setMsg(
        `已保存。补给 ${res.reprice.filled} 条记录` +
          (res.reprice.remaining > 0 ? `，还有 ${res.reprice.remaining} 条未补上` : "")
      )
      setEditing(null)
      onRepriced()
    } catch (e) {
      setMsg("保存失败：" + String((e as Error).message ?? e))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className={
        "rounded-md border " + (has ? "border-warn/40 bg-warn/[0.04]" : "border-border bg-card")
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

      {msg && (
        <div className="border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">{msg}</div>
      )}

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
                <TableHead className="text-right">操作</TableHead>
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
                  <TableCell className="text-right">
                    <button
                      onClick={() => {
                        setEditing(r)
                        setMsg(null)
                      }}
                      className="rounded border border-border px-2 py-0.5 text-[11px] text-muted-foreground hover:border-primary/50 hover:text-foreground"
                    >
                      录入价格
                    </button>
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

      {editing && (
        <PriceForm
          row={editing}
          unit={unit}
          saving={saving}
          onCancel={() => setEditing(null)}
          onSubmit={submit}
        />
      )}
    </div>
  )
}

/** 内联录价表单。单位：每百万 token 多少钱，和 prices.json 一致。 */
function PriceForm({
  row,
  unit,
  saving,
  onCancel,
  onSubmit,
}: {
  row: StatsUnpricedRow
  unit: string
  saving: boolean
  onCancel: () => void
  onSubmit: (f: { input: string; output: string; cacheRead: string; cacheWrite: string }) => void
}) {
  const [input, setInput] = useState("")
  const [output, setOutput] = useState("")
  const [cacheRead, setCacheRead] = useState("")
  const [cacheWrite, setCacheWrite] = useState("")

  const field = (label: string, value: string, set: (v: string) => void, hint?: string) => (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] text-muted-foreground">
        {label} {hint && <span className="opacity-60">{hint}</span>}
      </span>
      <div className="flex items-center gap-1 rounded border border-border bg-background px-2 py-1">
        <span className="text-[10px] text-muted-foreground">{unit}</span>
        <input
          type="number"
          min="0"
          step="0.01"
          value={value}
          onChange={(e) => set(e.target.value)}
          placeholder="0"
          className="w-full bg-transparent text-xs tabular-nums outline-none"
        />
      </div>
    </label>
  )

  return (
    <div className="border-t border-warn/30 bg-background/60 px-4 py-3">
      <div className="mb-2 text-[11px]">
        给 <span className="font-medium">{row.model}</span> 录价
        <span className="ml-2 text-muted-foreground">单位：每百万 token 多少钱</span>
      </div>
      <div className="grid grid-cols-4 gap-2.5">
        {field("输入", input, setInput)}
        {field("输出", output, setOutput)}
        {field("缓存读", cacheRead, setCacheRead, "留空按 0")}
        {field("缓存写", cacheWrite, setCacheWrite, "留空按 0")}
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <button
          disabled={saving || (input === "" && output === "")}
          onClick={() => onSubmit({ input, output, cacheRead, cacheWrite })}
          className="rounded border border-primary/40 bg-primary/10 px-2.5 py-1 text-[11px] text-foreground disabled:opacity-40"
        >
          {saving ? "保存中…" : "保存并重算"}
        </button>
        <button
          onClick={onCancel}
          className="rounded border border-border px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground"
        >
          取消
        </button>
        <span className="text-[10px] text-muted-foreground">
          保存后立刻重算该模型的未定价记录，已定值的历史不动
        </span>
      </div>
    </div>
  )
}
