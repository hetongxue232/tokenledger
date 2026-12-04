import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import type { SortDir } from "@/lib/stats"

/**
 * 可排序的表头。点一下切换 升序 → 降序。
 *
 * 箭头只在当前排序列显示，避免一排箭头看着乱。
 */
export function SortableTh<T extends string>({
  label,
  sortKey,
  activeKey,
  dir,
  onSort,
  align = "left",
  className,
}: {
  label: string
  sortKey: T
  activeKey: T | null
  dir: SortDir
  onSort: (key: T) => void
  align?: "left" | "right"
  className?: string
}) {
  const active = activeKey === sortKey
  return (
    <th
      className={cn(
        "h-9 whitespace-nowrap px-3 align-middle text-xs font-medium text-muted-foreground",
        align === "right" ? "text-right" : "text-left",
        "cursor-pointer select-none hover:text-foreground",
        className
      )}
      onClick={() => onSort(sortKey)}
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      {label}
      <span className="ml-1 text-[9px] text-primary">{active ? (dir === "asc" ? "▲" : "▼") : ""}</span>
    </th>
  )
}

/** 不可排序的表头，保持和 SortableTh 同样的高度和内边距 */
export function PlainTh({
  children,
  align = "left",
  className,
}: {
  children: ReactNode
  align?: "left" | "right"
  className?: string
}) {
  return (
    <th
      className={cn(
        "h-9 whitespace-nowrap px-3 align-middle text-xs font-medium text-muted-foreground",
        align === "right" ? "text-right" : "text-left",
        className
      )}
    >
      {children}
    </th>
  )
}

/** 表格里那根细进度条 */
export function MiniBar({ ratio, className }: { ratio: number; className?: string }) {
  const w = Math.max(0, Math.min(100, ratio))
  return (
    <div className={cn("h-1.5 w-full overflow-hidden rounded-full bg-bar-track", className)}>
      <div
        className="h-full rounded-full bg-gradient-to-r from-accent-from to-accent-to"
        style={{ width: `${w.toFixed(1)}%` }}
      />
    </div>
  )
}