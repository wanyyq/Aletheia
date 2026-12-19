import * as React from "react"
import { useNavigate } from "react-router-dom"
import {
  BarChart3,
  CalendarClock,
  CircleAlert,
  ClipboardList,
  Clock,
  Download,
  KeyRound,
  Link2,
  ListChecks,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  Users,
} from "lucide-react"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { StatusBadge } from "@/components/status-badge"
import { useToast } from "@/components/toast"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { api, type Survey } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import { buildVoteUrl, copyText, formatDateTime } from "@/lib/format"

export function SurveysPage() {
  const navigate = useNavigate()
  const { user, meta } = useAuth()
  const { toast } = useToast()
  const [surveys, setSurveys] = React.useState<Survey[]>([])
  const [loading, setLoading] = React.useState(true)
  const [refreshing, setRefreshing] = React.useState(false)
  const [error, setError] = React.useState("")
  const [deleteTarget, setDeleteTarget] = React.useState<Survey | null>(null)
  const [importing, setImporting] = React.useState(false)
  const [exportingId, setExportingId] = React.useState<number | null>(null)
  const fileInputRef = React.useRef<HTMLInputElement>(null)

  const isAdmin = user?.role === "admin"

  const load = React.useCallback(async (silent = false) => {
    await Promise.resolve()
    if (!silent) setLoading(true)
    else setRefreshing(true)
    setError("")
    try {
      const data = await api.listSurveys()
      setSurveys(data.surveys)
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载问卷列表失败")
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  React.useEffect(() => {
    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (cancelled) return
      setLoading(true)
      setError("")
      try {
        const data = await api.listSurveys()
        if (!cancelled) setSurveys(data.surveys)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载问卷列表失败")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [])

  const counts = React.useMemo(() => {
    const open = surveys.filter((s) => s.state === "open").length
    const draft = surveys.filter((s) => s.state === "draft").length
    const closed = surveys.filter((s) => s.state === "closed").length
    return { total: surveys.length, open, draft, closed }
  }, [surveys])

  const copyShareLink = async (survey: Survey) => {
    const url = buildVoteUrl(meta.voteBaseUrl, survey.publicId)
    const ok = await copyText(url)
    if (!ok) {
      toast("复制失败，请手动复制链接", "error")
      return
    }
    if (meta.voteBaseUrl) {
      toast("投票链接已复制", "success")
    } else {
      toast("已复制问卷参数；服务器未配置 PUBLIC_VOTE_BASE_URL，请配置后再分享完整链接", "info")
    }
  }

  const handleDelete = async () => {
    if (!deleteTarget) return
    try {
      await api.deleteSurvey(deleteTarget.id)
      toast("问卷已删除", "success")
      await load(true)
    } catch (err) {
      toast(err instanceof Error ? err.message : "删除失败", "error")
    }
  }

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    if (file.size > 200 * 1024) {
      toast("JSON 文件过大（最大 200KB）", "error")
      return
    }
    setImporting(true)
    try {
      let parsed: unknown
      try {
        parsed = JSON.parse(await file.text())
      } catch {
        throw new Error("JSON 语法错误，无法解析文件")
      }
      if (
        !parsed ||
        typeof parsed !== "object" ||
        (parsed as { format?: unknown }).format !== "aletheia-survey" ||
        (parsed as { version?: unknown }).version !== 1 ||
        !(parsed as { survey?: unknown }).survey ||
        typeof (parsed as { survey?: unknown }).survey !== "object"
      ) {
        throw new Error("不是有效的 Aletheia 问卷草稿 JSON 文件")
      }
      const res = await api.importSurvey(parsed)
      toast("已导入为新草稿", "success")
      navigate(`/surveys/${res.survey.id}/edit`)
    } catch (err) {
      toast(err instanceof Error ? err.message : "导入失败", "error")
    } finally {
      setImporting(false)
    }
  }

  const handleExportDraft = async (survey: Survey) => {
    if (exportingId !== null) return
    setExportingId(survey.id)
    try {
      await api.exportDraft(survey.id)
      toast("草稿 JSON 已导出", "success")
    } catch (err) {
      toast(err instanceof Error ? err.message : "导出失败", "error")
    } finally {
      setExportingId(null)
    }
  }

  const summaryCards = [
    { label: "全部问卷", value: counts.total, icon: ListChecks },
    { label: "进行中", value: counts.open, icon: BarChart3 },
    { label: "草稿", value: counts.draft, icon: Pencil },
    { label: "已结束", value: counts.closed, icon: Clock },
  ]

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">问卷列表</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            管理投票与问卷调查，查看实时统计与答卷。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onPress={() => void load(true)} isDisabled={refreshing || loading}>
            {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
            刷新
          </Button>
          {isAdmin ? (
            <>
              <Button
                variant="outline"
                size="sm"
                onPress={() => fileInputRef.current?.click()}
                isDisabled={importing}
              >
                {importing ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
                导入 JSON
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(e) => void handleImportFile(e)}
              />
              <Button size="sm" onPress={() => navigate("/surveys/new")}>
                <Plus className="size-4" />
                新建问卷
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {summaryCards.map((card) => (
          <div key={card.label} className="fd-surface rounded-lg px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
              <card.icon className="size-4 text-muted-foreground/70" />
            </div>
            <div className="mt-2 font-heading text-2xl font-semibold tabular-nums">
              {loading ? "—" : card.value}
            </div>
          </div>
        ))}
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-center gap-2">
            <CircleAlert className="size-4 shrink-0" />
            {error}
          </div>
          <Button variant="outline" size="sm" onPress={() => void load()}>
            重试
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="fd-surface rounded-lg p-5">
              <div className="flex items-center justify-between gap-3">
                <Skeleton className="h-5 w-48" />
                <Skeleton className="h-5 w-16" />
              </div>
              <Skeleton className="mt-3 h-4 w-full" />
              <Skeleton className="mt-2 h-4 w-2/3" />
              <div className="mt-5 flex gap-2">
                <Skeleton className="h-8 w-20" />
                <Skeleton className="h-8 w-20" />
                <Skeleton className="h-8 w-20" />
              </div>
            </div>
          ))}
        </div>
      ) : surveys.length === 0 ? (
        <div className="fd-surface flex flex-col items-center justify-center rounded-xl px-6 py-14 text-center">
          <div className="flex size-12 items-center justify-center rounded-lg bg-muted text-muted-foreground">
            <ClipboardList className="size-5" />
          </div>
          <h2 className="mt-4 font-heading text-base font-semibold">还没有问卷</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {isAdmin
              ? "创建第一份问卷，设置引导语、截止时间与题目后即可发布分享。"
              : "当前暂无可查看的问卷数据。"}
          </p>
          {isAdmin ? (
            <Button className="mt-5" size="sm" onPress={() => navigate("/surveys/new")}>
              <Plus className="size-4" />
              新建问卷
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {surveys.map((survey) => (
            <Card key={survey.id} size="sm" className="transition-all duration-200 ease-out">
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <CardTitle className="line-clamp-1 text-[15px]">{survey.title}</CardTitle>
                    <CardDescription className="mt-1 line-clamp-2 leading-relaxed">
                      {survey.intro || "未填写引导语"}
                    </CardDescription>
                  </div>
                  <StatusBadge state={survey.state} closedReason={survey.closedReason} />
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-3">
                <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs text-muted-foreground sm:grid-cols-3">
                  <span className="flex items-center gap-1.5">
                    <ListChecks className="size-3.5 shrink-0" />
                    {survey.questionCount ?? 0} 道题
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Users className="size-3.5 shrink-0" />
                    {survey.responseCount}
                    {survey.maxResponses ? ` / ${survey.maxResponses}` : " 份答卷"}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <CalendarClock className="size-3.5 shrink-0" />
                    {survey.deadlineAt ? formatDateTime(survey.deadlineAt) : "不限截止"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px] text-muted-foreground">
                    ID {survey.publicId}
                  </Badge>
                  {survey.strictIp ? (
                    <Badge variant="outline" className="h-5 border-warning/30 bg-warning/10 px-1.5 text-[10px] text-warning">
                      严格 IP 去重
                    </Badge>
                  ) : null}
                </div>
              </CardContent>
              <CardFooter className="justify-between gap-2 border-t border-border/60 bg-muted/20">
                <div className="flex flex-wrap items-center gap-1.5">
                  {survey.state !== "draft" ? (
                    <Button
                      size="sm"
                      variant="default"
                      onPress={() => navigate(`/surveys/${survey.id}/stats`)}
                    >
                      <BarChart3 className="size-3.5" />
                      统计
                    </Button>
                  ) : null}
                  {isAdmin && survey.state === "draft" ? (
                    <>
                      <Button
                        size="sm"
                        variant="default"
                        onPress={() => navigate(`/surveys/${survey.id}/edit`)}
                      >
                        <Pencil className="size-3.5" />
                        编辑草稿
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onPress={() => void handleExportDraft(survey)}
                        isDisabled={exportingId !== null}
                      >
                        {exportingId === survey.id ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Download className="size-3.5" />
                        )}
                        导出 JSON
                      </Button>
                    </>
                  ) : null}
                  {isAdmin && survey.state !== "draft" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => navigate(`/surveys/${survey.id}/edit`)}
                    >
                      <Pencil className="size-3.5" />
                      编辑 / 重新发布
                    </Button>
                  ) : null}
                  {survey.state !== "draft" ? (
                    <Button size="sm" variant="outline" onPress={() => void copyShareLink(survey)}>
                      <Link2 className="size-3.5" />
                      复制链接
                    </Button>
                  ) : null}
                  {isAdmin && survey.state !== "draft" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onPress={() => navigate(`/surveys/${survey.id}/access`)}
                    >
                      <KeyRound className="size-3.5" />
                      临时账户
                    </Button>
                  ) : null}
                </div>
                {isAdmin ? (
                  <Button
                    size="icon-sm"
                    variant="ghost"
                    className="text-muted-foreground hover:text-destructive"
                    onPress={() => setDeleteTarget(survey)}
                    aria-label={`删除问卷 ${survey.title}`}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                ) : null}
              </CardFooter>
            </Card>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="删除这份问卷？"
        description={
          deleteTarget
            ? `将永久删除《${deleteTarget.title}》及其全部答卷与临时账户，无法恢复。`
            : undefined
        }
        confirmLabel="永久删除"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </div>
  )
}
