import { existsSync } from "node:fs"
import { join } from "node:path"
import compression from "compression"
import express from "express"
import { config } from "./config.js"
import { createRateLimiter } from "./security.js"
import { router as publicRouter } from "./routes/public.js"
import { router as adminRouter } from "./routes/admin.js"
import { HttpError, sendError } from "./utils.js"

export const app = express()

app.disable("x-powered-by")
app.set("etag", false)
app.set("trust proxy", config.trustProxy)

const publicLimiter = createRateLimiter({
  windowMs: 60_000,
  max: config.rate.publicPerMin,
  name: "public",
})

app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff")
  res.setHeader("X-Frame-Options", "DENY")
  res.setHeader("Referrer-Policy", "no-referrer")
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
  if (req.secure) {
    res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains")
  }
  if (req.path.startsWith("/api/")) {
    res.setHeader("Cache-Control", "no-store")
  }
  next()
})

app.use(compression())

app.use("/api/public", (req, res, next) => {
  const origin = req.headers.origin
  if (origin) {
    const allowed =
      config.allowedOrigins.includes("*") || config.allowedOrigins.includes(origin)
    if (allowed) {
      res.setHeader("Access-Control-Allow-Origin", config.allowedOrigins.includes("*") ? "*" : origin)
      res.setHeader("Vary", "Origin")
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
      res.setHeader("Access-Control-Allow-Headers", "Content-Type")
      res.setHeader("Access-Control-Max-Age", "600")
    }
    if (req.method === "OPTIONS") {
      res.status(allowed ? 204 : 403).end()
      return
    }
  } else if (req.method === "OPTIONS") {
    res.status(204).end()
    return
  }
  next()
})

app.use(express.json({ limit: config.jsonLimit, strict: true, type: "application/json" }))

app.use("/api/public", publicLimiter, publicRouter)
app.use("/api/admin", adminRouter)

app.get("/api/health", (req, res) => {
  res.json({ ok: true, name: "Aletheia", time: new Date().toISOString() })
})

app.get("/", (req, res) => {
  res.json({ name: "Aletheia", admin: "/admin/" })
})

const ADMIN_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ")

function adminSecurityHeaders(req, res, next) {
  res.setHeader("Content-Security-Policy", ADMIN_CSP)
  res.setHeader("X-Frame-Options", "DENY")
  res.removeHeader("Cache-Control")
  next()
}

const adminDist = config.adminWebDist

app.get(/^\/admin$/, (req, res) => {
  res.redirect(302, "/admin/")
})

if (existsSync(join(adminDist, "index.html"))) {
  app.use(
    "/admin",
    adminSecurityHeaders,
    express.static(adminDist, {
      index: "index.html",
      maxAge: "365d",
      immutable: true,
      setHeaders(res, filePath) {
        if (filePath.endsWith("index.html")) {
          res.setHeader("Cache-Control", "no-cache")
        }
      },
    })
  )
  app.use("/admin", adminSecurityHeaders, (req, res, next) => {
    if (req.method === "GET" && req.accepts("html")) {
      res.setHeader("Cache-Control", "no-cache")
      res.sendFile(join(adminDist, "index.html"))
      return
    }
    next()
  })
} else {
  app.use("/admin", (req, res) => {
    res
      .status(503)
      .type("text/plain; charset=utf-8")
      .send("admin-web 尚未构建：请在 admin-web 目录执行 pnpm build 后重启服务器。")
  })
}

app.use("/api", (req, res) => {
  sendError(res, 404, "接口不存在", "NOT_FOUND")
})

app.use((req, res) => {
  res.status(404).json({ error: "资源不存在", code: "NOT_FOUND" })
})

app.use((err, req, res, next) => {
  if (res.headersSent) {
    try {
      res.destroy()
    } catch {
      // ignore
    }
    return
  }
  if (err && err.type === "entity.too.large") {
    sendError(res, 413, "请求内容过大", "PAYLOAD_TOO_LARGE")
    return
  }
  if (err && err.type === "entity.parse.failed") {
    sendError(res, 400, "请求体 JSON 格式错误", "BAD_JSON")
    return
  }
  if (err instanceof HttpError) {
    sendError(res, err.status, err.message, err.code, err.details)
    return
  }
  if (err && err.status === 400) {
    sendError(res, 400, "请求格式不正确", "BAD_REQUEST")
    return
  }
  console.error("[request error]", err)
  sendError(res, 500, "服务器内部错误", "INTERNAL_ERROR")
})
