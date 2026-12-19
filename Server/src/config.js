import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"

export const rootDir = resolve(import.meta.dirname, "..")

function loadDotEnv() {
  const envPath = resolve(rootDir, ".env")
  if (!existsSync(envPath)) return
  const content = readFileSync(envPath, "utf8")
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1)
    }
    if (!(key in process.env)) process.env[key] = value
  }
}

loadDotEnv()

function str(name, fallback = "") {
  const v = process.env[name]
  return v === undefined ? fallback : v.trim()
}

function int(name, fallback, min, max) {
  const raw = str(name, "")
  if (raw === "") return fallback
  const n = Number.parseInt(raw, 10)
  if (!Number.isFinite(n) || n < min || n > max) {
    throw new Error(`环境变量 ${name} 必须是 ${min}..${max} 的整数`)
  }
  return n
}

function list(name) {
  return str(name, "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
}

function parseTrustProxy(raw) {
  if (raw === "" || raw.toLowerCase() === "false") return false
  if (raw.toLowerCase() === "true") return true
  if (/^\d+$/.test(raw)) return Number.parseInt(raw, 10)
  return raw
}

function secureCookieMode() {
  const raw = str("COOKIE_SECURE", "auto").toLowerCase()
  if (raw === "true" || raw === "false" || raw === "auto") return raw
  return "auto"
}

const requiredAdminPassword = str("ADMIN_PASSWORD", "")
if (!requiredAdminPassword || requiredAdminPassword === "change-me") {
  throw new Error(
    "缺少 ADMIN_PASSWORD：请复制 Server/.env.example 为 Server/.env 并设置管理员密码"
  )
}
if (requiredAdminPassword.length < 8) {
  throw new Error("ADMIN_PASSWORD 长度至少 8 位")
}

const adminUsername = str("ADMIN_USERNAME", "admin")
if (!adminUsername) throw new Error("ADMIN_USERNAME 不能为空")

const appSecret = str("APP_SECRET", "")
if (!appSecret || appSecret.length < 24) {
  throw new Error("APP_SECRET 缺失或过短（至少 24 字符），请在 Server/.env 中设置随机密钥")
}

const allowedOrigins = list("ALLOWED_ORIGINS")
if (allowedOrigins.length === 0 || allowedOrigins.includes("*")) {
  allowedOrigins.splice(0, allowedOrigins.length, "*")
}

const dbPathRaw = str("DB_PATH", "./data/aletheia.db")

export const config = Object.freeze({
  host: str("HOST", "127.0.0.1"),
  port: int("PORT", 8787, 1, 65535),
  nodeEnv: str("NODE_ENV", "production"),

  adminUsername,
  adminPassword: requiredAdminPassword,
  appSecret,

  allowedOrigins,
  adminAllowedOrigins: list("ADMIN_ALLOWED_ORIGINS"),
  trustProxy: parseTrustProxy(str("TRUST_PROXY", "loopback")),
  cookieSecure: secureCookieMode(),

  dbPath: resolve(rootDir, dbPathRaw),
  adminWebDist: resolve(rootDir, str("ADMIN_WEB_DIST", "../admin-web/dist")),
  publicVoteBaseUrl: str("PUBLIC_VOTE_BASE_URL", "").replace(/\/+$/, ""),

  sessionTtlMs: int("SESSION_TTL_HOURS", 12, 1, 168) * 3600 * 1000,
  tempSessionTtlMs: int("TEMP_SESSION_TTL_HOURS", 12, 1, 168) * 3600 * 1000,

  challengeTtlMs: int("CHALLENGE_TTL_MS", 300_000, 30_000, 1_800_000),
  passTtlMs: int("PASS_TTL_MS", 900_000, 60_000, 7_200_000),
  powDifficulty: int("POW_DIFFICULTY", 3, 1, 5),
  minVerifyMs: int("MIN_VERIFY_MS", 600, 0, 10_000),
  minSubmitMs: int("MIN_SUBMIT_MS", 600, 0, 60_000),
  minPerQuestionMs: int("MIN_PER_QUESTION_MS", 1000, 0, 60_000),
  challengeMaxAttempts: 5,

  rate: {
    publicPerMin: int("RATE_PUBLIC_PER_MIN", 3000, 10, 100000),
    challengePerMin: int("RATE_CHALLENGE_PER_MIN", 600, 5, 100000),
    verifyPerMin: int("RATE_VERIFY_PER_MIN", 600, 5, 100000),
    submitPerMin: int("RATE_SUBMIT_PER_MIN", 300, 5, 100000),
    loginPer15Min: int("RATE_LOGIN_PER_15MIN", 12, 1, 10000),
    loginGlobalPerMin: int("RATE_LOGIN_GLOBAL_PER_MIN", 120, 10, 100000),
    challengeGlobalPerMin: int("RATE_CHALLENGE_GLOBAL_PER_MIN", 12000, 60, 1000000),
    verifyGlobalPerMin: int("RATE_VERIFY_GLOBAL_PER_MIN", 12000, 60, 1000000),
    submitGlobalPerMin: int("RATE_SUBMIT_GLOBAL_PER_MIN", 6000, 60, 1000000),
    exportPerMin: int("RATE_EXPORT_PER_MIN", 12, 1, 1000),
  },
  challengeMaxOutstandingPerIp: int("CHALLENGE_MAX_OUTSTANDING_PER_IP", 500, 10, 100000),

  jsonLimit: "256kb",
})
