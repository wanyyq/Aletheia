const rawConfig = (
  window as unknown as {
    __ALETHEIA_ADMIN_CONFIG__?: { apiBase?: string }
  }
).__ALETHEIA_ADMIN_CONFIG__

const basePrefix = (rawConfig?.apiBase || "").replace(/\/+$/, "")
const API_BASE = `${basePrefix}/api/admin`

let csrfToken = ""

export function setCsrfToken(token: string) {
  csrfToken = token
}

export class ApiError extends Error {
  status: number
  code: string
  details?: string[]

  constructor(message: string, status: number, code = "ERROR", details?: string[]) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
    this.details = details
  }
}

type RequestOptions = {
  method?: string
  body?: unknown
  timeoutMs?: number
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const method = options.method || "GET"
  const headers: Record<string, string> = {}
  if (options.body !== undefined) headers["Content-Type"] = "application/json"
  if (method !== "GET" && method !== "HEAD") {
    if (!csrfToken && !path.startsWith("/login")) {
      window.dispatchEvent(new Event("aletheia:unauthorized"))
      throw new ApiError("登录状态已失效，请重新登录", 401, "CSRF_MISSING")
    }
    if (csrfToken) headers["X-CSRF-Token"] = csrfToken
  }
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), options.timeoutMs ?? 20_000)
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: basePrefix ? "include" : "same-origin",
      cache: "no-store",
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    })

    if (!res.ok) {
      let message = `请求失败（${res.status}）`
      let code = "ERROR"
      let details: string[] | undefined
      try {
        const data = (await res.json()) as {
          error?: string
          code?: string
          details?: string[]
        }
        if (data.error) message = data.error
        if (data.code) code = data.code
        details = data.details
      } catch {
        message = `请求失败（${res.status}）`
      }
      if (res.status === 401 && !path.startsWith("/login")) {
        window.dispatchEvent(new Event("aletheia:unauthorized"))
      }
      throw new ApiError(message, res.status, code, details)
    }
    if (res.status === 204) return undefined as T
    return (await res.json()) as T
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError("请求超时，请检查网络后重试", 0, "TIMEOUT")
    }
    if (err instanceof SyntaxError) {
      throw new ApiError("服务器响应格式错误", 0, "BAD_RESPONSE")
    }
    throw new ApiError("网络错误，无法连接服务器", 0, "NETWORK_ERROR")
  } finally {
    window.clearTimeout(timeout)
  }
}

export type QuestionType = "single" | "multiple" | "text" | "textarea"

export interface ApiOption {
  id: number
  label: string
  allowInput: boolean
}

export interface ApiQuestion {
  id: number
  position: number
  type: QuestionType
  title: string
  description: string
  required: boolean
  maxSelections: number | null
  placeholder: string
  options: ApiOption[]
}

export type SurveyState = "draft" | "open" | "closed"

export interface Survey {
  id: number
  publicId: string
  title: string
  intro: string
  outro: string
  state: SurveyState
  status: SurveyState
  closedReason: string | null
  deadlineAt: number | null
  maxResponses: number | null
  strictIp: boolean
  responseCount: number
  createdAt: number
  updatedAt: number
  publishedAt: number | null
  closedAt: number | null
  questionCount?: number
}

export interface SurveyFull {
  survey: Survey
  questions: ApiQuestion[]
}

export interface SurveyPayloadQuestion {
  type: QuestionType
  title: string
  description: string
  required: boolean
  maxSelections: number | null
  placeholder: string
  options: string[]
  otherOptionIndex: number | null
}

export interface SurveyPayload {
  title: string
  intro: string
  outro: string
  deadlineAt: number | null
  maxResponses: number | null
  strictIp: boolean
  questions: SurveyPayloadQuestion[]
}

export type UserInfo =
  | { role: "admin"; username: string }
  | { role: "temp"; label: string; surveyId: number; surveyTitle: string }

export interface AuthMeta {
  voteBaseUrl: string
}

export interface MeResponse {
  csrfToken: string
  user: UserInfo
  meta: AuthMeta
}

export interface OptionStat {
  id: number
  label: string
  allowInput: boolean
  count: number
  percentOfResponses: number
  percentOfAnswered: number
}

export interface QuestionStat {
  id: number
  position: number
  type: QuestionType
  title: string
  description: string
  required: boolean
  maxSelections: number | null
  answeredCount: number
  unansweredCount?: number
  answeredPercent?: number
  options?: OptionStat[]
}

export interface StatsResponse {
  survey: Survey
  totals: {
    responses: number
    avgDurationMs: number | null
    minDurationMs?: number | null
    maxDurationMs?: number | null
    medianDurationMs?: number | null
    durationBuckets?: { label: string; count: number }[]
    firstAt: number | null
    lastAt: number | null
    timeline?: { start: number; count: number }[]
  }
  questions: QuestionStat[]
}

export interface TextAnswerItem {
  voteId: number
  text: string
  createdAt: number
}

