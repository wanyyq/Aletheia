import * as React from "react"
import { ChevronLeft, ChevronRight, CircleAlert, Eye, Trash2 } from "lucide-react"
import { ConfirmDialog } from "@/components/confirm-dialog"
import { useToast } from "@/components/toast"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { api, type ResponseDetail, type ResponsePage } from "@/lib/api"
import { QUESTION_TYPE_LABELS, formatDateTime, formatDuration } from "@/lib/format"

interface ResponsesPanelProps {
  surveyId: number
  isAdmin: boolean
  refreshTick: number
  onChanged: () => void
}

const PAGE_SIZE = 20

export function ResponsesPanel({
  surveyId,
  isAdmin,
  refreshTick,
  onChanged,
}: ResponsesPanelProps) {
  const { toast } = useToast()
  const [page, setPage] = React.useState(1)
  const [data, setData] = React.useState<ResponsePage | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")
  const [retryTick, setRetryTick] = React.useState(0)

  const [viewId, setViewId] = React.useState<number | null>(null)
  const [detail, setDetail] = React.useState<ResponseDetail | null>(null)
  const [detailLoading, setDetailLoading] = React.useState(false)
  const [detailError, setDetailError] = React.useState("")
  const [deleteId, setDeleteId] = React.useState<number | null>(null)

  React.useEffect(() => {
    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (cancelled) return
      setLoading(true)
      setError("")
      try {
        const res = await api.getResponses(surveyId, page, PAGE_SIZE)
        if (!cancelled) setData(res)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载答卷列表失败")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [surveyId, page, refreshTick, retryTick])

  React.useEffect(() => {
    if (viewId === null) return undefined
    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (cancelled) return
      setDetailLoading(true)
      setDetailError("")
      setDetail(null)
      try {
        const res = await api.getResponse(surveyId, viewId)
        if (!cancelled) setDetail(res)
      } catch (err) {
        if (!cancelled) setDetailError(err instanceof Error ? err.message : "加载答卷详情失败")
      } finally {
        if (!cancelled) setDetailLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [surveyId, viewId])

  const handleDelete = async () => {
    if (deleteId === null) return
    try {
      await api.deleteResponse(surveyId, deleteId)
      toast("答卷已删除", "success")
      setDeleteId(null)
      if (data && data.items.length === 1 && page > 1) {
        setPage((p) => p - 1)
      }
      onChanged()
    } catch (err) {
      toast(err instanceof Error ? err.message : "删除答卷失败", "error")
    }
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1

  return (
    <div className="flex flex-col gap-4">
      {error ? (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <span className="flex items-center gap-2">
            <CircleAlert className="size-4 shrink-0" />
            {error}
          </span>
          <Button variant="outline" size="sm" onPress={() => setRetryTick((t) => t + 1)}>
            重试
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="fd-surface rounded-lg p-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center gap-4 border-b border-border/40 py-3 last:border-0">
              <Skeleton className="h-4 w-12" />
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-4 w-16" />
              <Skeleton className="ml-auto h-7 w-16" />
            </div>
          ))}
        </div>
      ) : data && data.items.length === 0 ? (
        <div className="fd-surface-soft rounded-lg px-6 py-10 text-center text-sm text-muted-foreground">
          还没有收到答卷
        </div>
      ) : data ? (
        <div className="fd-surface overflow-hidden rounded-lg">
          <Table aria-label="答卷列表">
            <TableHeader>
              <TableHead isRowHeader className="w-20">
                编号
              </TableHead>
              <TableHead>提交时间</TableHead>
              <TableHead className="w-28">用时</TableHead>
              <TableHead className="w-24 text-right">操作</TableHead>
            </TableHeader>
            <TableBody>
              {data.items.map((item) => (
                <TableRow key={item.id} id={String(item.id)}>
                  <TableCell className="font-mono text-xs text-muted-foreground">
                    #{item.id}
                  </TableCell>
                  <TableCell>{formatDateTime(item.createdAt)}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDuration(item.durationMs)}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="ghost"
                      size="xs"
                      onPress={() => setViewId(item.id)}
                      aria-label={`查看答卷 ${item.id}`}
                    >
                      <Eye className="size-3.5" />
                      查看
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : null}

      {data && data.total > PAGE_SIZE ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            共 {data.total} 份 · 第 {page} / {totalPages} 页
          </span>
          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="xs"
              onPress={() => setPage((p) => Math.max(1, p - 1))}
              isDisabled={page <= 1 || loading}
            >
              <ChevronLeft className="size-3.5" />
              上一页
            </Button>
            <Button
              variant="outline"
              size="xs"
              onPress={() => setPage((p) => Math.min(totalPages, p + 1))}
              isDisabled={page >= totalPages || loading}
            >
              下一页
              <ChevronRight className="size-3.5" />
            </Button>
          </div>
        </div>
      ) : null}

      <Dialog
        isOpen={viewId !== null}
        onOpenChange={(open) => {
          if (!open) setViewId(null)
        }}
        className="sm:max-w-2xl"
      >
        <DialogHeader>
          <DialogTitle>
            {viewId !== null ? `答卷 #${viewId}` : "答卷详情"}
          </DialogTitle>
          <DialogDescription>
            {detail
              ? `提交于 ${formatDateTime(detail.response.createdAt)} · 用时 ${formatDuration(detail.response.durationMs)}`
              : "正在读取答卷内容"}
          </DialogDescription>
        </DialogHeader>

        <div className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto pr-1">
          {detailLoading ? (
            <div className="flex flex-col gap-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="fd-surface-soft rounded-lg p-4">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="mt-3 h-4 w-3/4" />
                </div>
              ))}
            </div>
          ) : detailError ? (
            <div className="rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              {detailError}
            </div>
          ) : detail ? (
            detail.response.answers.map((answer, index) => (
              <div key={answer.questionId} className="fd-surface-soft rounded-lg px-4 py-3.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="text-sm font-medium">
                    Q{index + 1} · {answer.title}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline" className="h-5 px-1.5 text-[10px]">
                      {QUESTION_TYPE_LABELS[answer.type]}
                    </Badge>
                    {!answer.answered ? (
                      <Badge variant="outline" className="h-5 px-1.5 text-[10px] text-muted-foreground">
                        未作答
                      </Badge>
                    ) : null}
                  </div>
                </div>
                <div className="mt-2.5 text-sm">
                  {answer.type === "single" || answer.type === "multiple" ? (
                    answer.labels.length > 0 ? (
                      <div className="flex flex-col gap-2">
                        <div className="flex flex-wrap gap-1.5">
                          {answer.labels.map((label, i) => (
                            <span
                              key={`${label}-${i}`}
                              className="rounded-md border border-border/60 bg-background px-2 py-1 text-[13px]"
                            >
                              {label}
                            </span>
                          ))}
                        </div>
                        {answer.text ? (
                          <div className="rounded-md border border-border/60 bg-background px-2.5 py-2 text-[13px]">
                            <span className="text-muted-foreground">其他内容：</span>
                            {answer.text}
                          </div>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-muted-foreground">未作答</span>
                    )
                  ) : answer.text ? (
                    <p className="leading-relaxed break-words whitespace-pre-wrap">{answer.text}</p>
                  ) : (
                    <span className="text-muted-foreground">未作答</span>
                  )}
                </div>
              </div>
            ))
          ) : null}
        </div>

        {isAdmin && detail ? (
          <div className="flex items-center justify-between gap-2 border-t border-border/60 pt-4">
            <span className="text-xs text-muted-foreground">
              删除答卷后将释放该设备的投票名额。
            </span>
            <Button
              variant="destructive"
              size="sm"
              onPress={() => {
                const id = detail.response.id
                setViewId(null)
                setDeleteId(id)
              }}
            >
              <Trash2 className="size-3.5" />
              删除答卷
            </Button>
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteId(null)
        }}
        title={deleteId !== null ? `删除答卷 #${deleteId}？` : "删除答卷？"}
        description="删除后该份答卷无法恢复，统计数据将同步减少。"
        confirmLabel="删除答卷"
        variant="destructive"
        onConfirm={handleDelete}
      />
    </div>
  )
}
