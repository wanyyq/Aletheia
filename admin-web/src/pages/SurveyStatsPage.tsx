import * as React from "react"
import { useNavigate, useParams } from "react-router-dom"
import {
  Activity,
  AlignLeft,
  ArrowLeft,
  Ban,
  CalendarClock,
  CheckCircle2,
  CircleAlert,
  Clock,
  Download,
  KeyRound,
  Link2,
  ListChecks,
  Loader2,
  Pencil,
  RefreshCw,
  Settings2,
  TextCursorInput,
  Timer,
  Users,
} from "lucide-react"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { ResponsesPanel } from "@/components/responses-panel"
import { StatusBadge } from "@/components/status-badge"
import { TextAnswersPanel } from "@/components/text-answers-panel"
import { useToast } from "@/components/toast"
import { useVoteLink } from "@/components/vote-link-hook"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, type OptionStat, type StatsResponse, type Survey } from "@/lib/api"
import { useAuth } from "@/lib/auth"
import {
  QUESTION_TYPE_LABELS,
  closedReasonText,
  formatDateTime,
  formatDuration,
  parseLocalInput,
  toLocalInputValue,
} from "@/lib/format"
import { cn } from "@/lib/utils"

const QUESTION_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  single: CheckCircle2,
  multiple: ListChecks,
  text: TextCursorInput,
  textarea: AlignLeft,
}

function DonutChart({ options, total }: { options: OptionStat[]; total: number }) {
  const clamped = options.map((opt) => Math.max(0, Math.min(100, opt.percentOfResponses)))
  const segments = options.map((opt, i) => {
    const pct = clamped[i]
    const offset = clamped.slice(0, i).reduce((sum, value) => sum + value, 0)
    return { opt, pct, offset, color: `var(--chart-${(i % 5) + 1})` }
  })
  return (
    <div className="relative flex size-36 shrink-0 items-center justify-center">
      <svg viewBox="0 0 42 42" className="size-full -rotate-90" role="img" aria-label="选项占比环形图">
        <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--muted)" strokeWidth="4.5" />
        {segments
          .filter((s) => s.pct > 0)
          .map((s) => (
            <circle
              key={s.opt.id}
              cx="21"
              cy="21"
              r="15.9155"
              fill="none"
              stroke={s.color}
              strokeWidth="4.5"
              strokeDasharray={`${s.pct} ${100 - s.pct}`}
              strokeDashoffset={-s.offset}
              className="transition-all duration-500 ease-out"
            >
              <title>{`${s.opt.label}：${s.opt.count} 票（${s.pct.toFixed(1)}%）`}</title>
            </circle>
          ))}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-heading text-2xl font-semibold tabular-nums">{total}</span>
        <span className="text-[11px] text-muted-foreground">份答卷</span>
      </div>
    </div>
  )
}

function TimelineChart({ timeline }: { timeline: { start: number; count: number }[] }) {
  if (timeline.length === 0) {
    return (
      <div className="fd-surface-soft flex h-36 items-center justify-center rounded-lg text-sm text-muted-foreground">
        暂无提交数据
      </div>
    )
  }
  const max = Math.max(1, ...timeline.map((t) => t.count))
  return (
    <div>
      <div className="relative h-36">
        <div className="absolute inset-0 flex items-end gap-1.5">
          {timeline.map((bucket, i) => {
            const height = bucket.count > 0 ? Math.max(6, (bucket.count / max) * 100) : 2
            return (
              <div
                key={i}
                className="group flex h-full min-w-0 flex-1 flex-col justify-end"
                title={`${formatDateTime(bucket.start)} · ${bucket.count} 份`}
              >
                <div
                  className="w-full rounded-t-md bg-[var(--chart-1)] transition-all duration-500 ease-out group-hover:bg-primary"
                  style={{ height: `${height}%`, opacity: bucket.count > 0 ? 1 : 0.25 }}
                />
              </div>
            )
          })}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
        <span>{formatDateTime(timeline[0].start)}</span>
        <span>峰值 {max} 份 / 时段</span>
        <span>{formatDateTime(timeline[timeline.length - 1].start)}</span>
      </div>
    </div>
  )
}

