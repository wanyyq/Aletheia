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
