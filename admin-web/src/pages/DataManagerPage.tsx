import * as React from "react"
import { useNavigate } from "react-router-dom"
import {
  Archive,
  BarChart3,
  CircleAlert,
  Database,
  Download,
  FileText,
  FolderOpen,
  HardDrive,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { ResponsesPanel } from "@/components/responses-panel"
import { StatusBadge } from "@/components/status-badge"
import { useToast } from "@/components/toast"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { api, type BackupFile, type DataOverview, type DataSurveyRow } from "@/lib/api"
import { formatDateTime } from "@/lib/format"

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}

export function DataManagerPage() {
  const navigate = useNavigate()
  const { toast } = useToast()

  const [overview, setOverview] = React.useState<DataOverview | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [refreshing, setRefreshing] = React.useState(false)
  const [error, setError] = React.useState("")
  const [tab, setTab] = React.useState("viewer")
  const [tick, setTick] = React.useState(0)

  const [selectedSurveyId, setSelectedSurveyId] = React.useState<number | null>(null)
  const [exportSurveyId, setExportSurveyId] = React.useState<number | null>(null)
  const [clearTarget, setClearTarget] = React.useState<DataSurveyRow | null>(null)

  const [backingUp, setBackingUp] = React.useState(false)
  const [snapshotBusy, setSnapshotBusy] = React.useState(false)
  const [downloadingBackup, setDownloadingBackup] = React.useState<string | null>(null)
  const [deleteBackupTarget, setDeleteBackupTarget] = React.useState<BackupFile | null>(null)

  const [exportAllBusy, setExportAllBusy] = React.useState(false)
  const [exportSurveyBusy, setExportSurveyBusy] = React.useState<"csv" | "json" | null>(null)

  const applyOverview = React.useCallback((data: DataOverview) => {
    setOverview(data)
    setSelectedSurveyId((prev) => {
      if (prev !== null && data.surveys.some((s) => s.id === prev)) return prev
      const withVotes = data.surveys.find((s) => s.voteCount > 0)
      return (withVotes || data.surveys[0])?.id ?? null
    })
    setExportSurveyId((prev) => {
      if (prev !== null && data.surveys.some((s) => s.id === prev)) return prev
      return data.surveys[0]?.id ?? null
    })
  }, [])

  React.useEffect(() => {
    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (cancelled) return
      setLoading(true)
      setError("")
      try {
        const data = await api.getDataOverview()
        if (!cancelled) applyOverview(data)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载数据概览失败")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [applyOverview])

  const load = React.useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      else setRefreshing(true)
      setError("")
      try {
        const data = await api.getDataOverview()
        applyOverview(data)
      } catch (err) {
        const message = err instanceof Error ? err.message : "加载数据概览失败"
        if (silent) toast(message, "error")
        else setError(message)
      } finally {
        setLoading(false)
        setRefreshing(false)
      }
    },
    [applyOverview, toast]
  )

  const refreshAll = async () => {
    setRefreshing(true)
    try {
      const data = await api.getDataOverview()
      applyOverview(data)
      setTick((t) => t + 1)
    } catch (err) {
      toast(err instanceof Error ? err.message : "刷新失败", "error")
    } finally {
      setRefreshing(false)
    }
  }

  const handleCreateBackup = async () => {
    if (backingUp) return
    setBackingUp(true)
    try {
      const res = await api.createBackup()
      toast(`备份已创建：${res.backup.name}`, "success")
      await load(true)
    } catch (err) {
      toast(err instanceof Error ? err.message : "备份失败", "error")
    } finally {
      setBackingUp(false)
    }
  }

  const handleDownloadSnapshot = async () => {
    if (snapshotBusy) return
    setSnapshotBusy(true)
    try {
      const res = await api.createBackup()
      await api.downloadBackup(res.backup.name)
      toast("数据库快照已下载", "success")
      await load(true)
    } catch (err) {
      toast(err instanceof Error ? err.message : "下载数据库快照失败", "error")
    } finally {
      setSnapshotBusy(false)
    }
  }

  const handleDownloadBackup = async (backup: BackupFile) => {
    if (downloadingBackup !== null) return
    setDownloadingBackup(backup.name)
    try {
      await api.downloadBackup(backup.name)
      toast("备份文件已下载", "success")
    } catch (err) {
      toast(err instanceof Error ? err.message : "下载备份失败", "error")
    } finally {
      setDownloadingBackup(null)
    }
  }

  const handleDeleteBackup = async () => {
    if (!deleteBackupTarget) return
    try {
      await api.deleteBackup(deleteBackupTarget.name)
      toast("备份已删除", "success")
      setDeleteBackupTarget(null)
      await load(true)
    } catch (err) {
      toast(err instanceof Error ? err.message : "删除备份失败", "error")
    }
  }

  const handleExportAll = async () => {
    if (exportAllBusy) return
    setExportAllBusy(true)
    try {
      await api.exportAllData()
      toast("全量数据已导出", "success")
    } catch (err) {
      toast(err instanceof Error ? err.message : "全量导出失败", "error")
    } finally {
      setExportAllBusy(false)
    }
  }

  const handleExportSurvey = async (format: "csv" | "json") => {
    if (exportSurveyId === null || exportSurveyBusy !== null) return
    setExportSurveyBusy(format)
    try {
      await api.exportSurvey(exportSurveyId, format)
      toast(`已导出 ${format.toUpperCase()} 文件`, "success")
    } catch (err) {
      toast(err instanceof Error ? err.message : "导出失败", "error")
    } finally {
      setExportSurveyBusy(null)
    }
  }

  const handleClearResponses = async () => {
    if (!clearTarget) return
    try {
      const res = await api.clearSurveyResponses(clearTarget.id)
      toast(`已清空 ${res.deleted} 份答卷`, "success")
      setClearTarget(null)
      setTick((t) => t + 1)
      await load(true)
    } catch (err) {
      toast(err instanceof Error ? err.message : "清空答卷失败", "error")
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <div>
          <Skeleton className="h-8 w-56" />
          <Skeleton className="mt-2 h-4 w-80" />
        </div>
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

  if (error || !overview) {
    return (
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-4 text-sm text-destructive">
          <span className="flex items-center gap-2">
            <CircleAlert className="size-4 shrink-0" />
            {error || "加载数据管理失败"}
          </span>
          <Button variant="outline" size="sm" onPress={() => void load()}>
            重试
          </Button>
        </div>
      </div>
    )
  }

  const { database, backups, surveys } = overview
  const selectedSurvey = surveys.find((s) => s.id === selectedSurveyId) || null
  const exportSurvey = surveys.find((s) => s.id === exportSurveyId) || null
  const totalVotes = surveys.reduce((sum, s) => sum + s.voteCount, 0)

  const summaryCards = [
    {
      label: "问卷数量",
      value: String(database.counts.surveys),
      sub: `${database.counts.questions} 道题 · ${database.counts.options} 个选项`,
      icon: Database,
    },
    {
      label: "答卷总数",
      value: String(totalVotes),
      sub: `${database.counts.answers} 条答案记录`,
      icon: FileText,
    },
    {
      label: "数据库大小",
      value: formatBytes(database.sizeBytes + database.walSizeBytes),
      sub: database.walSizeBytes > 0 ? `含 WAL ${formatBytes(database.walSizeBytes)}` : "SQLite 单文件",
      icon: HardDrive,
    },
    {
      label: "服务器备份",
      value: String(backups.length),
      sub: backups.length > 0 ? `最近 ${formatDateTime(backups[0].createdAt)}` : "暂无备份",
      icon: Archive,
    },
  ]

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 font-heading text-2xl font-semibold tracking-tight">
            <Database className="size-6 text-primary" />
            数据管理
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            查看服务器数据、创建与下载备份、导出全部或单份问卷数据
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onPress={() => void refreshAll()}
          isDisabled={refreshing || loading}
        >
          {refreshing ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
          刷新
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {summaryCards.map((card) => (
          <div key={card.label} className="fd-surface rounded-lg px-4 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-muted-foreground">{card.label}</span>
              <card.icon className="size-4 text-muted-foreground/70" />
            </div>
            <div className="mt-2 font-heading text-xl font-semibold tracking-tight tabular-nums sm:text-2xl">
              {card.value}
            </div>
            <div className="mt-1 text-[11px] text-muted-foreground">{card.sub}</div>
          </div>
        ))}
      </div>

      <Tabs selectedKey={tab} onSelectionChange={(key) => setTab(String(key))}>
        <TabsList>
          <TabsTrigger id="viewer">数据查看器</TabsTrigger>
          <TabsTrigger id="backups">备份与下载</TabsTrigger>
          <TabsTrigger id="exporter">导出器</TabsTrigger>
        </TabsList>

        <TabsContent id="viewer" className="mt-3 flex flex-col gap-4">
          {surveys.length === 0 ? (
            <div className="fd-surface flex flex-col items-center justify-center rounded-xl px-6 py-12 text-center">
              <div className="flex size-12 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <Database className="size-5" />
              </div>
              <h2 className="mt-4 font-heading text-base font-semibold">暂无问卷数据</h2>
              <p className="mt-1 text-sm text-muted-foreground">创建一份问卷并收到答卷后，可在这里查看。</p>
            </div>
          ) : (
            <>
              <Card size="sm">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <FolderOpen className="size-4 text-primary" />
                    选择问卷查看答卷
                  </CardTitle>
                  <CardDescription>
                    查看该问卷的全部答卷、答题明细；管理员可直接删除单份答卷或清空全部答卷。
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <div className="flex flex-col gap-1.5">
                    <Select
                      aria-label="选择要查看的问卷"
                      className="w-full sm:max-w-md"
                      selectedKey={selectedSurveyId === null ? null : String(selectedSurveyId)}
                      onSelectionChange={(key) => {
                        if (key !== null) {
                          setSelectedSurveyId(Number(key))
                          setTick((t) => t + 1)
                        }
                      }}
                    >
                      <SelectTrigger size="sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {surveys.map((s) => (
                          <SelectItem key={s.id} id={String(s.id)} textValue={s.title}>
                            <span className="truncate">{s.title}</span>
                            <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
                              {s.voteCount} 份
                            </Badge>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {selectedSurvey ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 px-3.5 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium">{selectedSurvey.title}</span>
                          <StatusBadge
                            state={selectedSurvey.state}
                            closedReason={selectedSurvey.closedReason}
                          />
                          <Badge
                            variant="outline"
                            className="h-5 px-1.5 font-mono text-[10px] text-muted-foreground"
                          >
                            ID {selectedSurvey.publicId}
                          </Badge>
                        </div>
                        <div className="mt-1 text-xs text-muted-foreground">
                          {selectedSurvey.questionCount} 道题 · {selectedSurvey.voteCount} 份答卷 ·{" "}
                          {selectedSurvey.answerCount} 条答案
                          {selectedSurvey.lastAt
                            ? ` · 最近提交 ${formatDateTime(selectedSurvey.lastAt)}`
                            : ""}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onPress={() => navigate(`/surveys/${selectedSurvey.id}/stats`)}
                        >
                          <BarChart3 className="size-3.5" />
                          统计页
                        </Button>
                        <Button
                          variant="destructive"
                          size="sm"
                          onPress={() => setClearTarget(selectedSurvey)}
                          isDisabled={selectedSurvey.voteCount === 0}
                        >
                          <Trash2 className="size-3.5" />
                          清空答卷
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </CardContent>
              </Card>

              {selectedSurvey ? (
                <ResponsesPanel
                  key={selectedSurvey.id}
                  surveyId={selectedSurvey.id}
                  isAdmin
                  refreshTick={tick}
                  onChanged={() => {
                    setTick((t) => t + 1)
                    void load(true)
                  }}
                />
              ) : null}
            </>
          )}

          <div className="fd-surface-soft rounded-lg px-4 py-3 text-xs text-muted-foreground">
            <div className="font-medium text-foreground">服务器端修改器（仅本地 CLI）</div>
            <p className="mt-1 leading-relaxed">
              需要批量生成测试答卷或直接修改数据库时，在服务器 Server 目录执行
              <code className="mx-1 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                npm run data -- --help
              </code>
              （工具位于 tools/data-modifier.mjs，不通过 HTTP 暴露）。
            </p>
          </div>
        </TabsContent>

        <TabsContent id="backups" className="mt-3 flex flex-col gap-4">
          <Card size="sm">
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <ShieldCheck className="size-4 text-primary" />
                    数据库备份与快照
                  </CardTitle>
                  <CardDescription className="mt-1">
                    使用 SQLite 在线备份 API 生成一致性快照并校验完整性；备份保存在服务器
                    backups/ 目录，不会对外公开。
                  </CardDescription>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => void handleCreateBackup()}
                    isDisabled={backingUp || snapshotBusy}
                  >
                    {backingUp ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Plus className="size-3.5" />
                    )}
                    立即备份
                  </Button>
                  <Button
                    size="sm"
                    onPress={() => void handleDownloadSnapshot()}
                    isDisabled={backingUp || snapshotBusy}
                  >
                    {snapshotBusy ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Download className="size-3.5" />
                    )}
                    下载数据库快照
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-3 text-xs sm:grid-cols-3">
                <div className="fd-surface-soft rounded-lg px-3 py-2.5">
                  <div className="text-muted-foreground">数据库文件</div>
                  <div className="mt-1 font-mono break-all">{database.path}</div>
                </div>
                <div className="fd-surface-soft rounded-lg px-3 py-2.5">
                  <div className="text-muted-foreground">备份目录</div>
                  <div className="mt-1 font-mono break-all">{database.backupsDir}</div>
                </div>
                <div className="fd-surface-soft rounded-lg px-3 py-2.5">
                  <div className="text-muted-foreground">当前大小</div>
                  <div className="mt-1 tabular-nums">
                    {formatBytes(database.sizeBytes + database.walSizeBytes)}
                    {database.walSizeBytes > 0 ? `（WAL ${formatBytes(database.walSizeBytes)}）` : ""}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Archive className="size-4 text-primary" />
                备份文件
              </CardTitle>
              <CardDescription>
                共 {backups.length} 个备份。下载后为完整 SQLite 数据库快照，可离线查看或恢复。
              </CardDescription>
            </CardHeader>
            <CardContent>
              {backups.length === 0 ? (
                <div className="fd-surface-soft rounded-lg px-6 py-10 text-center text-sm text-muted-foreground">
                  暂无备份，点击“立即备份”创建第一个备份。
                </div>
              ) : (
                <div className="fd-surface overflow-hidden rounded-lg">
                  <Table aria-label="备份文件列表">
                    <TableHeader>
                      <TableHead isRowHeader>文件名</TableHead>
                      <TableHead className="w-24">大小</TableHead>
                      <TableHead className="w-40">创建时间</TableHead>
                      <TableHead className="w-36 text-right">操作</TableHead>
                    </TableHeader>
                    <TableBody>
                      {backups.map((backup) => (
                        <TableRow key={backup.name} id={backup.name}>
                          <TableCell className="font-mono text-xs break-all">
                            {backup.name}
                          </TableCell>
                          <TableCell className="text-muted-foreground tabular-nums">
                            {formatBytes(backup.size)}
                          </TableCell>
                          <TableCell className="text-muted-foreground">
                            {formatDateTime(backup.createdAt)}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1">
                              <Button
                                variant="ghost"
                                size="xs"
                                onPress={() => void handleDownloadBackup(backup)}
                                isDisabled={downloadingBackup !== null}
                                aria-label={`下载备份 ${backup.name}`}
                              >
                                {downloadingBackup === backup.name ? (
                                  <Loader2 className="size-3.5 animate-spin" />
                                ) : (
                                  <Download className="size-3.5" />
                                )}
                                下载
                              </Button>
                              <Button
                                variant="ghost"
                                size="xs"
                                className="text-muted-foreground hover:text-destructive"
                                onPress={() => setDeleteBackupTarget(backup)}
                                aria-label={`删除备份 ${backup.name}`}
                              >
                                <Trash2 className="size-3.5" />
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent id="exporter" className="mt-3 flex flex-col gap-4">
          <Card size="sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Database className="size-4 text-primary" />
                全量数据导出
              </CardTitle>
              <CardDescription>
                导出服务器上全部问卷的结构（题目、选项）与答卷答案（JSON，原始 ID），不包含密码哈希、会话令牌与验证记录。
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-muted-foreground">
                共 {database.counts.surveys} 份问卷 · {totalVotes} 份答卷 ·{" "}
                {database.counts.answers} 条答案 · 格式 aletheia-data-export v1
              </div>
              <Button
                size="sm"
                onPress={() => void handleExportAll()}
                isDisabled={exportAllBusy}
              >
                {exportAllBusy ? (
                  <Loader2 className="size-3.5 animate-spin" />
                ) : (
                  <Download className="size-3.5" />
                )}
                导出全部数据 JSON
              </Button>
            </CardContent>
          </Card>

          <Card size="sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="size-4 text-primary" />
                单份问卷导出
              </CardTitle>
              <CardDescription>
                CSV 含 BOM 且防公式注入，适合表格软件；JSON 适合程序处理。也可在统计页导出。
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {surveys.length === 0 ? (
                <div className="fd-surface-soft rounded-lg px-6 py-10 text-center text-sm text-muted-foreground">
                  暂无可导出的问卷。
                </div>
              ) : (
                <>
                  <Select
                    aria-label="选择要导出的问卷"
                    className="w-full sm:max-w-md"
                    selectedKey={exportSurveyId === null ? null : String(exportSurveyId)}
                    onSelectionChange={(key) => {
                      if (key !== null) setExportSurveyId(Number(key))
                    }}
                  >
                    <SelectTrigger size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {surveys.map((s) => (
                        <SelectItem key={s.id} id={String(s.id)} textValue={s.title}>
                          <span className="truncate">{s.title}</span>
                          <Badge variant="secondary" className="h-4 px-1.5 text-[10px] tabular-nums">
                            {s.voteCount} 份
                          </Badge>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {exportSurvey ? (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/60 bg-muted/20 px-3.5 py-3">
                      <div className="text-xs text-muted-foreground">
                        {exportSurvey.title} · {exportSurvey.questionCount} 道题 ·{" "}
                        {exportSurvey.voteCount} 份答卷 · ID {exportSurvey.publicId}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="sm"
                          onPress={() => void handleExportSurvey("csv")}
                          isDisabled={exportSurveyBusy !== null}
                        >
                          {exportSurveyBusy === "csv" ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Download className="size-3.5" />
                          )}
                          导出 CSV
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onPress={() => void handleExportSurvey("json")}
                          isDisabled={exportSurveyBusy !== null}
                        >
                          {exportSurveyBusy === "json" ? (
                            <Loader2 className="size-3.5 animate-spin" />
                          ) : (
                            <Download className="size-3.5" />
                          )}
                          导出 JSON
                        </Button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </CardContent>
          </Card>

          <div className="fd-surface-soft rounded-lg px-4 py-3 text-xs text-muted-foreground">
            <div className="font-medium text-foreground">数据表记录</div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5">
              <span>surveys {database.counts.surveys}</span>
              <span>questions {database.counts.questions}</span>
              <span>options {database.counts.options}</span>
              <span>votes {database.counts.votes}</span>
              <span>vote_answers {database.counts.answers}</span>
              <span>temp_accounts {database.counts.tempAccounts}</span>
              <span>admin_sessions {database.counts.sessions}</span>
              <span>challenges {database.counts.challenges}</span>
              <span>passes {database.counts.passes}</span>
            </div>
          </div>
        </TabsContent>
      </Tabs>

      <ConfirmDialog
        open={clearTarget !== null}
        onOpenChange={(open) => {
          if (!open) setClearTarget(null)
        }}
        title={clearTarget ? `清空「${clearTarget.title}」的全部答卷？` : "清空全部答卷？"}
        description={
          clearTarget
            ? `将永久删除该问卷的 ${clearTarget.voteCount} 份答卷及全部答案、验证记录，并重置答卷计数为 0。此操作无法恢复。`
            : undefined
        }
        confirmLabel="清空答卷"
        variant="destructive"
        onConfirm={handleClearResponses}
      />

      <ConfirmDialog
        open={deleteBackupTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteBackupTarget(null)
        }}
        title={deleteBackupTarget ? `删除备份 ${deleteBackupTarget.name}？` : "删除备份？"}
        description="删除后该备份文件无法恢复，但不会影响当前数据库。"
        confirmLabel="删除备份"
        variant="destructive"
        onConfirm={handleDeleteBackup}
      />
    </div>
  )
}
