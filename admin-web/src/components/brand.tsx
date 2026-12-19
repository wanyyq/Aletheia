import { Eye } from "lucide-react"
import { cn } from "@/lib/utils"

export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "relative inline-flex size-9 shrink-0 items-center justify-center rounded-lg border border-transparent",
        "bg-[linear-gradient(160deg,var(--primary),color-mix(in_oklab,var(--primary)_72%,black))]",
        "text-primary-foreground",
        className
      )}
      aria-hidden="true"
    >
      <span className="absolute inset-0 rounded-lg ring-1 ring-inset ring-white/20 dark:ring-white/10" />
      <Eye className="size-[18px]" />
    </span>
  )
}

export function Brand({
  compact = false,
  className,
}: {
  compact?: boolean
  className?: string
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark className={compact ? "size-8" : undefined} />
      <div className="flex flex-col leading-none">
        <span className={cn("font-heading font-semibold tracking-tight", compact ? "text-sm" : "text-[15px]")}>
          Aletheia
        </span>
        {!compact && (
          <span className="mt-1 text-[11px] font-medium tracking-wide text-muted-foreground">
            真理 · 不隐藏的状态
          </span>
        )}
      </div>
    </div>
  )
}
