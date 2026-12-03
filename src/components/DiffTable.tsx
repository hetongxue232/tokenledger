import { useState } from "react"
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
import { formatCents, formatPct } from "@/lib/format"
import type { ReconRow, ReconStatus } from "@/types"

const STATUS_LABEL: Record<ReconStatus, string> = {
  ok: "一致",
  warn: "偏差",
  fail: "差异大",
  unbilled: "仅本地",
}

const col = createColumnHelper<ReconRow>()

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
  col.accessor("localCents", {
    header: "本地估算",
    cell: (c) => <span className="tabular-nums text-right block">{formatCents(c.getValue())}</span>,
  }),
  col.accessor("billedCents", {
    header: "厂商账单",
    cell: (c) => <span className="tabular-nums text-right block">{formatCents(c.getValue())}</span>,
  }),
  col.accessor("diffCents", {
    header: "差额",
    cell: (c) => {
      const v = c.getValue()
      const st = c.row.original.status
      return (
        <span
          className={
            "tabular-nums text-right block " +
            (st === "fail" ? "text-fail" : st === "warn" ? "text-warn" : "text-muted-foreground")
          }
        >
          {formatCents(v)}
        </span>
      )
    },
  }),
  col.accessor("diffPct", {
    header: "差额%",
    cell: (c) => {
      const st = c.row.original.status
      return (
        <span
          className={
            "tabular-nums text-right block " +
            (st === "fail" ? "text-fail" : st === "warn" ? "text-warn" : "text-muted-foreground")
          }
        >
          {formatPct(c.getValue())}
        </span>
      )
    },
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
          <>
            <TableRow key={row.id}>
              {row.getVisibleCells().map((cell) => (
                <TableCell key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</TableCell>
              ))}
            </TableRow>
            {row.getIsExpanded() && (
              <TableRow key={row.id + "-d"} className="hover:bg-transparent">
                <TableCell colSpan={columns.length} className="bg-white/[0.02]">
                  <div className="flex flex-col gap-1.5 py-1 text-xs">
                    <div className="text-muted-foreground">
                      请求数 <span className="tabular-nums text-foreground">{row.original.requestCount}</span>
                      <span className="mx-2">·</span>
                      对账口径 <span className="text-foreground">{row.original.basis}</span>
                    </div>
                    {row.original.reasons.length > 0 ? (
                      <ul className="list-disc pl-4 text-muted-foreground">
                        {row.original.reasons.map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    ) : (
                      <div className="text-muted-foreground">无差异来源记录</div>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            )}
          </>
        ))}
      </TableBody>
    </Table>
  )
}
