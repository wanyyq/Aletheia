import * as React from "react"
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { api, type TextAnswerPage } from "@/lib/api"
import { formatDateTime } from "@/lib/format"

interface TextAnswersPanelProps {
  surveyId: number
  questionId: number
  refreshTick: number
}

const PAGE_SIZE = 10

export function TextAnswersPanel({ surveyId, questionId, refreshTick }: TextAnswersPanelProps) {
  const [search, setSearch] = React.useState("")
  const [debounced, setDebounced] = React.useState("")
  const [page, setPage] = React.useState(1)
  const [retryTick, setRetryTick] = React.useState(0)
  const [data, setData] = React.useState<TextAnswerPage | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState("")

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(search.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timer)
  }, [search])

  React.useEffect(() => {
    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (cancelled) return
      setLoading(true)
      setError("")
      try {
        const res = await api.getTextAnswers(surveyId, questionId, {
          page,
          pageSize: PAGE_SIZE,
          q: debounced || undefined,
        })
        if (!cancelled) setData(res)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "加载文本回答失败")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [surveyId, questionId, page, debounced, refreshTick, retryTick])

  const totalPages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="搜索文本回答"
            className="h-8 pr-8 pl-8 text-sm"
            value={search}
            maxLength={100}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索文本回答…"
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch("")}
              className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground"
              aria-label="清空搜索"
            >
              <X className="size-3.5" />
            </button>
          ) : null}
        </div>
        <span className="text-xs text-muted-foreground">
          {data ? `共 ${data.total} 条回答` : ""}
        </span>
      </div>

      {error ? (
        <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <span>{error}</span>
          <Button variant="outline" size="xs" onPress={() => setRetryTick((t) => t + 1)}>
            重试
          </Button>
        </div>
      ) : null}

      {loading ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2].map((i) => (
            <div key={i} className="fd-surface-soft rounded-md p-3">
              <Skeleton className="h-4 w-4/5" />
              <Skeleton className="mt-2 h-3 w-1/3" />
            </div>
          ))}
        </div>
      ) : data && data.items.length === 0 ? (
        <div className="fd-surface-soft rounded-md px-4 py-6 text-center text-xs text-muted-foreground">
          {debounced ? "没有匹配的回答" : "暂无文本回答"}
        </div>
      ) : data ? (
        <div className="flex flex-col gap-2">
          {data.items.map((item) => (
            <div key={item.voteId} className="fd-surface-soft rounded-md px-3.5 py-3">
              <p className="text-sm leading-relaxed break-words whitespace-pre-wrap">{item.text}</p>
              <div className="mt-1.5 text-[11px] text-muted-foreground">
                答卷 #{item.voteId} · {formatDateTime(item.createdAt)}
              </div>
            </div>
          ))}
        </div>
      ) : null}

      {data && data.total > PAGE_SIZE ? (
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">
            第 {page} / {totalPages} 页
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
    </div>
  )
}
