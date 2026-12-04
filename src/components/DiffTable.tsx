import { Fragment, useState } from "react"
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from "@tanstack/react-table"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { StatusBadge } from "@/components/ui/badge"
import { formatCents, formatInt, formatPct } from "@/lib/format"
import type { ReconRow, ReconStatus } from "@/types"

const STATUS_LABEL: Record<ReconStatus, string> = {
  ok: "一致",
  warn: "偏差",
  fail: "差异大",
  unbilled: "仅本地",
  unpriced: "未定价",
  pending_bill: "待对账",
}

const col = createColumnHelper<ReconRow>()

const CONFIDENCE_LABEL: Record<string, string> = {
  exact: "精确匹配",
  alias: "别名匹配",
  normalized: "去后缀匹配",
  median: "中位价估算",
  fallback: "兜底价",
  none: "无价格",
}

const confidenceTone = (c?: string) =>
  c === "exact"
    ? "text-ok"
    : c === "alias" || c === "normalized"
      ? "text-foreground"
      : c === "median" || c === "fallback"
        ? "text-warn"
        : "text-muted-foreground"

const moneyTone = (st: ReconStatus) =>
  st === "fail"
    ? "text-fail"
    : st === "warn"
      ? "text-warn"
      : st === "unpriced"
        ? "text-muted-foreground/60"
        : "text-foreground"

const columns = [
  col.accessor("date", {
    header: "日期",
    cell: (c) => <span className="tabular-nums text-muted-foreground">{c.getValue()}</span>,
  }),
  col.accessor("model", {
    header: "模型",
    cell: (c) => (
      <div className="flex flex-col">
        <span className="font-medium">{c.getValue()}</span>
        <span className="text-[11px] text-muted-foreground">{c.row.original.vendor}</span>
      </div>
    ),
  }),
  col.display({
    id: "tokens",
    header: "用量",
    cell: (c) => {
      const t = c.row.original.tokens
      const total = t.input + t.output + t.cacheRead + t.cacheWrite
      return (
        <div className="flex flex-col items-end">
          <span className="tabular-nums">{formatInt(total)}</span>
          <span className="text-[10px] tabular-nums text-muted-foreground">
            入 {formatInt(t.input)} · 出 {formatInt(t.output)}
          </span>
        </div>
      )
    },
  }),
  col.accessor("localCents", {
    header: "本地估算",
    cell: (c) => (
      <span className={"block text-right tabular-nums " + moneyTone(c.row.original.status)}>
        {formatCents(c.getValue())}
      </span>
    ),
  }),
  col.accessor("billedCents", {
    header: "厂商账单",
    cell: (c) => (
      <span className="block text-right tabular-nums text-muted-foreground">
        {formatCents(c.getValue())}
      </span>
    ),
  }),
  col.accessor("diffCents", {
    header: "差额",
    cell: (c) => (
      <span className={"block text-right tabular-nums " + moneyTone(c.row.original.status)}>
        {formatCents(c.getValue())}
      </span>
    ),
  }),
  col.accessor("diffPct", {
    header: "差额%",
    cell: (c) => (
      <span className={"block text-right tabular-nums " + moneyTone(c.row.original.status)}>
        {formatPct(c.getValue())}
      </span>
    ),
  }),
  col.display({
    id: "status",
    header: "状态",
    cell: (c) => (
      <StatusBadge status={c.row.original.status}>{STATUS_LABEL[c.row.original.status]}</StatusBadge>
    ),
  }),
  col.display({
    id: "expand",
    header: "",
    cell: (c) => (
      <button
        className="text-[11px] text-muted-foreground hover:text-foreground"
        onClick={c.row.getToggleExpandedHandler()}
      >
        {c.row.getIsExpanded() ? "收起" : "详情"}
      </button>
    ),
  }),
]

export function DiffTable({ rows }: { rows: ReconRow[] }) {
  const [sorting, setSorting] = useState<SortingState>([])
  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    getRowCanExpand: () => true,
  })

  return (
    <Table>
      <TableHeader>
        {table.getHeaderGroups().map((hg) => (
          <TableRow key={hg.id} className="hover:bg-transparent">
            {hg.headers.map((h) => (
              <TableHead
                key={h.id}
                onClick={h.column.getToggleSortingHandler()}
                className={h.column.getCanSort() ? "cursor-pointer select-none" : ""}
              >
                {flexRender(h.column.columnDef.header, h.getContext())}
                {{ asc: " ↑", desc: " ↓" }[h.column.getIsSorted() as string] ?? ""}
              </TableHead>
            ))}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.length === 0 && (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={columns.length} className="py-8 text-center text-muted-foreground">
              该区间没有数据
            </TableCell>
          </TableRow>
        )}
        {table.getRowModel().rows.map((row) => (
          <Fragment key={row.id}>
            <TableRow>
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id}>
                  {flexRender(cell.column.columnDef.cell, cell.getContext())}
                </TableCell>
              ))}
            </TableRow>
            {row.getIsExpanded() && (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={columns.length} className="bg-surface-subtle">
                  <div className="flex flex-col gap-1.5 py-1 text-xs">
                    <div className="text-muted-foreground">
                      请求数 <span className="tabular-nums text-foreground">{row.original.requestCount}</span>
                      <span className="mx-2">·</span>
                      对账口径 <span className="text-foreground">{row.original.basis}</span>
                      <span className="mx-2">·</span>
                      价格置信度{" "}
                      <span className={confidenceTone(row.original.confidence)}>
                        {CONFIDENCE_LABEL[row.original.confidence ?? "none"]}
                      </span>
                      {(row.original.unpricedCount ?? 0) > 0 && (
                        <>
                          <span className="mx-2">·</span>
                          <span className="text-warn">{row.original.unpricedCount} 条未定价</span>
                        </>
                      )}
                    </div>
                    <div className="flex gap-4 tabular-nums text-muted-foreground">
                      <span>输入 <span className="text-foreground">{formatInt(row.original.tokens.input)}</span></span>
                      <span>输出 <span className="text-foreground">{formatInt(row.original.tokens.output)}</span></span>
                      <span>缓存读 <span className="text-foreground">{formatInt(row.original.tokens.cacheRead)}</span></span>
                      <span>缓存写 <span className="text-foreground">{formatInt(row.original.tokens.cacheWrite)}</span></span>
                    </div>
                    <ul className="list-disc pl-4 text-muted-foreground">
                      {row.original.reasons.map((rs, i) => (
                        <li key={i}>{rs}</li>
                      ))}
                    </ul>
                  </div>
                </TableCell>
              </TableRow>
            )}
          </Fragment>
        ))}
      </TableBody>
    </Table>
  )
}