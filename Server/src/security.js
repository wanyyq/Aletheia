import {
  createHash,
  createHmac,
  randomBytes,
  scrypt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto"
import { config } from "./config.js"

export const SESSION_COOKIE = "aletheia_session"

export function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex")
}

export function hmacHex(secret, data) {
  return createHmac("sha256", secret).update(data).digest("hex")
}

export function randomToken(bytes = 32) {
  return randomBytes(bytes).toString("base64url")
}

export function safeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false
  const ha = createHash("sha256").update(a).digest()
  const hb = createHash("sha256").update(b).digest()
  return timingSafeEqual(ha, hb)
}

export function deviceHash(surveyPublicId, deviceId) {
  return hmacHex(config.appSecret, `dev:${surveyPublicId}:${deviceId}`)
}

export function ipHash(surveyId, ip) {
  return hmacHex(config.appSecret, `ip:${surveyId}:${ip || "unknown"}`)
}

export function uaHash(surveyId, ua) {
  return hmacHex(config.appSecret, `ua:${surveyId}:${ua || ""}`)
}

export function adminCredentialVersion() {
  return hmacHex(
    config.appSecret,
    `admin-credential:${config.adminUsername}:${config.adminPassword}`
  )
}

export function tempLookupKey(password) {
  return hmacHex(config.appSecret, `temp-login:${password}`)
}

export function hashPassword(password) {
  const salt = randomBytes(16)
  const N = 16384
  const r = 8
  const p = 1
  const key = scryptSync(password, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 })
  return `scrypt$${N}$${r}$${p}$${salt.toString("hex")}$${key.toString("hex")}`
}

function parseScryptHash(stored) {
  if (typeof stored !== "string") return null
  const parts = stored.split("$")
  if (parts.length !== 6 || parts[0] !== "scrypt") return null
  const N = Number.parseInt(parts[1], 10)
  const r = Number.parseInt(parts[2], 10)
  const p = Number.parseInt(parts[3], 10)
  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return null
  const salt = Buffer.from(parts[4], "hex")
  const expected = Buffer.from(parts[5], "hex")
  if (salt.length === 0 || expected.length === 0) return null
  return { N, r, p, salt, expected }
}

export function verifyPassword(password, stored) {
  try {
    const parsed = parseScryptHash(stored)
    if (!parsed) return false
    const actual = scryptSync(password, parsed.salt, parsed.expected.length, {
      N: parsed.N,
      r: parsed.r,
      p: parsed.p,
      maxmem: 128 * 1024 * 1024,
    })
    return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected)
  } catch {
    return false
  }
}

export async function verifyPasswordAsync(password, stored) {
  const parsed = parseScryptHash(stored)
  if (!parsed) return false
  try {
    const actual = await new Promise((resolve, reject) => {
      scrypt(
        password,
        parsed.salt,
        parsed.expected.length,
        { N: parsed.N, r: parsed.r, p: parsed.p, maxmem: 128 * 1024 * 1024 },
        (err, key) => {
          if (err) reject(err)
          else resolve(key)
        }
      )
    })
    return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected)
  } catch {
    return false
  }
}

export function parseCookies(header) {
  const out = Object.create(null)
  if (typeof header !== "string" || header.length === 0) return out
  for (const part of header.split(";")) {
    const idx = part.indexOf("=")
    if (idx <= 0) continue
    const key = part.slice(0, idx).trim()
    const raw = part.slice(idx + 1).trim()
    if (!key) continue
    let val = raw
    try {
      val = decodeURIComponent(raw)
    } catch {
      val = raw
    }
    out[key] = val
  }
  return out
}

export function isSecureRequest(req) {
  if (config.cookieSecure === "true") return true
  if (config.cookieSecure === "false") return false
  return req.secure === true
}

export function buildSessionCookie(req, token, maxAgeMs) {
  const parts = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    `Max-Age=${Math.max(0, Math.floor(maxAgeMs / 1000))}`,
  ]
  if (isSecureRequest(req)) parts.push("Secure")
  return parts.join("; ")
}

export function clearSessionCookie(req) {
  const parts = [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Strict",
    "Max-Age=0",
  ]
  if (isSecureRequest(req)) parts.push("Secure")
  return parts.join("; ")
}

export function createSession(
  db,
  { role, surveyId = null, tempAccountId = null, ttlMs, credentialVersion = null }
) {
  const token = randomToken(32)
  const tokenHash = sha256Hex(token)
  const csrf = randomToken(24)
  const now = Date.now()
  const version = role === "admin" ? credentialVersion || adminCredentialVersion() : null
  db.prepare(
    `INSERT INTO admin_sessions (token_hash, role, survey_id, temp_account_id, csrf, created_at, expires_at, last_seen_at, credential_version)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(tokenHash, role, surveyId, tempAccountId, csrf, now, now + ttlMs, now, version)
  return { token, csrf, expiresAt: now + ttlMs }
}

export function getSession(db, req) {
  const cookies = parseCookies(req.headers.cookie || "")
  const token = cookies[SESSION_COOKIE]
  if (!token || typeof token !== "string" || token.length < 20) return null
  const tokenHash = sha256Hex(token)
  const session = db
    .prepare("SELECT * FROM admin_sessions WHERE token_hash = ?")
    .get(tokenHash)
  if (!session) return null
  const now = Date.now()
  if (session.expires_at <= now) {
    db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").run(tokenHash)
    return null
  }
  if (
    session.role === "admin" &&
    !safeEqualStr(session.credential_version || "", adminCredentialVersion())
  ) {
    db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").run(tokenHash)
    return null
  }
  if (session.role === "temp") {
    const account = db
      .prepare("SELECT * FROM temp_accounts WHERE id = ?")
      .get(session.temp_account_id)
    if (
      !account ||
      account.revoked !== 0 ||
      (account.expires_at !== null && account.expires_at <= now)
    ) {
      db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").run(tokenHash)
      return null
    }
  }
  return { ...session, tokenHash }
}

export function destroySession(db, session) {
  db.prepare("DELETE FROM admin_sessions WHERE token_hash = ?").run(session.tokenHash)
}

export function createRateLimiter({ windowMs, max, name = "rl", keyFn = null }) {
  const hits = new Map()
  const timer = setInterval(() => {
    const now = Date.now()
    for (const [key, rec] of hits) {
      if (rec.resetAt <= now) hits.delete(key)
    }
  }, Math.min(windowMs, 60_000))
  timer.unref()

  const middleware = (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || "unknown"
    const key = `${name}:${keyFn ? keyFn(req) : ip}`
    const now = Date.now()
    let rec = hits.get(key)
    if (!rec || rec.resetAt <= now) {
      if (hits.size > 100_000) {
        for (const [k, v] of hits) {
          if (v.resetAt <= now) hits.delete(k)
        }
        if (hits.size > 100_000) hits.clear()
      }
      rec = { count: 0, resetAt: now + windowMs }
      hits.set(key, rec)
    }
    rec.count += 1
    if (rec.count > max) {
      const retryAfter = Math.max(1, Math.ceil((rec.resetAt - now) / 1000))
      res.setHeader("Retry-After", String(retryAfter))
      return res.status(429).json({
        error: "请求过于频繁，请稍后再试",
        code: "RATE_LIMITED",
      })
    }
    return next()
  }
  middleware.reset = () => hits.clear()
  return middleware
}

export function requireJson(req, res, next) {
  if (!req.is("application/json")) {
    return res.status(415).json({ error: "请求格式必须为 JSON", code: "UNSUPPORTED_MEDIA_TYPE" })
  }
  return next()
}
