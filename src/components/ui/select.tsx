import * as React from "react"
import { cn } from "@/lib/utils"

export function Select({
  className,
  children,
  ...props
}: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-8 rounded-md border border-border bg-card px-2 text-xs",
        "focus:outline-none focus:ring-1 focus:ring-ring-strong",
        className
      )}
      {...props}
    >
      {children}
    </select>
  )
}