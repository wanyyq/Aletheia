import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"

interface StatusBadgeProps {
  state: string
  closedReason?: string | null
  className?: string
}

export function StatusBadge({ state, closedReason, className }: StatusBadgeProps) {
  let label = "草稿"
  let tone = "border-border bg-muted text-muted-foreground"
  let dot = "bg-muted-foreground/70"

  if (state === "open") {
    label = "进行中"
    tone = "border-success/25 bg-success/10 text-success"
    dot = "bg-success"
  } else if (state === "closed") {
    if (closedReason === "deadline") {
      label = "已截止"
    } else if (closedReason === "quota") {
      label = "已满额"
    } else {
      label = "已结束"
    }
    tone = "border-destructive/25 bg-destructive/10 text-destructive"
    dot = "bg-destructive"
  }

  return (
    <Badge variant="outline" className={cn("h-5.5 gap-1.5 px-2 text-[11px] font-semibold", tone, className)}>
      <span className={cn("size-1.5 rounded-full", dot)} />
      {label}
    </Badge>
  )
}

export function RoleBadge({ role }: { role: "admin" | "temp" }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "h-5 px-1.5 text-[10px] font-semibold",
        role === "admin"
          ? "border-primary/25 bg-primary/10 text-primary"
          : "border-warning/30 bg-warning/10 text-warning"
      )}
    >
      {role === "admin" ? "管理员" : "临时只读"}
    </Badge>
  )
}

export function AccountStatusBadge({ status }: { status: "active" | "expired" | "revoked" }) {
  const label = status === "active" ? "有效" : status === "expired" ? "已过期" : "已撤销"
  const tone =
    status === "active"
      ? "border-success/25 bg-success/10 text-success"
      : "border-border bg-muted text-muted-foreground"
  return (
    <Badge variant="outline" className={cn("h-5 px-2 text-[11px] font-semibold", tone)}>
      {label}
    </Badge>
  )
}
