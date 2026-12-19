import * as React from "react"
import { useNavigate, useParams } from "react-router-dom"
import {
  ArrowLeft,
  CircleAlert,
  Copy,
  Info,
  KeyRound,
  Loader2,
  Plus,
  Trash2,
} from "lucide-react"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { AccountStatusBadge } from "@/components/status-badge"
import { useToast } from "@/components/toast"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { api, type SurveyFull, type TempAccount } from "@/lib/api"
import { copyText, formatDateTime, parseLocalInput } from "@/lib/format"

interface CreatedInfo {
  account: TempAccount
  password: string
  label: string
}

export function TempAccountsPage() {
  const params = useParams()
  const surveyId = Number(params.id)
  const navigate = useNavigate()
  const { toast } = useToast()

  const [survey, setSurvey] = React.useState<SurveyFull["survey"] | null>(null)
  const [accounts, setAccounts] = React.useState<TempAccount[]>([])
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState("")
  const [retryTick, setRetryTick] = React.useState(0)

  const [label, setLabel] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [expires, setExpires] = React.useState("")
  const [formError, setFormError] = React.useState("")
  const [creating, setCreating] = React.useState(false)
  const [created, setCreated] = React.useState<CreatedInfo | null>(null)
  const [deleteTarget, setDeleteTarget] = React.useState<TempAccount | null>(null)

  const reloadAccounts = React.useCallback(async () => {
    const res = await api.listTempAccounts(surveyId)
    setAccounts(res.accounts)
  }, [surveyId])

  React.useEffect(() => {
    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (cancelled) return
      setLoading(true)
      setLoadError("")
      try {
        const [full, list] = await Promise.all([
          api.getSurvey(surveyId),
          api.listTempAccounts(surveyId),
        ])
        if (cancelled) return
        setSurvey(full.survey)
        setAccounts(list.accounts)
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "加载失败")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [surveyId, retryTick])

  const handleCreate = async () => {
    if (creating) return
    const errors: string[] = []
    if (label.length > 80) errors.push("备注名称不能超过 80 个字符")
    if (password && (password.length < 8 || password.length > 128)) {
      errors.push("临时密码长度必须在 8 到 128 个字符之间")
    }
    let expiresAt: number | null = null
    if (expires.trim()) {
      expiresAt = parseLocalInput(expires.trim())
      if (expiresAt === null) errors.push("过期时间格式不正确")
      else if (expiresAt <= Date.now()) errors.push("过期时间必须晚于当前时间")
    }
    if (errors.length > 0) {
      setFormError(errors[0])
      return
    }
    setFormError("")
    setCreating(true)
    try {
      const res = await api.createTempAccount(surveyId, {
        label: label.trim(),
        password,
        expiresAt,
      })
      setCreated({ account: res.account, password: res.password, label: label.trim() })
      setLabel("")
      setPassword("")
      setExpires("")
      await reloadAccounts()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "创建临时密码失败")
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await api.deleteTempAccount(deleteTarget.id)
      toast("临时账户已删除", "success")
      setDeleteTarget(null)
      await reloadAccounts()
    } catch (err) {
      toast(err instanceof Error ? err.message : "删除失败", "error")
    }
  }

  const copyCreatedPassword = async () => {
    if (!created) return
    const ok = await copyText(created.password)
    toast(ok ? "临时密码已复制" : "复制失败，请手动选择复制", ok ? "success" : "error")
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-8 w-56" />
        <div className="fd-surface rounded-lg p-6">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="mt-4 h-9 w-full" />
          <Skeleton className="mt-3 h-9 w-full" />
        </div>
        <div className="fd-surface rounded-lg p-6">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="mt-4 h-12 w-full" />
        </div>
      </div>
    )
  }

  if (loadError || !survey) {
    return (
      <div className="flex flex-col gap-4">
        <Button variant="ghost" size="sm" className="w-fit" onPress={() => navigate("/")}>
          <ArrowLeft className="size-4" />
          返回问卷列表
        </Button>
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-4 text-sm text-destructive">
          <span className="flex items-center gap-2">
            <CircleAlert className="size-4 shrink-0" />
            {loadError || "问卷不存在"}
          </span>
          <Button variant="outline" size="sm" onPress={() => setRetryTick((t) => t + 1)}>
            重试
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-start gap-2">
        <Button
          variant="ghost"
          size="icon-sm"
          className="mt-0.5"
          onPress={() => navigate(`/surveys/${surveyId}/stats`)}
          aria-label="返回统计"
        >
          <ArrowLeft className="size-4" />
        </Button>
        <div>
          <h1 className="font-heading text-xl font-semibold tracking-tight">临时查看账户</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            问卷：《{survey.title}》
          </p>
        </div>
      </div>

      <div className="flex items-start gap-2.5 rounded-lg border border-border/60 bg-muted/30 px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" />
        <div>
          临时密码持有者登录后仅能只读查看这份问卷的统计、单份答卷并导出 CSV / JSON；
          不能新建、编辑或删除问卷，也不能管理其他账户。可设置过期时间或随时删除，删除后已登录会话立即失效。
        </div>
      </div>

      <Card size="sm">
        <CardHeader>
          <CardTitle>创建临时密码</CardTitle>
          <CardDescription>密码留空时将自动生成一组易读的随机临时密码。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="temp-label">备注名称（可选）</Label>
              <Input
                id="temp-label"
                maxLength={80}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="例如：教务处王老师"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="temp-password">自定义密码（可选）</Label>
              <Input
                id="temp-password"
                type="text"
                autoComplete="off"
                maxLength={128}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="留空自动生成；至少 8 位"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1.5 sm:max-w-xs">
            <Label htmlFor="temp-expires">过期时间（可选）</Label>
            <div className="flex items-center gap-2">
              <Input
                id="temp-expires"
                type="datetime-local"
                value={expires}
                onChange={(e) => setExpires(e.target.value)}
              />
              {expires ? (
                <Button variant="ghost" size="sm" onPress={() => setExpires("")}>
                  清空
                </Button>
              ) : null}
            </div>
            <p className="text-[11px] text-muted-foreground">留空表示不过期，直到手动删除。</p>
          </div>
          {formError ? (
            <div className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <CircleAlert className="mt-0.5 size-4 shrink-0" />
              {formError}
            </div>
          ) : null}
          <div>
            <Button size="sm" onPress={() => void handleCreate()} isDisabled={creating}>
              {creating ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              创建临时密码
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>已创建的临时账户</CardTitle>
              <CardDescription className="mt-1">共 {accounts.length} 个账户（含已过期）。</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {accounts.length === 0 ? (
            <div className="fd-surface-soft rounded-lg px-6 py-10 text-center text-sm text-muted-foreground">
              还没有临时账户
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {accounts.map((account) => (
                <div
                  key={account.id}
                  className="fd-surface-soft flex flex-wrap items-center justify-between gap-3 rounded-lg px-4 py-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
                        <KeyRound className="size-3.5" />
                      </span>
                      <span className="text-sm font-medium break-words">
                        {account.label || "临时查看者"}
                      </span>
                      <AccountStatusBadge status={account.status} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      <span>创建于 {formatDateTime(account.createdAt)}</span>
                      <span>
                        {account.expiresAt
                          ? `过期时间 ${formatDateTime(account.expiresAt)}`
                          : "永不过期"}
                      </span>
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-muted-foreground hover:text-destructive"
                    onPress={() => setDeleteTarget(account)}
                  >
                    <Trash2 className="size-3.5" />
                    撤销并删除
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        isOpen={created !== null}
        onOpenChange={(open) => {
          if (!open) setCreated(null)
        }}
      >
        <DialogHeader>
          <DialogTitle>临时密码已创建</DialogTitle>
          <DialogDescription>
            {created
              ? `账户「${created.label || "临时查看者"}」${
                  created.account.expiresAt
                    ? `将在 ${formatDateTime(created.account.expiresAt)} 过期`
                    : "永不过期"
                }。`
              : ""}
          </DialogDescription>
        </DialogHeader>
        {created ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-muted/40 px-4 py-3">
              <Textarea
                readOnly
                aria-label="临时密码"
                className="min-h-0 resize-none border-0 bg-transparent p-0 font-mono text-base font-semibold tracking-wide focus-visible:ring-0"
                rows={1}
                value={created.password}
              />
              <Button variant="outline" size="sm" onPress={() => void copyCreatedPassword()}>
                <Copy className="size-3.5" />
                复制
              </Button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              请立即复制并发送给需要查看数据的人。关闭此窗口后无法再次查看明文密码，只能重新创建。
            </p>
            <div className="flex justify-end border-t border-border/60 pt-4">
              <Button size="sm" onPress={() => setCreated(null)}>
                我已保存
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="删除这个临时账户？"
        description="删除后将无法再用该临时密码登录，且该账户已登录的会话会立即失效。"
        confirmLabel="撤销并删除"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </div>
  )
}