function DurationChart({
  buckets,
  total,
}: {
  buckets: { label: string; count: number }[]
  total: number
}) {
  const max = Math.max(1, ...buckets.map((b) => b.count))
  return (
    <div className="flex flex-col gap-3">
      {buckets.map((bucket) => {
        const width = Number(((bucket.count / max) * 100).toFixed(1))
        const percent = total > 0 ? (bucket.count / total) * 100 : 0
        return (
          <div key={bucket.label}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span>{bucket.label}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                {bucket.count} 份 · {percent.toFixed(1)}%
              </span>
            </div>
            <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-[var(--chart-2)] transition-all duration-500 ease-out"
                style={{ width: `${width}%` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function SettingsDialog({
  survey,
  surveyId,
  onClose,
  onSaved,
}: {
  survey: Survey
  surveyId: number
  onClose: () => void
  onSaved: () => void
}) {
  const { toast } = useToast()
  const [deadline, setDeadline] = React.useState(() => toLocalInputValue(survey.deadlineAt))
  const [maxResponses, setMaxResponses] = React.useState(() =>
    survey.maxResponses ? String(survey.maxResponses) : ""
  )
  const [error, setError] = React.useState("")
  const [saving, setSaving] = React.useState(false)

  const handleSave = async () => {
    if (saving) return
    const errors: string[] = []
    let deadlineAt: number | null = null
    if (deadline.trim()) {
      deadlineAt = parseLocalInput(deadline.trim())
      if (deadlineAt === null) errors.push("截止时间格式不正确")
      else if (deadlineAt <= Date.now()) errors.push("截止时间必须晚于当前时间")
    }
    let maxValue: number | null = null
    if (maxResponses.trim()) {
      if (!/^\d+$/.test(maxResponses.trim())) {
        errors.push("最大份数必须是正整数")
      } else {
        maxValue = Number(maxResponses.trim())
        if (maxValue < 1 || maxValue > 10_000_000) {
          errors.push("最大份数必须在 1 到 10000000 之间")
        } else if (maxValue < survey.responseCount) {
          errors.push(`最大份数不能小于当前已收份数（${survey.responseCount}）`)
        }
      }
    }
    if (errors.length > 0) {
      setError(errors[0])
      return
    }
    setSaving(true)
    setError("")
    try {
      await api.updateSettings(surveyId, { deadlineAt, maxResponses: maxValue })
      toast("结束设置已更新", "success")
      onSaved()
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog
      isOpen
      onOpenChange={(next) => {
        if (!saving && !next) onClose()
      }}
    >
      <DialogHeader>
        <DialogTitle>结束设置</DialogTitle>
        <DialogDescription>
          调整截止时间与最大份数。若问卷因截止或满额而结束，延长后可自动重新开放。
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-deadline">截止时间（留空表示不限）</Label>
          <div className="flex items-center gap-2">
            <Input
              id="settings-deadline"
              type="datetime-local"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
            />
            {deadline ? (
              <Button variant="ghost" size="sm" onPress={() => setDeadline("")}>
                清空
              </Button>
            ) : null}
          </div>
          <p className="text-[11px] text-muted-foreground">按当前浏览器所在时区填写。</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settings-max">最大份数（留空表示不限）</Label>
          <Input
            id="settings-max"
            type="number"
            min={1}
            max={10_000_000}
            value={maxResponses}
            onChange={(e) => setMaxResponses(e.target.value)}
            placeholder="不限"
          />
          <p className="text-[11px] text-muted-foreground">
            当前已收 {survey.responseCount} 份。
          </p>
        </div>
        {error ? (
          <div className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            {error}
          </div>
        ) : null}
      </div>
      <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
        <Button variant="outline" size="sm" onPress={onClose} isDisabled={saving}>
          取消
        </Button>
        <Button size="sm" onPress={() => void handleSave()} isDisabled={saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : null}
          保存设置
        </Button>
      </div>
    </Dialog>
  )
}

export function SurveyStatsPage() {
  const params = useParams()
  const surveyId = Number(params.id)
  const navigate = useNavigate()
  const { user, meta } = useAuth()
  const { toast } = useToast()
  const { copyVoteLink, voteLinkDialog } = useVoteLink(meta.voteBaseUrl)
  const isAdmin = user?.role === "admin"

  const [stats, setStats] = React.useState<StatsResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [refreshing, setRefreshing] = React.useState(false)
  const [lastUpdated, setLastUpdated] = React.useState<number | null>(null)
  const [tab, setTab] = React.useState("questions")
  const [tick, setTick] = React.useState(0)
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const [confirmClose, setConfirmClose] = React.useState(false)
  const [exporting, setExporting] = React.useState<"csv" | "json" | null>(null)

  const fetchStats = React.useCallback(
    async (silent = false) => {
      try {
        const data = await api.getStats(surveyId)
        setStats(data)
        setLastUpdated(Date.now())
        setError("")
      } catch (err) {
        if (!silent) setError(err instanceof Error ? err.message : "加载统计失败")
      }
    },
    [surveyId]
  )

  React.useEffect(() => {
    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (cancelled) return
      setLoading(true)
      setError("")
      try {
        const data = await api.getStats(surveyId)
        if (cancelled) return
        setStats(data)
        setLastUpdated(Date.now())
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载统计失败")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [surveyId])

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchStats(true)
    }, 15_000)
    return () => window.clearInterval(timer)
  }, [fetchStats])

  const refreshAll = async () => {
    setRefreshing(true)
    try {
      await fetchStats(true)
      setTick((t) => t + 1)
    } finally {
      setRefreshing(false)
    }
  }

  const handleChanged = () => {
    void fetchStats(true)
    setTick((t) => t + 1)
  }

  const handleClose = async () => {
    try {
      await api.closeSurvey(surveyId)
      toast("问卷已结束", "success")
      await fetchStats(true)
    } catch (err) {
      toast(err instanceof Error ? err.message : "结束问卷失败", "error")
    }
  }

  const handleExport = async (format: "csv" | "json") => {
    if (exporting) return
    setExporting(format)
    try {
      await api.exportSurvey(surveyId, format)
      toast(`已导出 ${format.toUpperCase()} 文件`, "success")
    } catch (err) {
      toast(err instanceof Error ? err.message : "导出失败", "error")
    } finally {
      setExporting(null)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <Skeleton className="h-8 w-56" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="fd-surface rounded-lg p-4">
              <Skeleton className="h-4 w-20" />
              <Skeleton className="mt-3 h-7 w-24" />
            </div>
          ))}
        </div>
        <div className="fd-surface rounded-lg p-5">
          <Skeleton className="h-5 w-40" />
          <Skeleton className="mt-4 h-4 w-full" />
          <Skeleton className="mt-2 h-4 w-3/4" />
        </div>
      </div>
    )
  }

  if (error || !stats) {
    return (
      <div className="flex flex-col gap-4">
        {isAdmin ? (
          <Button variant="ghost" size="sm" className="w-fit" onPress={() => navigate("/")}>
            <ArrowLeft className="size-4" />
            返回问卷列表
          </Button>
        ) : null}
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-4 text-sm text-destructive">
          <span className="flex items-center gap-2">
            <CircleAlert className="size-4 shrink-0" />
            {error || "问卷不存在"}
          </span>
          <Button variant="outline" size="sm" onPress={() => window.location.reload()}>
            重试
          </Button>
        </div>
      </div>
    )
  }

  const survey = stats.survey
  const canEditSettings =
    isAdmin && (survey.state === "open" || ["deadline", "quota"].includes(survey.closedReason || ""))

  const overviewCards = [
    {
      label: "有效答卷",
      value: String(stats.totals.responses),
      sub: survey.maxResponses ? `上限 ${survey.maxResponses} 份` : "不限份数",
      icon: Users,
    },
    {
      label: "平均用时",
      value: formatDuration(stats.totals.avgDurationMs),
      sub:
        stats.totals.responses > 0
          ? `中位数 ${formatDuration(stats.totals.medianDurationMs)}`
          : "暂无数据",
      icon: Timer,
    },
    {
      label: "最近提交",
      value: stats.totals.lastAt ? formatDateTime(stats.totals.lastAt) : "暂无",
      sub: lastUpdated ? `更新于 ${formatDateTime(lastUpdated)}` : "",
      icon: Clock,
    },
    {
      label: "截止时间",
      value: survey.deadlineAt ? formatDateTime(survey.deadlineAt) : "未设置",
      sub: survey.strictIp ? "已开启严格 IP 去重" : "设备令牌去重",
      icon: CalendarClock,
    },
  ]

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2">
            {isAdmin ? (
              <Button
                variant="ghost"
                size="icon-sm"
                className="mt-0.5"
                onPress={() => navigate("/")}
                aria-label="返回问卷列表"
              >
                <ArrowLeft className="size-4" />
              </Button>
            ) : null}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-heading text-xl font-semibold tracking-tight break-words">
                  {survey.title}
                </h1>
                <StatusBadge state={survey.state} closedReason={survey.closedReason} />
                {!isAdmin ? (
                  <Badge variant="outline" className="h-5 border-warning/30 bg-warning/10 px-1.5 text-[10px] text-warning">
                    临时只读
                  </Badge>
                ) : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                <span className="font-mono">ID {survey.publicId}</span>
                <span>{survey.questionCount} 道题</span>
                <span>创建于 {formatDateTime(survey.createdAt)}</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button variant="outline" size="sm" onPress={() => void refreshAll()} isDisabled={refreshing}>
              {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              刷新
            </Button>
            {survey.state !== "draft" ? (
              <Button
                variant="outline"
                size="sm"
                onPress={() => void copyVoteLink(stats.survey.publicId)}
              >
                <Link2 className="size-3.5" />
                复制链接
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              onPress={() => void handleExport("csv")}
              isDisabled={exporting !== null}
            >
              {exporting === "csv" ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
              导出 CSV
            </Button>
            <Button
              variant="outline"
              size="sm"
              onPress={() => void handleExport("json")}
              isDisabled={exporting !== null}
            >
              {exporting === "json" ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
              导出 JSON
            </Button>
            {isAdmin && survey.state === "draft" ? (
              <Button size="sm" onPress={() => navigate(`/surveys/${survey.id}/edit`)}>
                <Pencil className="size-3.5" />
                编辑草稿
              </Button>
            ) : null}
            {canEditSettings ? (
              <Button variant="outline" size="sm" onPress={() => setSettingsOpen(true)}>
                <Settings2 className="size-3.5" />
                结束设置
              </Button>
            ) : null}
            {isAdmin ? (
              <Button
                variant="outline"
                size="sm"
                onPress={() => navigate(`/surveys/${survey.id}/access`)}
              >
                <KeyRound className="size-3.5" />
                临时账户
              </Button>
            ) : null}
            {isAdmin && survey.state === "open" ? (
              <Button
                variant="destructive"
                size="sm"
                onPress={() => setConfirmClose(true)}
              >
                <Ban className="size-3.5" />
                结束问卷
              </Button>
            ) : null}
          </div>
        </div>

        {survey.state === "closed" ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/25 bg-warning/10 px-4 py-3 text-sm text-warning">
            <span className="flex items-center gap-2">
              <CircleAlert className="size-4 shrink-0" />
              问卷已结束：{closedReasonText(survey.closedReason)}。填写者打开链接将看到结束提示。
            </span>
            {canEditSettings ? (
              <Button variant="outline" size="xs" onPress={() => setSettingsOpen(true)}>
                调整结束设置
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {overviewCards.map((card) => (
          <div key={card.label} className="fd-surface rounded-lg px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
              <card.icon className="size-4 text-muted-foreground/70" />
            </div>
            <div className="mt-2 font-heading text-lg font-semibold tracking-tight break-words tabular-nums sm:text-xl">
              {card.value}
            </div>
            {card.sub ? <div className="mt-1 text-[11px] text-muted-foreground">{card.sub}</div> : null}
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card size="sm">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Activity className="size-4 text-primary" />
                  答卷提交趋势
                </CardTitle>
                <CardDescription className="mt-1">按时间段展示有效答卷数量</CardDescription>
              </div>
              <Badge variant="outline" className="h-5 px-2 text-[11px] text-muted-foreground">
                图表视图
              </Badge>
            </div>
          </CardHeader>
          <CardContent>
            <TimelineChart timeline={stats.totals.timeline || []} />
          </CardContent>
        </Card>
        <Card size="sm">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Timer className="size-4 text-primary" />
                  作答用时分布
                </CardTitle>
                <CardDescription className="mt-1">
                  中位数 {formatDuration(stats.totals.medianDurationMs)}
                  {stats.totals.minDurationMs !== null && stats.totals.minDurationMs !== undefined
                    ? ` · 最短 ${formatDuration(stats.totals.minDurationMs)}`
                    : ""}
                  {stats.totals.maxDurationMs !== null && stats.totals.maxDurationMs !== undefined
                    ? ` · 最长 ${formatDuration(stats.totals.maxDurationMs)}`
                    : ""}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {stats.totals.responses === 0 ? (
              <div className="fd-surface-soft flex h-36 items-center justify-center rounded-lg text-sm text-muted-foreground">
                暂无作答数据
              </div>
            ) : (
              <DurationChart
                buckets={stats.totals.durationBuckets || []}
                total={stats.totals.responses}
              />
            )}
          </CardContent>
        </Card>
      </div>

      <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(String(key))}>
        <TabsList>
          <TabsTrigger id="questions">题目统计</TabsTrigger>
          <TabsTrigger id="responses">答卷明细</TabsTrigger>
        </TabsList>

        <TabsContent id="questions" className="mt-3 flex flex-col gap-4">
          {stats.questions.length === 0 ? (
            <div className="fd-surface-soft rounded-lg px-6 py-10 text-center text-sm text-muted-foreground">
              这份问卷还没有题目
            </div>
          ) : (
            stats.questions.map((q, qi) => {
              const QIcon = QUESTION_ICONS[q.type] || ListChecks
              const hasOtherInput = (q.options || []).some((o) => o.allowInput)
              const otherLabel = q.options?.find((o) => o.allowInput)?.label || "其他"
              return (
                <Card key={q.id} size="sm">
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="flex size-6 items-center justify-center rounded-md bg-muted text-muted-foreground">
                            <QIcon className="size-3.5" />
                          </span>
                          <Badge variant="outline" className="h-5 px-1.5 font-mono text-[10px]">
                            Q{qi + 1}
                          </Badge>
                          <Badge variant="secondary" className="h-5 px-2 text-[11px]">
                            {QUESTION_TYPE_LABELS[q.type]}
                          </Badge>
                          <Badge
                            variant="outline"
                            className={cn(
                              "h-5 px-1.5 text-[10px]",
                              q.required ? "text-foreground" : "text-muted-foreground"
                            )}
                          >
                            {q.required ? "必答" : "选做"}
                          </Badge>
                        </div>
                        <CardTitle className="mt-2 text-[15px] leading-snug">{q.title}</CardTitle>
                        {q.description ? (
                          <CardDescription className="mt-1 leading-relaxed">{q.description}</CardDescription>
                        ) : null}
                      </div>
                      <div className="shrink-0 text-right text-xs text-muted-foreground">
                        <div>
                          已答 {q.answeredCount} / {stats.totals.responses}
                          {typeof q.answeredPercent === "number"
                            ? `（${q.answeredPercent.toFixed(0)}%）`
                            : ""}
                        </div>
                        {q.unansweredCount && q.unansweredCount > 0 ? (
                          <div className="mt-0.5 text-[11px] text-warning">
                            未作答 {q.unansweredCount} 份
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    {q.type === "single" || q.type === "multiple" ? (
                      <div className="flex flex-col gap-4">
                        {q.type === "single" ? (
                          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                            <DonutChart options={q.options || []} total={stats.totals.responses} />
                            <div className="flex flex-1 flex-col gap-2.5">
                              {(q.options || []).map((opt, oi) => (
                                <div
                                  key={opt.id}
                                  className="flex items-center justify-between gap-3 text-sm"
                                >
                                  <span className="flex min-w-0 items-center gap-2">
                                    <span
                                      className="size-2.5 shrink-0 rounded-full"
                                      style={{ backgroundColor: `var(--chart-${(oi % 5) + 1})` }}
                                    />
                                    <span className="min-w-0 break-words">
                                      {opt.label}
                                      {opt.allowInput ? (
                                        <Badge
                                          variant="outline"
                                          className="ml-1.5 h-4 px-1 align-middle text-[10px]"
                                        >
                                          可填写
                                        </Badge>
                                      ) : null}
                                    </span>
                                  </span>
                                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                    {opt.count} 票 · {opt.percentOfResponses.toFixed(1)}%
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-3">
                            {(q.options || []).map((opt, oi) => {
                              const width = Math.max(0, Math.min(100, opt.percentOfResponses))
                              return (
                                <div key={opt.id}>
                                  <div className="flex items-baseline justify-between gap-3 text-sm">
                                    <span className="min-w-0 break-words">
                                      {opt.label}
                                      {opt.allowInput ? (
                                        <Badge
                                          variant="outline"
                                          className="ml-1.5 h-4 px-1 align-middle text-[10px]"
                                        >
                                          可填写
                                        </Badge>
                                      ) : null}
                                    </span>
                                    <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                                      {opt.count} 票 · 占总答卷 {opt.percentOfResponses.toFixed(1)}%
                                      {q.answeredCount > 0 && q.answeredCount !== stats.totals.responses
                                        ? ` · 占作答 ${opt.percentOfAnswered.toFixed(1)}%`
                                        : ""}
                                    </span>
                                  </div>
                                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-muted">
                                    <div
                                      className="h-full rounded-full transition-all duration-500 ease-out"
                                      style={{
                                        width: `${width}%`,
                                        backgroundColor: `var(--chart-${(oi % 5) + 1})`,
                                      }}
                                    />
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                        )}
                        {hasOtherInput ? (
                          <div className="border-t border-border/60 pt-3">
                            <div className="mb-2 text-xs font-medium text-muted-foreground">
                              “{otherLabel}”填写内容
                            </div>
                            <TextAnswersPanel
                              surveyId={surveyId}
                              questionId={q.id}
                              refreshTick={tick}
                            />
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <TextAnswersPanel
                        surveyId={surveyId}
                        questionId={q.id}
                        refreshTick={tick}
                      />
                    )}
                  </CardContent>
                </Card>
              )
            })
          )}
        </TabsContent>

        <TabsContent id="responses" className="mt-3">
          <ResponsesPanel
            surveyId={surveyId}
            isAdmin={isAdmin}
            refreshTick={tick}
            onChanged={handleChanged}
          />
        </TabsContent>
      </Tabs>

      {canEditSettings && settingsOpen ? (
        <SettingsDialog
          survey={survey}
          surveyId={surveyId}
          onClose={() => setSettingsOpen(false)}
          onSaved={() => void fetchStats(true)}
        />
      ) : null}

      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="结束这份问卷？"
        description="结束后填写者将无法再提交答卷，此操作无法在后台撤销（只能通过调整截止时间/份数自动结束的问卷重新开放）。"
        confirmLabel="结束问卷"
        variant="destructive"
        onConfirm={handleClose}
      />
      {voteLinkDialog}
    </div>
  )
}
