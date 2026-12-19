import * as React from "react"
import { CheckCircle2, CircleAlert, Info, X } from "lucide-react"
import { cn } from "@/lib/utils"

type ToastKind = "success" | "error" | "info"

interface ToastItem {
  id: string
  message: string
  kind: ToastKind
}

interface ToastContextValue {
  toast: (message: string, kind?: ToastKind) => void
}

const ToastContext = React.createContext<ToastContextValue | undefined>(undefined)

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<ToastItem[]>([])

  const remove = React.useCallback((id: string) => {
    setItems((prev) => prev.filter((t) => t.id !== id))
  }, [])

  const toast = React.useCallback(
    (message: string, kind: ToastKind = "info") => {
      const id =
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random()}`
      setItems((prev) => [...prev.slice(-3), { id, message, kind }])
      window.setTimeout(() => remove(id), kind === "error" ? 5000 : 3200)
    },
    [remove]
  )

  const value = React.useMemo(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-[120] flex flex-col items-center gap-2 px-4 sm:items-end sm:pr-6"
      >
        {items.map((t) => {
          const Icon =
            t.kind === "success" ? CheckCircle2 : t.kind === "error" ? CircleAlert : Info
          return (
            <div
              key={t.id}
              className={cn(
                "fd-surface pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-lg px-3.5 py-3 text-sm duration-200 animate-in fade-in slide-in-from-bottom-2",
                t.kind === "success" && "text-foreground",
                t.kind === "error" && "text-destructive",
                t.kind === "info" && "text-foreground"
              )}
              role={t.kind === "error" ? "alert" : "status"}
            >
              <Icon className="mt-0.5 size-4 shrink-0" />
              <span className="min-w-0 flex-1 leading-relaxed break-words">{t.message}</span>
              <button
                type="button"
                onClick={() => remove(t.id)}
                className="rounded-sm p-0.5 text-muted-foreground transition-colors duration-200 hover:text-foreground"
                aria-label="关闭提示"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = React.useContext(ToastContext)
  if (!ctx) throw new Error("useToast must be used within ToastProvider")
  return ctx
}