export interface TextAnswerPage {
  items: TextAnswerItem[]
  total: number
  page: number
  pageSize: number
}

export interface ResponseRow {
  id: number
  createdAt: number
  durationMs: number | null
}

export interface ResponsePage {
  items: ResponseRow[]
  total: number
  page: number
  pageSize: number
}

export interface ResponseDetailAnswer {
  questionId: number
  title: string
  type: QuestionType
  required: boolean
  answered: boolean
  optionIds: number[]
  labels: string[]
  text: string | null
}

export interface ResponseDetail {
  response: {
    id: number
    createdAt: number
    durationMs: number | null
    answers: ResponseDetailAnswer[]
  }
}

export interface TempAccount {
  id: number
  label: string
  createdAt: number
  expiresAt: number | null
  status: "active" | "expired" | "revoked"
}

export interface BackupFile {
  name: string
  size: number
  createdAt: number
}

export interface DataCounts {
  surveys: number
  questions: number
  options: number
  votes: number
  answers: number
  tempAccounts: number
  sessions: number
  challenges: number
  passes: number
}

export interface DataSurveyRow extends Survey {
  questionCount: number
  voteCount: number
  answerCount: number
  firstAt: number | null
  lastAt: number | null
}

export interface DataOverview {
  database: {
    path: string
    sizeBytes: number
    walSizeBytes: number
    backupsDir: string
    counts: DataCounts
  }
  backups: BackupFile[]
  surveys: DataSurveyRow[]
}

async function downloadFromPath(path: string, fallbackName: string, timeoutMs = 120_000) {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method: "GET",
      credentials: basePrefix ? "include" : "same-origin",
      cache: "no-store",
      signal: controller.signal,
    })
    if (!res.ok) {
      let message = `下载失败（${res.status}）`
      try {
        const data = (await res.json()) as { error?: string }
        if (data.error) message = data.error
      } catch {
        message = `下载失败（${res.status}）`
      }
      if (res.status === 401) {
        window.dispatchEvent(new Event("aletheia:unauthorized"))
      }
      throw new ApiError(message, res.status, "DOWNLOAD_FAILED")
    }
    const blob = await res.blob()
    const disposition = res.headers.get("Content-Disposition") || ""
    let filename = fallbackName
    const encoded = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
    const plain = /filename="?([^";]+)"?/i.exec(disposition)
    if (encoded?.[1]) {
      try {
        filename = decodeURIComponent(encoded[1])
      } catch {
        // keep fallback name
      }
    } else if (plain?.[1]) {
      filename = plain[1]
    }
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 4000)
  } catch (err) {
    if (err instanceof ApiError) throw err
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new ApiError("下载请求超时，请稍后重试", 0, "TIMEOUT")
    }
    throw new ApiError("下载请求失败，请检查网络", 0, "NETWORK_ERROR")
  } finally {
    window.clearTimeout(timeout)
  }
}

