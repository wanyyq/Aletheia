export function formatDateTime(ms: number | null | undefined): string {
  if (!ms) return "—"
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return "—"
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—"
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} 秒`
  const totalSec = Math.round(ms / 1000)
  const min = Math.floor(totalSec / 60)
  const sec = totalSec % 60
  if (min < 60) return `${min} 分 ${sec} 秒`
  const hours = Math.floor(min / 60)
  return `${hours} 小时 ${min % 60} 分`
}

export function toLocalInputValue(ms: number | null | undefined): string {
  if (!ms) return ""
  const d = new Date(ms)
  if (Number.isNaN(d.getTime())) return ""
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

export function parseLocalInput(value: string): number | null {
  if (!value) return null
  const ms = new Date(value).getTime()
  return Number.isFinite(ms) ? ms : null
}

export function buildVoteUrl(voteBaseUrl: string, publicId: string): string {
  const base = voteBaseUrl.replace(/\/+$/, "")
  const query = `?id=${encodeURIComponent(publicId)}`
  return base ? `${base}/${query}` : query
}

const VOTE_BASE_STORAGE_KEY = "aletheia_vote_base_v1"

export function normalizeVoteBase(input: string): string | null {
  let raw = input.trim()
  if (!raw) return null
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)) raw = `https://${raw}`
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return null
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null
  const localHosts = ["localhost", "127.0.0.1", "::1", "[::1]"]
  if (parsed.protocol === "http:" && !localHosts.includes(parsed.hostname)) return null
  if (parsed.username || parsed.password || parsed.search || parsed.hash) return null
  return (parsed.origin + parsed.pathname).replace(/\/+$/, "")
}

export function getStoredVoteBase(): string {
  try {
    const value = localStorage.getItem(VOTE_BASE_STORAGE_KEY)
    return value ? normalizeVoteBase(value) || "" : ""
  } catch {
    return ""
  }
}

export function saveStoredVoteBase(base: string) {
  try {
    localStorage.setItem(VOTE_BASE_STORAGE_KEY, base)
  } catch {
    // storage unavailable
  }
}

export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fall through to legacy copy
  }
  try {
    const ta = document.createElement("textarea")
    ta.value = text
    ta.setAttribute("readonly", "")
    ta.style.position = "fixed"
    ta.style.left = "-9999px"
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand("copy")
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export const QUESTION_TYPE_LABELS: Record<string, string> = {
  single: "单选",
  multiple: "多选",
  text: "填空",
  textarea: "问答",
}

export function closedReasonText(reason: string | null): string {
  if (reason === "deadline") return "到达截止时间"
  if (reason === "quota") return "达到最大份数"
  if (reason === "manual") return "管理员手动结束"
  return "已结束"
}
