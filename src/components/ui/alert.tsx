import * as React from "react"
import { cn } from "@/lib/utils"

export function Alert({
  tone = "warn",
  children,
  className,
}: {
  tone?: "warn" | "fail" | "muted"
  children: React.ReactNode
  className?: string
}) {
  const tones = {
    warn: "border-warn/40 bg-warn/10 text-warn",
    fail: "border-fail/40 bg-fail/10 text-fail",
    muted: "border-border bg-muted/40 text-muted-foreground",
  }
  return (
    <div className={cn("rounded-md border px-3 py-2 text-xs", tones[tone], className)}>
      {children}
    </div>
  )
}
