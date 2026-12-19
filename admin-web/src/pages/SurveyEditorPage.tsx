import * as React from "react"
import { useNavigate, useParams } from "react-router-dom"
import {
  AlignLeft,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  CircleAlert,
  Download,
  ListChecks,
  Loader2,
  Plus,
  Save,
  Send,
  ShieldAlert,
  TextCursorInput,
  Trash2,
  X,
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
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import {
  api,
  type QuestionType,
  type SurveyPayload,
  type SurveyState,
} from "@/lib/api"
import { QUESTION_TYPE_LABELS, parseLocalInput, toLocalInputValue } from "@/lib/format"
import { cn } from "@/lib/utils"

interface EditorOption {
  key: string
  label: string
  allowInput: boolean
}

interface EditorQuestion {
  key: string
  type: QuestionType
  title: string
  description: string
  required: boolean
  maxSelections: string
  placeholder: string
  options: EditorOption[]
}

let keyCounter = 0
function nextKey() {
  keyCounter += 1
  return `k_${Date.now().toString(36)}_${keyCounter}`
}

const TYPE_OPTIONS: { type: QuestionType; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { type: "single", label: "单选题", icon: CheckCircle2 },
  { type: "multiple", label: "多选题", icon: ListChecks },
  { type: "text", label: "填空题", icon: TextCursorInput },
  { type: "textarea", label: "问答题", icon: AlignLeft },
]

function blankQuestion(type: QuestionType): EditorQuestion {
  return {
    key: nextKey(),
    type,
    title: "",
    description: "",
    required: true,
    maxSelections: "",
    placeholder: "",
    options:
      type === "single" || type === "multiple"
        ? [
            { key: nextKey(), label: "", allowInput: false },
            { key: nextKey(), label: "", allowInput: false },
          ]
        : [],
  }
}

export function SurveyEditorPage() {
  const params = useParams()
  const routeId = params.id && /^\d+$/.test(params.id) ? Number(params.id) : null
  const navigate = useNavigate()
  const { toast } = useToast()

  const [surveyId, setSurveyId] = React.useState<number | null>(routeId)
  const [loadedFor, setLoadedFor] = React.useState<number | null>(null)
  const [loading, setLoading] = React.useState(routeId !== null)
  const [loadError, setLoadError] = React.useState("")
  const [surveyState, setSurveyState] = React.useState<SurveyState>("draft")
  const [responseCount, setResponseCount] = React.useState(0)
  const [exportingDraft, setExportingDraft] = React.useState(false)

  const [title, setTitle] = React.useState("")
  const [intro, setIntro] = React.useState("")
  const [outro, setOutro] = React.useState("")
  const [deadline, setDeadline] = React.useState("")
  const [maxResponses, setMaxResponses] = React.useState("")
  const [strictIp, setStrictIp] = React.useState(false)
  const [questions, setQuestions] = React.useState<EditorQuestion[]>([])

  const [dirty, setDirty] = React.useState(false)
  const [saving, setSaving] = React.useState(false)
  const [publishing, setPublishing] = React.useState(false)
  const [formErrors, setFormErrors] = React.useState<string[]>([])
  const [confirmPublish, setConfirmPublish] = React.useState(false)

  const resetNew = React.useCallback(() => {
    setSurveyId(null)
    setSurveyState("draft")
    setResponseCount(0)
    setTitle("")
    setIntro("")
    setOutro("")
    setDeadline("")
    setMaxResponses("")
    setStrictIp(false)
    setQuestions([])
    setDirty(false)
    setFormErrors([])
  }, [])

  React.useEffect(() => {
    let cancelled = false
    const run = async () => {
      await Promise.resolve()
      if (cancelled) return
      if (routeId === null) {
        setLoadedFor(null)
        resetNew()
        setLoadError("")
        setLoading(false)
        return
      }
      if (routeId === loadedFor) return
      setLoading(true)
      setLoadError("")
      try {
        const data = await api.getSurvey(routeId)
        if (cancelled) return
        setSurveyId(routeId)
        setLoadedFor(routeId)
        setSurveyState(data.survey.state)
        setResponseCount(data.survey.responseCount)
        setTitle(data.survey.title)
        setIntro(data.survey.intro)
        setOutro(data.survey.outro)
        setDeadline(toLocalInputValue(data.survey.deadlineAt))
        setMaxResponses(data.survey.maxResponses ? String(data.survey.maxResponses) : "")
        setStrictIp(data.survey.strictIp)
        setQuestions(
          data.questions.map((q) => ({
            key: nextKey(),
            type: q.type,
            title: q.title,
            description: q.description,
            required: q.required,
            maxSelections: q.maxSelections ? String(q.maxSelections) : "",
            placeholder: q.placeholder,
            options: q.options.map((o) => ({
              key: nextKey(),
              label: o.label,
              allowInput: o.allowInput === true,
            })),
          }))
        )
        setDirty(false)
        setFormErrors([])
      } catch (err) {
        if (!cancelled) setLoadError(err instanceof Error ? err.message : "加载问卷失败")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [routeId, loadedFor, resetNew])

  React.useEffect(() => {
    if (!dirty) return undefined
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", handler)
    return () => window.removeEventListener("beforeunload", handler)
  }, [dirty])

  const markDirty = () => setDirty(true)

  const patchQuestion = (index: number, patch: Partial<EditorQuestion>) => {
    setQuestions((prev) => prev.map((q, i) => (i === index ? { ...q, ...patch } : q)))
    markDirty()
  }

  const changeQuestionType = (index: number, type: QuestionType) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== index || q.type === type) return q
        if (type === "single" || type === "multiple") {
          const options =
            q.options.length >= 2
              ? q.options
              : [
                  { key: nextKey(), label: "", allowInput: false },
                  { key: nextKey(), label: "", allowInput: false },
                ]
          return {
            ...q,
            type,
            options,
            maxSelections: type === "multiple" ? q.maxSelections : "",
          }
        }
        return { ...q, type, options: [], maxSelections: "" }
      })
    )
    markDirty()
  }

  const addQuestion = (type: QuestionType) => {
    setQuestions((prev) => [...prev, blankQuestion(type)])
    markDirty()
  }

  const removeQuestion = (index: number) => {
    setQuestions((prev) => prev.filter((_, i) => i !== index))
    markDirty()
  }

  const moveQuestion = (index: number, dir: -1 | 1) => {
    setQuestions((prev) => {
      const target = index + dir
      if (target < 0 || target >= prev.length) return prev
      const next = [...prev]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
    markDirty()
  }

  const addOption = (index: number) => {
    setQuestions((prev) =>
      prev.map((q, i) =>
        i === index
          ? { ...q, options: [...q.options, { key: nextKey(), label: "", allowInput: false }] }
          : q
      )
    )
    markDirty()
  }

  const toggleOtherOption = (index: number, optionKey: string) => {
    setQuestions((prev) =>
      prev.map((q, i) =>
        i === index
          ? {
              ...q,
              options: q.options.map((o) => ({
                ...o,
                allowInput: o.key === optionKey ? !o.allowInput : false,
              })),
            }
          : q
      )
    )
    markDirty()
  }

  const updateOption = (index: number, optionKey: string, label: string) => {
    setQuestions((prev) =>
      prev.map((q, i) =>
        i === index
          ? {
              ...q,
              options: q.options.map((o) => (o.key === optionKey ? { ...o, label } : o)),
            }
          : q
      )
    )
    markDirty()
  }

  const removeOption = (index: number, optionKey: string) => {
    setQuestions((prev) =>
      prev.map((q, i) =>
        i === index && q.options.length > 2
          ? { ...q, options: q.options.filter((o) => o.key !== optionKey) }
          : q
      )
    )
    markDirty()
  }

  const buildPayload = React.useCallback(
    (forPublish: boolean): { payload?: SurveyPayload; errors: string[] } => {
      const errors: string[] = []
      const titleTrim = title.trim()
      if (!titleTrim) errors.push("请填写问卷标题")
      else if (titleTrim.length > 150) errors.push("问卷标题不能超过 150 个字符")
      if (intro.length > 4000) errors.push("引导语不能超过 4000 个字符")
      if (outro.length > 4000) errors.push("结束语不能超过 4000 个字符")

      let deadlineAt: number | null = null
      if (deadline.trim()) {
        deadlineAt = parseLocalInput(deadline.trim())
        if (deadlineAt === null) errors.push("截止时间格式不正确")
        else if (forPublish && deadlineAt <= Date.now()) errors.push("截止时间必须晚于当前时间")
      }

      let maxResponsesNum: number | null = null
      if (maxResponses.trim()) {
        if (!/^\d+$/.test(maxResponses.trim())) {
          errors.push("最大份数必须是正整数")
        } else {
          maxResponsesNum = Number(maxResponses.trim())
          if (maxResponsesNum < 1 || maxResponsesNum > 10_000_000) {
            errors.push("最大份数必须在 1 到 10000000 之间")
          }
        }
      }

      if (forPublish && questions.length === 0) errors.push("至少需要添加一道题目才能发布")
      if (questions.length > 50) errors.push("题目数量不能超过 50 道")

      const payloadQuestions: SurveyPayload["questions"] = []
      questions.forEach((q, qi) => {
        const n = `第 ${qi + 1} 题`
        const qTitle = q.title.trim()
        if (!qTitle) errors.push(`${n}：请填写题干`)
        else if (qTitle.length > 300) errors.push(`${n}：题干不能超过 300 个字符`)
        if (q.description.length > 1000) errors.push(`${n}：说明不能超过 1000 个字符`)
        if (q.placeholder.length > 200) errors.push(`${n}：占位提示不能超过 200 个字符`)

        let optionLabels: string[] = []
        let maxSelectionsNum: number | null = null
        let otherOptionIndex: number | null = null
        if (q.type === "single" || q.type === "multiple") {
          optionLabels = q.options.map((o) => o.label.trim())
          const allowIndexes = q.options
            .map((o, oi) => (o.allowInput ? oi : -1))
            .filter((oi) => oi >= 0)
          if (allowIndexes.length > 1) {
            errors.push(`${n}：最多只能设置一个可填写的“其他”选项`)
          } else if (allowIndexes.length === 1) {
            otherOptionIndex = allowIndexes[0]
          }
          if (optionLabels.length < 2 || optionLabels.length > 20) {
            errors.push(`${n}：选项数量必须在 2 到 20 之间`)
          }
          const seen = new Set<string>()
          optionLabels.forEach((label, oi) => {
            if (!label) errors.push(`${n}：第 ${oi + 1} 个选项不能为空`)
            else if (label.length > 200) errors.push(`${n}：第 ${oi + 1} 个选项不能超过 200 个字符`)
            else if (seen.has(label)) errors.push(`${n}：选项内容不能重复（${label}）`)
            seen.add(label)
          })
          if (q.type === "multiple" && q.maxSelections.trim()) {
            if (!/^\d+$/.test(q.maxSelections.trim())) {
              errors.push(`${n}：最多可选数必须是整数`)
            } else {
              maxSelectionsNum = Number(q.maxSelections.trim())
              if (
                maxSelectionsNum < 2 ||
                (optionLabels.length >= 2 && maxSelectionsNum > optionLabels.length)
              ) {
                errors.push(`${n}：最多可选数必须在 2 到选项数量之间`)
              }
            }
          }
        }

        payloadQuestions.push({
          type: q.type,
          title: qTitle,
          description: q.description.trim(),
          required: q.required,
          maxSelections: maxSelectionsNum,
          placeholder: q.placeholder.trim(),
          options: optionLabels,
          otherOptionIndex,
        })
      })

      if (errors.length > 0) return { errors }
      return {
        errors: [],
        payload: {
          title: titleTrim,
          intro: intro.trim(),
          outro: outro.trim(),
          deadlineAt,
          maxResponses: maxResponsesNum,
          strictIp,
          questions: payloadQuestions,
        },
      }
    },
    [title, intro, outro, deadline, maxResponses, strictIp, questions]
  )

  const showErrors = (errors: string[]) => {
    setFormErrors(errors)
    if (errors.length > 0) {
      toast(errors.length === 1 ? errors[0] : `表单有 ${errors.length} 项需要修正`, "error")
      window.scrollTo({ top: 0, behavior: "smooth" })
    }
  }

  const saveDraft = async (): Promise<number | null> => {
    if (saving || publishing) return null
    const { payload, errors } = buildPayload(false)
    if (!payload) {
      showErrors(errors)
      return null
    }
    setFormErrors([])
    setSaving(true)
    try {
      if (surveyId === null) {
        const res = await api.createSurvey(payload)
        const newId = res.survey.id
        setSurveyId(newId)
        setLoadedFor(newId)
        setSurveyState(res.survey.state)
        setDirty(false)
        navigate(`/surveys/${newId}/edit`, { replace: true })
        toast("草稿已创建并保存", "success")
        return newId
      }
      const res = await api.updateSurvey(surveyId, payload)
      setSurveyState(res.survey.state)
      setDirty(false)
      toast("草稿已保存", "success")
      return surveyId
    } catch (err) {
      showErrors([err instanceof Error ? err.message : "保存失败"])
      return null
    } finally {
      setSaving(false)
    }
  }

  const requestPublish = () => {
    const { payload, errors } = buildPayload(true)
    if (!payload) {
      showErrors(errors)
      return
    }
    setFormErrors([])
    setConfirmPublish(true)
  }

  const doPublish = async () => {
    const { payload, errors } = buildPayload(true)
    if (!payload) {
      setConfirmPublish(false)
      showErrors(errors)
      return
    }
    setPublishing(true)
    try {
      if (surveyId !== null && surveyState !== "draft") {
        const res = await api.republishSurvey(surveyId, payload, true)
        setDirty(false)
        setSurveyState(res.survey.state)
        setResponseCount(res.survey.responseCount)
        toast("问卷已重新发布，答卷已重置", "success")
        navigate(`/surveys/${surveyId}/stats`, { replace: true })
        return
      }
      let targetId = surveyId
      if (targetId === null) {
        const res = await api.createSurvey(payload)
        targetId = res.survey.id
        setSurveyId(targetId)
        setLoadedFor(targetId)
      } else {
        await api.updateSurvey(targetId, payload)
      }
      await api.publishSurvey(targetId)
      setDirty(false)
      toast("问卷已发布", "success")
      navigate(`/surveys/${targetId}/stats`, { replace: true })
    } catch (err) {
      setConfirmPublish(false)
      showErrors([err instanceof Error ? err.message : "发布失败"])
    } finally {
      setPublishing(false)
    }
  }

  const handleExportDraft = async () => {
    if (surveyId === null || exportingDraft) return
    setExportingDraft(true)
    try {
      await api.exportDraft(surveyId)
      toast(dirty ? "已导出上次保存的草稿（未保存修改不包含）" : "草稿 JSON 已导出", "success")
    } catch (err) {
      toast(err instanceof Error ? err.message : "导出失败", "error")
    } finally {
      setExportingDraft(false)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-5">
        <div className="flex items-center justify-between">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-9 w-40" />
        </div>
        <div className="fd-surface rounded-lg p-6">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="mt-4 h-9 w-full" />
          <Skeleton className="mt-4 h-24 w-full" />
        </div>
        <div className="fd-surface rounded-lg p-6">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="mt-4 h-9 w-full" />
        </div>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="flex flex-col gap-4">
        <Button variant="ghost" size="sm" className="w-fit" onPress={() => navigate("/")}>
          <ArrowLeft className="size-4" />
          返回问卷列表
        </Button>
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-4 text-sm text-destructive"
        >
          <span className="flex items-center gap-2">
            <CircleAlert className="size-4 shrink-0" />
            {loadError}
          </span>
          <Button variant="outline" size="sm" onPress={() => window.location.reload()}>
            重试
          </Button>
        </div>
      </div>
    )
  }

  const isRepublish = surveyId !== null && surveyState !== "draft"

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" onPress={() => navigate("/")} aria-label="返回问卷列表">
            <ArrowLeft className="size-4" />
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-heading text-xl font-semibold tracking-tight">
                {surveyId === null
                  ? "新建问卷"
                  : isRepublish
                    ? "编辑问卷（重新发布后生效）"
                    : "编辑问卷草稿"}
              </h1>
              {isRepublish ? <StatusBadge state={surveyState} /> : null}
              {dirty ? (
                <Badge variant="outline" className="h-5 border-warning/30 bg-warning/10 px-1.5 text-[10px] text-warning">
                  未保存的修改
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {isRepublish
                ? "修改后点击“重新发布”才生效；重新发布将清空已有答卷并重新开放该问卷。"
                : "保存草稿后可继续修改；发布后也可再次编辑并重新发布，但会清空已有答卷。"}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {isRepublish ? (
            <>
              <Button variant="outline" size="sm" onPress={() => navigate("/")}>
                返回列表
              </Button>
              <Button size="sm" onPress={requestPublish} isDisabled={saving || publishing}>
                {publishing ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                重新发布
              </Button>
            </>
          ) : (
            <>
              {surveyId !== null ? (
                <Button
                  variant="outline"
                  size="sm"
                  onPress={() => void handleExportDraft()}
                  isDisabled={saving || publishing || exportingDraft}
                >
                  {exportingDraft ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <Download className="size-4" />
                  )}
                  导出 JSON
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                onPress={() => void saveDraft()}
                isDisabled={saving || publishing}
              >
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                保存草稿
              </Button>
              <Button
                size="sm"
                onPress={requestPublish}
                isDisabled={saving || publishing}
              >
                {publishing ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                发布问卷
              </Button>
            </>
          )}
        </div>
      </div>

      {formErrors.length > 0 ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/25 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <div className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0" />
            <div>
              <div className="font-medium">请修正以下问题：</div>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[13px] leading-relaxed">
                {formErrors.slice(0, 8).map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
                {formErrors.length > 8 ? <li>…另有 {formErrors.length - 8} 项</li> : null}
              </ul>
            </div>
          </div>
        </div>
      ) : null}

      <Card size="sm">
        <CardHeader>
          <CardTitle>基本信息</CardTitle>
          <CardDescription>填写者打开问卷后首先看到的内容。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label htmlFor="survey-title">问卷标题</Label>
              <span className="text-[11px] text-muted-foreground">{title.length}/150</span>
            </div>
            <Input
              id="survey-title"
              maxLength={150}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                markDirty()
              }}
              placeholder="例如：2026 春季学期课程反馈调查"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="survey-intro">引导语</Label>
            <Textarea
              id="survey-intro"
              rows={4}
              maxLength={4000}
              value={intro}
              onChange={(e) => {
                setIntro(e.target.value)
                markDirty()
              }}
              placeholder="向填写者说明调查目的、匿名性、预计耗时等。支持换行。"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="survey-outro">结束语</Label>
            <Textarea
              id="survey-outro"
              rows={3}
              maxLength={4000}
              value={outro}
              onChange={(e) => {
                setOutro(e.target.value)
                markDirty()
              }}
              placeholder="提交成功后展示给填写者的感谢语。"
            />
          </div>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <CardTitle>结束条件</CardTitle>
          <CardDescription>满足任一条件后问卷将自动停止接收答卷。</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="survey-deadline">截止时间（可选）</Label>
              <div className="flex items-center gap-2">
                <Input
                  id="survey-deadline"
                  type="datetime-local"
                  value={deadline}
                  onChange={(e) => {
                    setDeadline(e.target.value)
                    markDirty()
                  }}
                />
                {deadline ? (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onPress={() => {
                      setDeadline("")
                      markDirty()
                    }}
                    aria-label="清除截止时间"
                  >
                    <X className="size-4" />
                  </Button>
                ) : null}
              </div>
              <p className="text-[11px] text-muted-foreground">按当前浏览器所在时区填写，留空表示不限制时间。</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="survey-max">最大份数（可选）</Label>
              <Input
                id="survey-max"
                type="number"
                min={1}
                max={10_000_000}
                inputMode="numeric"
                value={maxResponses}
                onChange={(e) => {
                  setMaxResponses(e.target.value)
                  markDirty()
                }}
                placeholder="留空表示不限份数"
              />
              <p className="text-[11px] text-muted-foreground">达到份数上限后自动停止接收新答卷。</p>
            </div>
          </div>
          <div className="flex items-start justify-between gap-4 rounded-lg border border-border/60 bg-muted/30 px-4 py-3">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
              <div>
                <div className="text-sm font-medium">严格 IP 去重</div>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  默认同一浏览器设备只能提交一次。开启后同一 IP 也只能提交一次，适合小范围调查；
                  校园网 / 公司 NAT 下多个用户共享出口 IP，开启可能导致其他同学无法提交。
                </p>
              </div>
            </div>
            <Switch
              size="sm"
              isSelected={strictIp}
              onChange={(v) => {
                setStrictIp(v)
                markDirty()
              }}
              aria-label="严格 IP 去重"
            />
          </div>
        </CardContent>
      </Card>

      <Card size="sm">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>题目</CardTitle>
              <CardDescription className="mt-1">共 {questions.length} 道题，最多 50 道。</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {TYPE_OPTIONS.map((opt) => (
                <Button
                  key={opt.type}
                  variant="outline"
                  size="sm"
                  onPress={() => addQuestion(opt.type)}
                  isDisabled={questions.length >= 50}
                >
                  <Plus className="size-3.5" />
                  {opt.label}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {questions.length === 0 ? (
            <div className="fd-surface-soft flex flex-col items-center justify-center rounded-lg px-6 py-10 text-center">
              <div className="flex size-10 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <ListChecks className="size-5" />
              </div>
              <p className="mt-3 text-sm font-medium">还没有题目</p>
              <p className="mt-1 text-xs text-muted-foreground">
                使用右上角按钮添加单选题、多选题、填空题或问答题。
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {questions.map((q, qi) => {
                const isChoice = q.type === "single" || q.type === "multiple"
                const maxLength = q.type === "textarea" ? 1000 : 200
                return (
                  <div key={q.key} className="fd-surface-soft rounded-lg p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline" className="h-5 px-1.5 font-mono text-[11px]">
                          Q{qi + 1}
                        </Badge>
                        <Badge variant="secondary" className="h-5 px-2 text-[11px]">
                          {QUESTION_TYPE_LABELS[q.type]}
                        </Badge>
                        <div className="flex items-center gap-1.5">
                          <Switch
                            size="sm"
                            isSelected={q.required}
                            onChange={(v) => patchQuestion(qi, { required: v })}
                            aria-label={`第 ${qi + 1} 题是否必答`}
                          />
                          <span className="text-xs text-muted-foreground">
                            {q.required ? "必答" : "选做"}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-0.5">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onPress={() => moveQuestion(qi, -1)}
                          isDisabled={qi === 0}
                          aria-label="上移题目"
                        >
                          <ArrowUp className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          onPress={() => moveQuestion(qi, 1)}
                          isDisabled={qi === questions.length - 1}
                          aria-label="下移题目"
                        >
                          <ArrowDown className="size-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-muted-foreground hover:text-destructive"
                          onPress={() => removeQuestion(qi)}
                          aria-label="删除题目"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-1">
                      <span className="mr-1 text-[11px] text-muted-foreground">题型</span>
                      {TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.type}
                          type="button"
                          onClick={() => changeQuestionType(qi, opt.type)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-all duration-200 ease-out",
                            q.type === opt.type
                              ? "border-primary/30 bg-primary/10 text-primary"
                              : "border-border/60 bg-transparent text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <opt.icon className="size-3" />
                          {QUESTION_TYPE_LABELS[opt.type]}
                        </button>
                      ))}
                    </div>

                    <div className="mt-3 grid gap-3">
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`q-${q.key}-title`}>题干</Label>
                        <Input
                          id={`q-${q.key}-title`}
                          maxLength={300}
                          value={q.title}
                          onChange={(e) => patchQuestion(qi, { title: e.target.value })}
                          placeholder="请输入题目内容"
                        />
                      </div>
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`q-${q.key}-desc`}>补充说明（可选）</Label>
                        <Input
                          id={`q-${q.key}-desc`}
                          maxLength={1000}
                          value={q.description}
                          onChange={(e) => patchQuestion(qi, { description: e.target.value })}
                          placeholder="对题目的进一步解释"
                        />
                      </div>

                      {isChoice ? (
                        <div className="flex flex-col gap-2">
                          <div className="flex items-center justify-between">
                            <Label>选项</Label>
                            <span className="text-[11px] text-muted-foreground">
                              {q.options.length}/20
                            </span>
                          </div>
                          <div className="flex flex-col gap-2">
                            {q.options.map((opt, oi) => (
                              <div key={opt.key} className="flex items-center gap-2">
                                <span className="flex size-6 shrink-0 items-center justify-center rounded-sm border border-border/60 bg-background text-[11px] font-medium text-muted-foreground">
                                  {oi + 1}
                                </span>
                                <Input
                                  aria-label={`第 ${qi + 1} 题第 ${oi + 1} 个选项`}
                                  maxLength={200}
                                  value={opt.label}
                                  onChange={(e) => updateOption(qi, opt.key, e.target.value)}
                                  placeholder={`选项 ${oi + 1}`}
                                />
                                <button
                                  type="button"
                                  onClick={() => toggleOtherOption(qi, opt.key)}
                                  className={cn(
                                    "shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium transition-all duration-200 ease-out",
                                    opt.allowInput
                                      ? "border-primary/30 bg-primary/10 text-primary"
                                      : "border-border/60 bg-transparent text-muted-foreground hover:text-foreground"
                                  )}
                                  title="选中该项时可让填写者输入具体内容"
                                >
                                  {opt.allowInput ? "其他可填" : "设为其他"}
                                </button>
                                <Button
                                  variant="ghost"
                                  size="icon-sm"
                                  onPress={() => removeOption(qi, opt.key)}
                                  isDisabled={q.options.length <= 2}
                                  aria-label="删除选项"
                                >
                                  <X className="size-3.5" />
                                </Button>
                              </div>
                            ))}
                          </div>
                          <div className="flex flex-wrap items-center gap-3">
                            <Button
                              variant="outline"
                              size="sm"
                              onPress={() => addOption(qi)}
                              isDisabled={q.options.length >= 20}
                            >
                              <Plus className="size-3.5" />
                              添加选项
                            </Button>
                            {q.type === "multiple" ? (
                              <div className="flex items-center gap-2">
                                <Label
                                  htmlFor={`q-${q.key}-max`}
                                  className="text-xs text-muted-foreground"
                                >
                                  最多可选
                                </Label>
                                <Input
                                  id={`q-${q.key}-max`}
                                  type="number"
                                  min={2}
                                  max={q.options.length}
                                  className="h-8 w-24"
                                  value={q.maxSelections}
                                  onChange={(e) =>
                                    patchQuestion(qi, { maxSelections: e.target.value })
                                  }
                                  placeholder="不限"
                                />
                              </div>
                            ) : null}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            点击选项后的“设为其他”可让填写者选中该选项时输入具体内容（必填），每题最多一个。
                          </p>
                        </div>
                      ) : (
                        <div className="flex flex-col gap-1.5">
                          <Label htmlFor={`q-${q.key}-placeholder`}>输入框占位提示（可选）</Label>
                          <Input
                            id={`q-${q.key}-placeholder`}
                            maxLength={200}
                            value={q.placeholder}
                            onChange={(e) => patchQuestion(qi, { placeholder: e.target.value })}
                            placeholder={q.type === "text" ? "例如：请输入你的学号" : "例如：请写下你的建议"}
                          />
                          <p className="text-[11px] text-muted-foreground">
                            回答最长 {maxLength} 个字符，{q.required ? "必答" : "选做"}。
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-end gap-2 pb-4">
        <Button variant="outline" size="sm" onPress={() => navigate("/")}>
          返回列表
        </Button>
        {isRepublish ? (
          <Button size="sm" onPress={requestPublish} isDisabled={saving || publishing}>
            {publishing ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
            重新发布
          </Button>
        ) : (
          <>
            <Button
              variant="outline"
              size="sm"
              onPress={() => void saveDraft()}
              isDisabled={saving || publishing}
            >
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              保存草稿
            </Button>
            <Button size="sm" onPress={requestPublish} isDisabled={saving || publishing}>
              {publishing ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
              发布问卷
            </Button>
          </>
        )}
      </div>

      <ConfirmDialog
        open={confirmPublish}
        onOpenChange={setConfirmPublish}
        title={isRepublish ? "重新发布这份问卷？" : "发布这份问卷？"}
        description={
          isRepublish
            ? responseCount > 0
              ? `当前已有 ${responseCount} 份答卷。重新发布将清空全部已有答卷、通行证与统计并重新开放该问卷，修改后的内容立即生效且无法恢复。确认重新发布？`
              : "重新发布后修改后的内容将立即生效，并重新开放该问卷（请确认截止时间与最大份数设置仍然有效）。"
            : "发布后填写者即可通过链接作答，之后仍可编辑并重新发布（重新发布会清空已有答卷）。确认发布？"
        }
        confirmLabel={
          isRepublish
            ? responseCount > 0
              ? "重新发布并清空答卷"
              : "确认重新发布"
            : "确认发布"
        }
        variant={isRepublish && responseCount > 0 ? "destructive" : "default"}
        onConfirm={doPublish}
      />
    </div>
  )
}
