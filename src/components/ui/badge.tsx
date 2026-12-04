import * as React from "react"
import { cn } from "@/lib/utils"

const styles = {
  ok: "bg-ok/15 text-ok border-ok/30",
  warn: "bg-warn/15 text-warn border-warn/30",
  fail: "bg-fail/15 text-fail border-fail/30",
  unbilled: "bg-muted text-muted-foreground border-border",
  unpriced: "bg-muted/60 text-muted-foreground border-border/70",
  pending_bill: "bg-blue-500/15 text-blue-400 border-blue-500/30",
} as const

export function StatusBadge({
  status,
  children,
}: {
  status: keyof typeof styles
  children: React.ReactNode
}) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center whitespace-nowrap rounded border px-1.5 text-[11px] font-medium leading-none",
        styles[status] ?? styles.unbilled
      )}
    >
      {children}
    </span>
  )
}
