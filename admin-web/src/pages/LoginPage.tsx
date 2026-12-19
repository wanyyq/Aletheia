import * as React from "react"
import { Navigate, useNavigate } from "react-router-dom"
import { CircleAlert, KeyRound, Loader2, LockKeyhole, ShieldCheck } from "lucide-react"
import { Brand } from "@/components/brand"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useAuth } from "@/lib/auth"
import { cn } from "@/lib/utils"

export function LoginPage() {
  const { user, loading, loginAdmin, loginTemp } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = React.useState<"admin" | "temp">("admin")
  const [username, setUsername] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [submitting, setSubmitting] = React.useState(false)
  const [error, setError] = React.useState("")

  if (!loading && user) {
    return <Navigate to="/" replace />
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setError("")
    if (mode === "admin" && !username.trim()) {
      setError("请输入管理员账号")
      return
    }
    if (!password) {
      setError(mode === "admin" ? "请输入密码" : "请输入临时密码")
      return
    }
    setSubmitting(true)
    try {
      if (mode === "admin") {
        await loginAdmin(username.trim(), password)
      } else {
        await loginTemp(password)
      }
      navigate("/", { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : "登录失败")
    } finally {
      setSubmitting(false)
    }
  }

  const switchMode = (next: "admin" | "temp") => {
    setMode(next)
    setError("")
    setPassword("")
  }

  return (
    <div className="relative flex min-h-svh items-center justify-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute inset-0">
        <div className="fd-grid-bg absolute inset-0 opacity-60" />
        <div className="absolute top-1/2 left-1/2 h-[460px] w-[780px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/8 blur-3xl" />
      </div>

      <div className="fd-surface relative z-10 w-full max-w-[420px] rounded-xl p-7 sm:p-8">
        <div className="flex flex-col items-center text-center">
          <Brand />
          <h1 className="mt-5 font-heading text-xl font-semibold tracking-tight">
            登录管理后台
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            创建问卷、查看统计与真实答卷数据
          </p>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1">
          <button
            type="button"
            onClick={() => switchMode("admin")}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-all duration-200 ease-out",
              mode === "admin"
                ? "bg-card text-foreground shadow-[inset_0_1px_0_0_color-mix(in_oklab,var(--foreground)_6%,transparent)]"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <LockKeyhole className="size-3.5" />
            管理员
          </button>
          <button
            type="button"
            onClick={() => switchMode("temp")}
            className={cn(
              "flex items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-all duration-200 ease-out",
              mode === "temp"
                ? "bg-card text-foreground shadow-[inset_0_1px_0_0_color-mix(in_oklab,var(--foreground)_6%,transparent)]"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            <KeyRound className="size-3.5" />
            临时查看
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 flex flex-col gap-4">
          {mode === "admin" ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="login-username">管理员账号</Label>
              <Input
                id="login-username"
                autoComplete="username"
                autoFocus
                maxLength={128}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="输入管理员账号"
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="login-password">{mode === "admin" ? "密码" : "临时查看密码"}</Label>
            <Input
              id="login-password"
              type="password"
              autoComplete={mode === "admin" ? "current-password" : "off"}
              maxLength={256}
              autoFocus={mode === "temp"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={mode === "admin" ? "输入密码" : "输入管理员提供的临时密码"}
            />
            {mode === "temp" ? (
              <p className="text-xs leading-relaxed text-muted-foreground">
                临时密码仅可查看指定问卷的统计与答卷，不能创建或修改问卷。
              </p>
            ) : null}
          </div>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              <span className="leading-relaxed">{error}</span>
            </div>
          ) : null}

          <Button type="submit" className="mt-1 h-10 w-full" isDisabled={submitting}>
            {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
            {mode === "admin" ? "登录" : "查看数据"}
          </Button>
        </form>

        <div className="mt-6 flex items-start gap-2 border-t border-border/60 pt-4 text-xs leading-relaxed text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-3.5 shrink-0" />
          <span>仅授权人员可访问。登录态由 HttpOnly Cookie 保护，所有管理操作均需通过服务端 CSRF 与权限校验。</span>
        </div>
      </div>
    </div>
  )
}