export const api = {
  login(mode: "admin" | "temp", username: string, password: string) {
    return request<MeResponse>("/login", {
      method: "POST",
      body: { mode, username, password },
    })
  },
  me() {
    return request<MeResponse>("/me")
  },
  logout() {
    return request<{ ok: boolean }>("/logout", { method: "POST" })
  },
  listSurveys() {
    return request<{ surveys: Survey[] }>("/surveys")
  },
  getSurvey(id: number) {
    return request<SurveyFull>(`/surveys/${id}`)
  },
  createSurvey(payload: SurveyPayload) {
    return request<SurveyFull>("/surveys", { method: "POST", body: payload })
  },
  updateSurvey(id: number, payload: SurveyPayload) {
    return request<SurveyFull>(`/surveys/${id}`, { method: "PUT", body: payload })
  },
  importSurvey(payload: unknown) {
    return request<SurveyFull>("/surveys/import", { method: "POST", body: payload })
  },
  republishSurvey(id: number, payload: SurveyPayload, confirmReset: boolean) {
    return request<SurveyFull>(`/surveys/${id}/republish`, {
      method: "POST",
      body: { confirmReset, survey: payload },
    })
  },
  async exportDraft(id: number) {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 60_000)
    try {
      const res = await fetch(`${API_BASE}/surveys/${id}/export-draft`, {
        method: "GET",
        credentials: basePrefix ? "include" : "same-origin",
        cache: "no-store",
        signal: controller.signal,
      })
      if (!res.ok) {
        let message = `导出失败（${res.status}）`
        try {
          const data = (await res.json()) as { error?: string }
          if (data.error) message = data.error
        } catch {
          message = `导出失败（${res.status}）`
        }
        if (res.status === 401) {
          window.dispatchEvent(new Event("aletheia:unauthorized"))
        }
        throw new ApiError(message, res.status, "EXPORT_FAILED")
      }
      const blob = await res.blob()
      const disposition = res.headers.get("Content-Disposition") || ""
      const match = /filename="?([^";]+)"?/i.exec(disposition)
      const filename = match?.[1] || `aletheia-draft-${id}.json`
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 4000)
    } catch (err) {
      if (err instanceof ApiError) throw err
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new ApiError("导出请求超时，请稍后重试", 0, "TIMEOUT")
      }
      throw new ApiError("导出请求失败，请检查网络", 0, "NETWORK_ERROR")
    } finally {
      window.clearTimeout(timeout)
    }
  },
  publishSurvey(id: number) {
    return request<SurveyFull>(`/surveys/${id}/publish`, { method: "POST" })
  },
  closeSurvey(id: number) {
    return request<SurveyFull>(`/surveys/${id}/close`, { method: "POST" })
  },
  updateSettings(id: number, payload: { deadlineAt?: number | null; maxResponses?: number | null }) {
    return request<SurveyFull>(`/surveys/${id}/settings`, {
      method: "PATCH",
      body: payload,
    })
  },
  deleteSurvey(id: number) {
    return request<{ ok: boolean }>(`/surveys/${id}`, { method: "DELETE" })
  },
  getStats(id: number) {
    return request<StatsResponse>(`/surveys/${id}/stats`)
  },
  getTextAnswers(
    id: number,
    questionId: number,
    params: { page: number; pageSize: number; q?: string }
  ) {
    const search = new URLSearchParams()
    search.set("page", String(params.page))
    search.set("pageSize", String(params.pageSize))
    if (params.q) search.set("q", params.q)
    return request<TextAnswerPage>(
      `/surveys/${id}/questions/${questionId}/text?${search.toString()}`
    )
  },
  getResponses(id: number, page: number, pageSize: number) {
    const search = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
    return request<ResponsePage>(`/surveys/${id}/responses?${search.toString()}`)
  },
  getResponse(id: number, voteId: number) {
    return request<ResponseDetail>(`/surveys/${id}/responses/${voteId}`)
  },
  deleteResponse(id: number, voteId: number) {
    return request<{ ok: boolean }>(`/surveys/${id}/responses/${voteId}`, {
      method: "DELETE",
    })
  },
  async exportSurvey(id: number, format: "csv" | "json") {
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 120_000)
    try {
      const res = await fetch(`${API_BASE}/surveys/${id}/export?format=${format}`, {
        method: "GET",
        credentials: basePrefix ? "include" : "same-origin",
        cache: "no-store",
        signal: controller.signal,
      })
      if (!res.ok) {
        let message = `导出失败（${res.status}）`
        try {
          const data = (await res.json()) as { error?: string }
          if (data.error) message = data.error
        } catch {
          message = `导出失败（${res.status}）`
        }
        if (res.status === 401) {
          window.dispatchEvent(new Event("aletheia:unauthorized"))
        }
        throw new ApiError(message, res.status, "EXPORT_FAILED")
      }
      const blob = await res.blob()
      const disposition = res.headers.get("Content-Disposition") || ""
      const match = /filename="?([^";]+)"?/i.exec(disposition)
      const filename = match?.[1] || `aletheia-${id}.${format}`
      const url = URL.createObjectURL(blob)
      const a = document.createElement("a")
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 4000)
    } catch (err) {
      if (err instanceof ApiError) throw err
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new ApiError("导出请求超时，请稍后重试", 0, "TIMEOUT")
      }
      throw new ApiError("导出请求失败，请检查网络", 0, "NETWORK_ERROR")
    } finally {
      window.clearTimeout(timeout)
    }
  },
  listTempAccounts(id: number) {
    return request<{ accounts: TempAccount[] }>(`/surveys/${id}/temp-accounts`)
  },
  createTempAccount(
    id: number,
    payload: { label: string; password: string; expiresAt: number | null }
  ) {
    return request<{ account: TempAccount; password: string }>(
      `/surveys/${id}/temp-accounts`,
      { method: "POST", body: payload }
    )
  },
  deleteTempAccount(accountId: number) {
    return request<{ ok: boolean }>(`/temp-accounts/${accountId}`, { method: "DELETE" })
  },
  getDataOverview() {
    return request<DataOverview>("/data/overview")
  },
  listBackups() {
    return request<{ backups: BackupFile[]; dir: string }>("/data/backups")
  },
  createBackup() {
    return request<{ backup: BackupFile }>("/data/backups", { method: "POST" })
  },
  deleteBackup(name: string) {
    return request<{ ok: boolean; name: string }>(`/data/backups/${encodeURIComponent(name)}`, {
      method: "DELETE",
    })
  },
  downloadBackup(name: string) {
    return downloadFromPath(`/data/backups/${encodeURIComponent(name)}`, name, 300_000)
  },
  exportAllData() {
    return downloadFromPath("/data/export?format=json", "aletheia-full-export.json", 300_000)
  },
  clearSurveyResponses(id: number) {
    return request<{ ok: boolean; deleted: number }>(`/data/surveys/${id}/clear-responses`, {
      method: "POST",
    })
  },
}
