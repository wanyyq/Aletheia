import { randomInt } from "node:crypto"
import { once } from "node:events"
import Database from "better-sqlite3"
import { existsSync, mkdirSync, readdirSync, statSync, unlinkSync } from "node:fs"
import { join } from "node:path"
import express from "express"
import { config, rootDir } from "../config.js"
import { db } from "../db.js"
import {
  buildSessionCookie,
  clearSessionCookie,
  createRateLimiter,
  createSession,
  destroySession,
  getSession,
  hashPassword,
  requireJson,
  safeEqualStr,
  tempLookupKey,
  verifyPasswordAsync,
} from "../security.js"
import {
  getSurveyById,
  insertSurvey,
  listSurveys,
  loadQuestions,
  loadSurveyFull,
  replaceQuestions,
  surveySummary,
  updateDraftSurvey,
} from "../surveyService.js"
import { HttpError, isPlainObject, sanitizeText, sendError, sleep } from "../utils.js"
import {
  validatePublishable,
  validateSettingsPayload,
  validateSurveyPayload,
  validateTempAccountPayload,
} from "../validation.js"

export const router = express.Router()

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60_000,
  max: config.rate.loginPer15Min,
  name: "login",
})
const loginGlobalLimiter = createRateLimiter({
  windowMs: 60_000,
  max: config.rate.loginGlobalPerMin,
  name: "login-global",
})
const exportLimiter = createRateLimiter({
  windowMs: 60_000,
  max: config.rate.exportPerMin,
  name: "export",
})

function originAllowed(req) {
  const origin = req.headers.origin
  if (!origin) return true
  if (origin === "null") return false
  let parsed
  try {
    parsed = new URL(origin)
  } catch {
    return false
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false
  const normalized = parsed.origin
  if (normalized === `${req.protocol}://${req.get("host")}`) return true
  if (config.adminAllowedOrigins.includes(normalized)) return true
  return false
}

router.use((req, res, next) => {
  if (!originAllowed(req)) {
    return sendError(res, 403, "来源校验失败", "ORIGIN_FORBIDDEN")
  }
  return next()
})

function requireAuth(req, res, next) {
  const session = getSession(db, req)
  if (!session) return sendError(res, 401, "请先登录", "UNAUTHORIZED")
  req.session = session
  return next()
}

function requireAdmin(req, res, next) {
  if (req.session.role !== "admin") {
    return sendError(res, 403, "需要管理员权限", "FORBIDDEN")
  }
  return next()
}

function requireCsrf(req, res, next) {
  if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
    const token = req.get("x-csrf-token") || ""
    if (!safeEqualStr(token, req.session.csrf)) {
      return sendError(res, 403, "CSRF 校验失败", "CSRF_INVALID")
    }
  }
  return next()
}

function parseId(raw, message = "问卷不存在") {
  if (typeof raw !== "string" || !/^\d{1,15}$/.test(raw)) {
    throw new HttpError(404, message, "NOT_FOUND")
  }
  const id = Number(raw)
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw new HttpError(404, message, "NOT_FOUND")
  }
  return id
}

function parsePagination(query, defaultSize = 20, maxSize = 100) {
  const parse = (raw, fallback, min, max) => {
    if (raw === undefined || raw === "") return fallback
    if (typeof raw !== "string" || !/^\d{1,8}$/.test(raw)) {
      throw new HttpError(400, "分页参数无效", "BAD_REQUEST")
    }
    const n = Number(raw)
    if (n < min || n > max) throw new HttpError(400, "分页参数无效", "BAD_REQUEST")
    return n
  }
  const page = parse(query.page, 1, 1, 1_000_000)
  const pageSize = parse(query.pageSize, defaultSize, 1, maxSize)
  return { page, pageSize, offset: (page - 1) * pageSize }
}

function assertSurveyAccess(req, surveyId) {
  if (req.session.role === "admin") return
  if (req.session.role === "temp" && req.session.survey_id === surveyId) return
  throw new HttpError(403, "无权访问该问卷", "FORBIDDEN")
}

function sessionUser(session) {
  if (session.role === "admin") {
    return { role: "admin", username: config.adminUsername }
  }
  const account = db
    .prepare(
      `SELECT ta.label, ta.survey_id, s.title AS survey_title
       FROM temp_accounts ta JOIN surveys s ON s.id = ta.survey_id WHERE ta.id = ?`
    )
    .get(session.temp_account_id)
  return {
    role: "temp",
    label: account?.label || "",
    surveyId: session.survey_id,
    surveyTitle: account?.survey_title || "",
  }
}

function metaPayload() {
  return { voteBaseUrl: config.publicVoteBaseUrl }
}

function validationError(res, errors) {
  return res.status(400).json({
    error: errors[0] || "输入校验失败",
    code: "VALIDATION_ERROR",
    details: errors,
  })
}

const BACKUP_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.db$/

function backupsDir() {
  return join(rootDir, "backups")
}

function pad2(n) {
  return String(n).padStart(2, "0")
}

function backupTimestamp(date = new Date()) {
  return (
    `${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-` +
    `${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`
  )
}

function nextBackupName() {
  const dir = backupsDir()
  const base = `aletheia-${backupTimestamp()}`
  let name = `${base}.db`
  let suffix = 2
  while (existsSync(join(dir, name))) {
    name = `${base}-${suffix}.db`
    suffix++
  }
  return name
}

function listBackupFiles() {
  const dir = backupsDir()
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => BACKUP_NAME_RE.test(name) && !name.includes(".."))
    .map((name) => {
      try {
        const stat = statSync(join(dir, name))
        if (!stat.isFile()) return null
        return { name, size: stat.size, createdAt: stat.mtimeMs }
      } catch {
        return null
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.createdAt - a.createdAt)
}

function resolveBackupFile(rawName) {
  const name = typeof rawName === "string" ? rawName : ""
  if (!BACKUP_NAME_RE.test(name) || name.includes("..")) {
    throw new HttpError(400, "备份文件名无效", "INVALID_NAME")
  }
  const filePath = join(backupsDir(), name)
  if (!existsSync(filePath)) throw new HttpError(404, "备份文件不存在", "NOT_FOUND")
  return { name, filePath }
}

async function createBackupFile() {
  const dir = backupsDir()
  mkdirSync(dir, { recursive: true })
  const name = nextBackupName()
  const destination = join(dir, name)
  try {
    await db.backup(destination)
    const verify = new Database(destination, { readonly: true })
    try {
      const integrity = verify.prepare("PRAGMA integrity_check").pluck().get()
      if (integrity !== "ok") {
        throw new Error(`备份完整性检查失败：${String(integrity)}`)
      }
    } finally {
      verify.close()
    }
    const stat = statSync(destination)
    return { name, size: stat.size, createdAt: stat.mtimeMs }
  } catch (err) {
    try {
      unlinkSync(destination)
    } catch {
      // ignore cleanup failure
    }
    throw err
  }
}

router.get("/data/overview", requireAuth, requireAdmin, (req, res) => {
  try {
    const count = (table) => db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get()
    const counts = {
      surveys: count("surveys"),
      questions: count("questions"),
      options: count("options"),
      votes: count("votes"),
      answers: count("vote_answers"),
      tempAccounts: count("temp_accounts"),
      sessions: count("admin_sessions"),
      challenges: count("challenges"),
      passes: count("passes"),
    }
    const surveys = db
      .prepare(
        `SELECT s.*,
                (SELECT COUNT(*) FROM questions q WHERE q.survey_id = s.id) AS question_count,
                (SELECT COUNT(*) FROM votes v WHERE v.survey_id = s.id) AS vote_count,
                (SELECT COUNT(*) FROM vote_answers va
                 JOIN votes v ON v.id = va.vote_id WHERE v.survey_id = s.id) AS answer_count,
                (SELECT MIN(created_at) FROM votes v WHERE v.survey_id = s.id) AS first_at,
                (SELECT MAX(created_at) FROM votes v WHERE v.survey_id = s.id) AS last_at
         FROM surveys s
         ORDER BY s.created_at DESC, s.id DESC`
      )
      .all()
      .map((row) => ({
        ...surveySummary(row),
        questionCount: row.question_count,
        voteCount: row.vote_count,
        answerCount: row.answer_count,
        firstAt: row.first_at,
        lastAt: row.last_at,
      }))
    let sizeBytes = 0
    let walSizeBytes = 0
    try {
      sizeBytes = statSync(config.dbPath).size
    } catch {
      // ignore missing db file
    }
    try {
      walSizeBytes = statSync(`${config.dbPath}-wal`).size
    } catch {
      // ignore missing wal file
    }
    res.setHeader("Cache-Control", "no-store")
    return res.json({
      database: {
        path: config.dbPath,
        sizeBytes,
        walSizeBytes,
        backupsDir: backupsDir(),
        counts,
      },
      backups: listBackupFiles(),
      surveys,
    })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.get("/data/backups", requireAuth, requireAdmin, (req, res) => {
  try {
    res.setHeader("Cache-Control", "no-store")
    return res.json({ backups: listBackupFiles(), dir: backupsDir() })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.post("/data/backups", requireAuth, requireCsrf, requireAdmin, async (req, res) => {
  try {
    const backup = await createBackupFile()
    res.status(201)
    return res.json({ backup })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.get("/data/backups/:name", requireAuth, requireAdmin, (req, res) => {
  try {
    const { name, filePath } = resolveBackupFile(req.params.name)
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Content-Type-Options", "nosniff")
    return res.download(filePath, name)
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.delete("/data/backups/:name", requireAuth, requireCsrf, requireAdmin, (req, res) => {
  try {
    const { name, filePath } = resolveBackupFile(req.params.name)
    unlinkSync(filePath)
    return res.json({ ok: true, name })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.get("/data/export", requireAuth, requireAdmin, exportLimiter, async (req, res) => {
  try {
    const format = String(req.query.format || "json").toLowerCase()
    if (format !== "json") {
      throw new HttpError(400, "全量导出仅支持 json 格式", "BAD_REQUEST")
    }
    const surveys = db.prepare("SELECT * FROM surveys ORDER BY id ASC").all()
    const now = new Date()
    const stamp = backupTimestamp(now)
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Content-Type", "application/json; charset=utf-8")
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="aletheia-full-export-${stamp}.json"`
    )
    res.write(
      `{"format":"aletheia-data-export","version":1,"exportedAt":${JSON.stringify(now.toISOString())},"surveys":[`
    )
    let firstSurvey = true
    for (const row of surveys) {
      const questions = loadQuestions(row.id)
      const metaObj = {
        ...surveySummary(row),
        questionCount: questions.length,
        questions: questions.map((q) => ({
          id: q.id,
          position: q.position,
          type: q.type,
          title: q.title,
          description: q.description,
          required: q.required,
          maxSelections: q.maxSelections,
          placeholder: q.placeholder,
          options: q.options.map((o, oi) => ({
            id: o.id,
            position: o.position ?? oi,
            label: o.label,
            allowInput: o.allowInput,
          })),
        })),
      }
      const metaJson = JSON.stringify(metaObj)
      const prefix = (firstSurvey ? "" : ",") + metaJson.slice(0, -1) + ',"responses":['
      firstSurvey = false
      if (!res.write(prefix)) await once(res, "drain")
      let firstResponse = true
      await forEachVoteBatch(row.id, async (vote, answerRows) => {
        const answers = answerRows.map((a) => {
          let optionIds = null
          if (a.option_ids !== null && a.option_ids !== undefined) {
            try {
              const parsed = JSON.parse(a.option_ids)
              if (Array.isArray(parsed)) optionIds = parsed
            } catch {
              optionIds = []
            }
          }
          return {
            questionId: a.question_id,
            optionIds,
            textValue: a.text_value === undefined ? null : a.text_value,
          }
        })
        const item = {
          id: vote.id,
          createdAt: vote.created_at,
          durationMs: vote.duration_ms,
          answers,
        }
        const chunk = (firstResponse ? "" : ",") + JSON.stringify(item)
        firstResponse = false
        if (!res.write(chunk)) await once(res, "drain")
      })
      res.write("]}")
    }
    res.end("]}")
  } catch (err) {
    if (res.headersSent) {
      try {
        res.destroy(err)
      } catch {
        // ignore
      }
      return
    }
    errorToResponseSafe(res, err)
  }
})

router.post("/data/surveys/:id/clear-responses", requireAuth, requireCsrf, requireAdmin, (req, res) => {
  try {
    const id = parseId(req.params.id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    const voteCount = db
      .prepare("SELECT COUNT(*) AS count FROM votes WHERE survey_id = ?")
      .get(id).count
    const tx = db.transaction(() => {
      db.prepare("DELETE FROM votes WHERE survey_id = ?").run(id)
      db.prepare("DELETE FROM passes WHERE survey_id = ?").run(id)
      db.prepare("DELETE FROM challenges WHERE survey_id = ?").run(id)
      db.prepare("UPDATE surveys SET response_count = 0, updated_at = ? WHERE id = ?").run(
        Date.now(),
        id
      )
    })
    tx()
    return res.json({ ok: true, deleted: voteCount })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.post("/login", loginLimiter, loginGlobalLimiter, requireJson, async (req, res) => {
  try {
    const body = req.body
    if (!isPlainObject(body)) throw new HttpError(400, "请求格式不正确", "BAD_REQUEST")
    const mode = body.mode
    const password = body.password
    if (mode !== "admin" && mode !== "temp") {
      throw new HttpError(400, "登录方式无效", "BAD_REQUEST")
    }
    if (typeof password !== "string" || password.length < 1 || password.length > 256) {
      throw new HttpError(400, "请输入密码", "BAD_REQUEST")
    }
    const now = Date.now()

    if (mode === "admin") {
      const username = body.username
      if (typeof username !== "string" || username.length > 128) {
        throw new HttpError(400, "请输入账号", "BAD_REQUEST")
      }
      const usernameOk = safeEqualStr(username, config.adminUsername)
      const passwordOk = safeEqualStr(password, config.adminPassword)
      const ok = usernameOk && passwordOk
      if (!ok) {
        await sleep(250)
        return sendError(res, 401, "账号或密码错误", "INVALID_CREDENTIALS")
      }
      const session = createSession(db, {
        role: "admin",
        ttlMs: config.sessionTtlMs,
      })
      res.setHeader("Set-Cookie", buildSessionCookie(req, session.token, config.sessionTtlMs))
      res.setHeader("Cache-Control", "no-store")
      return res.json({
        csrfToken: session.csrf,
        user: { role: "admin", username: config.adminUsername },
        meta: metaPayload(),
      })
    }

    const lookupKey = tempLookupKey(password)
    const accounts = db
      .prepare(
        `SELECT ta.*, s.title AS survey_title
         FROM temp_accounts ta JOIN surveys s ON s.id = ta.survey_id
         WHERE ta.revoked = 0 AND (ta.expires_at IS NULL OR ta.expires_at > ?)
           AND (ta.lookup_key = ? OR ta.lookup_key IS NULL)`
      )
      .all(now, lookupKey)
    let matched = null
    for (const account of accounts) {
      if (await verifyPasswordAsync(password, account.password_hash)) {
        matched = account
        break
      }
    }
    if (!matched) {
      await sleep(250)
      return sendError(res, 401, "临时密码无效或已过期", "INVALID_CREDENTIALS")
    }
    let ttlMs = config.tempSessionTtlMs
    if (matched.expires_at !== null) {
      ttlMs = Math.min(ttlMs, matched.expires_at - now)
    }
    if (ttlMs <= 0) {
      return sendError(res, 401, "临时密码已过期", "INVALID_CREDENTIALS")
    }
    const session = createSession(db, {
      role: "temp",
      surveyId: matched.survey_id,
      tempAccountId: matched.id,
      ttlMs,
    })
    res.setHeader("Set-Cookie", buildSessionCookie(req, session.token, ttlMs))
    res.setHeader("Cache-Control", "no-store")
    return res.json({
      csrfToken: session.csrf,
      user: {
        role: "temp",
        label: matched.label || "",
        surveyId: matched.survey_id,
        surveyTitle: matched.survey_title,
      },
      meta: metaPayload(),
    })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.post("/logout", requireAuth, requireCsrf, (req, res) => {
  destroySession(db, req.session)
  res.setHeader("Set-Cookie", clearSessionCookie(req))
  return res.json({ ok: true })
})

router.get("/me", requireAuth, (req, res) => {
  res.setHeader("Cache-Control", "no-store")
  return res.json({
    csrfToken: req.session.csrf,
    user: sessionUser(req.session),
    meta: metaPayload(),
  })
})

router.get("/surveys", requireAuth, (req, res) => {
  try {
    const surveyId = req.session.role === "temp" ? req.session.survey_id : null
    res.setHeader("Cache-Control", "no-store")
    return res.json({ surveys: listSurveys({ surveyId }) })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.post("/surveys", requireAuth, requireCsrf, requireAdmin, requireJson, (req, res) => {
  try {
    const parsed = validateSurveyPayload(req.body)
    if (!parsed.ok) return validationError(res, parsed.errors)
    const now = Date.now()
    const tx = db.transaction(() => insertSurvey(parsed.data, now))
    const id = tx()
    res.status(201)
    return res.json(loadSurveyFull(id))
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

function surveyPayloadFromRow(row, questions) {
  return {
    title: row.title,
    intro: row.intro,
    outro: row.outro,
    deadlineAt: row.deadline_at,
    maxResponses: row.max_responses,
    strictIp: row.strict_ip === 1,
    questions: questions.map((q) => {
      const otherIndex = q.options.findIndex((o) => o.allowInput === true)
      return {
        type: q.type,
        title: q.title,
        description: q.description,
        required: q.required,
        maxSelections: q.maxSelections,
        placeholder: q.placeholder,
        options: q.options.map((o) => o.label),
        otherOptionIndex: otherIndex >= 0 ? otherIndex : null,
      }
    }),
  }
}

router.get("/surveys/:id/export-draft", requireAuth, requireAdmin, exportLimiter, (req, res) => {
  try {
    const id = parseId(req.params.id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    if (row.status !== "draft") {
      throw new HttpError(409, "仅草稿状态的问卷可以导出为 JSON", "NOT_DRAFT")
    }
    const questions = loadQuestions(id)
    const payload = {
      format: "aletheia-survey",
      version: 1,
      exportedAt: new Date().toISOString(),
      survey: surveyPayloadFromRow(row, questions),
    }
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader("Content-Type", "application/json; charset=utf-8")
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="aletheia-draft-${row.public_id}.json"`
    )
    return res.send(JSON.stringify(payload, null, 2))
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.post("/surveys/import", requireAuth, requireCsrf, requireAdmin, requireJson, (req, res) => {
  try {
    const body = req.body
    if (!isPlainObject(body) || body.format !== "aletheia-survey") {
      throw new HttpError(400, "JSON 文件格式不正确（缺少 format: aletheia-survey）", "INVALID_IMPORT")
    }
    if (body.version !== 1) {
      throw new HttpError(400, "不支持的问卷 JSON 版本", "INVALID_IMPORT")
    }
    if (!isPlainObject(body.survey)) {
      throw new HttpError(400, "JSON 文件缺少 survey 内容", "INVALID_IMPORT")
    }
    const parsed = validateSurveyPayload(body.survey)
    if (!parsed.ok) return validationError(res, parsed.errors)
    const now = Date.now()
    const tx = db.transaction(() => insertSurvey(parsed.data, now))
    const id = tx()
    res.status(201)
    return res.json(loadSurveyFull(id))
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.post("/surveys/:id/republish", requireAuth, requireCsrf, requireAdmin, requireJson, (req, res) => {
  try {
    const id = parseId(req.params.id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    if (row.status === "draft") {
      throw new HttpError(409, "草稿问卷请使用发布功能", "NOT_DRAFT")
    }
    const body = req.body
    if (!isPlainObject(body) || !isPlainObject(body.survey)) {
      throw new HttpError(400, "请求格式不正确", "BAD_REQUEST")
    }
    const parsed = validateSurveyPayload(body.survey)
    if (!parsed.ok) return validationError(res, parsed.errors)
    const now = Date.now()
    const publishErrors = validatePublishable(
      { deadline_at: parsed.data.deadlineAt, questions: parsed.data.questions },
      now
    )
    if (publishErrors.length > 0) return validationError(res, publishErrors)
    const voteCount = db
      .prepare("SELECT COUNT(*) AS count FROM votes WHERE survey_id = ?")
      .get(id).count
    if (voteCount > 0 && body.confirmReset !== true) {
      throw new HttpError(
        409,
        `该问卷已有 ${voteCount} 份答卷，重新发布将清空全部答卷，请确认`,
        "RESET_CONFIRM_REQUIRED"
      )
    }
    const tx = db.transaction(() => {
      db.prepare("DELETE FROM votes WHERE survey_id = ?").run(id)
      db.prepare("DELETE FROM passes WHERE survey_id = ?").run(id)
      db.prepare("DELETE FROM challenges WHERE survey_id = ?").run(id)
      db.prepare(
        `UPDATE surveys
         SET title = ?, intro = ?, outro = ?, deadline_at = ?, max_responses = ?, strict_ip = ?,
             response_count = 0, status = 'published', published_at = ?, closed_at = NULL, updated_at = ?
         WHERE id = ?`
      ).run(
        parsed.data.title,
        parsed.data.intro,
        parsed.data.outro,
        parsed.data.deadlineAt,
        parsed.data.maxResponses,
        parsed.data.strictIp ? 1 : 0,
        now,
        now,
        id
      )
      replaceQuestions(id, parsed.data.questions)
    })
    tx()
    return res.json(loadSurveyFull(id))
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.get("/surveys/:id", requireAuth, (req, res) => {
  try {
    const id = parseId(req.params.id)
    assertSurveyAccess(req, id)
    const full = loadSurveyFull(id)
    if (!full) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    res.setHeader("Cache-Control", "no-store")
    return res.json(full)
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.put("/surveys/:id", requireAuth, requireCsrf, requireAdmin, requireJson, (req, res) => {
  try {
    const id = parseId(req.params.id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    if (row.status !== "draft") {
      throw new HttpError(409, "仅草稿状态的问卷可以编辑", "NOT_DRAFT")
    }
    const parsed = validateSurveyPayload(req.body)
    if (!parsed.ok) return validationError(res, parsed.errors)
    const now = Date.now()
    const tx = db.transaction(() => updateDraftSurvey(id, parsed.data, now))
    tx()
    return res.json(loadSurveyFull(id))
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.post("/surveys/:id/publish", requireAuth, requireCsrf, requireAdmin, (req, res) => {
  try {
    const id = parseId(req.params.id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    if (row.status !== "draft") {
      throw new HttpError(409, "只有草稿状态的问卷可以发布", "NOT_DRAFT")
    }
    const questions = loadQuestions(id)
    const errors = validatePublishable({ ...row, questions }, Date.now())
    if (errors.length > 0) return validationError(res, errors)
    const now = Date.now()
    db.prepare(
      "UPDATE surveys SET status = 'published', published_at = ?, updated_at = ? WHERE id = ?"
    ).run(now, now, id)
    return res.json(loadSurveyFull(id))
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.post("/surveys/:id/close", requireAuth, requireCsrf, requireAdmin, (req, res) => {
  try {
    const id = parseId(req.params.id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    if (row.status === "draft") {
      throw new HttpError(409, "草稿状态的问卷无需结束", "NOT_PUBLISHED")
    }
    if (row.status !== "closed") {
      const now = Date.now()
      db.prepare(
        "UPDATE surveys SET status = 'closed', closed_at = ?, updated_at = ? WHERE id = ?"
      ).run(now, now, id)
    }
    return res.json(loadSurveyFull(id))
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.patch(
  "/surveys/:id/settings",
  requireAuth,
  requireCsrf,
  requireAdmin,
  requireJson,
  (req, res) => {
    try {
      const id = parseId(req.params.id)
      const row = getSurveyById(id)
      if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
      if (row.status !== "published") {
        throw new HttpError(409, "仅已发布且未手动结束的问卷可以修改结束设置", "INVALID_STATE")
      }
      const parsed = validateSettingsPayload(req.body, row, Date.now())
      if (!parsed.ok) return validationError(res, parsed.errors)
      const now = Date.now()
      const nextDeadlineAt =
        parsed.data.deadlineAt !== undefined ? parsed.data.deadlineAt : row.deadline_at
      const nextMax =
        parsed.data.maxResponses !== undefined ? parsed.data.maxResponses : row.max_responses
      db.prepare(
        "UPDATE surveys SET deadline_at = ?, max_responses = ?, updated_at = ? WHERE id = ?"
      ).run(nextDeadlineAt, nextMax, now, id)
      return res.json(loadSurveyFull(id))
    } catch (err) {
      return errorToResponseSafe(res, err)
    }
  }
)

router.delete("/surveys/:id", requireAuth, requireCsrf, requireAdmin, (req, res) => {
  try {
    const id = parseId(req.params.id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    const tx = db.transaction(() => {
      db.prepare("DELETE FROM admin_sessions WHERE survey_id = ? AND role = 'temp'").run(id)
      db.prepare("DELETE FROM surveys WHERE id = ?").run(id)
    })
    tx()
    return res.json({ ok: true })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.get("/surveys/:id/stats", requireAuth, (req, res) => {
  try {
    const id = parseId(req.params.id)
    assertSurveyAccess(req, id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    const questions = loadQuestions(id)
    const agg = db
      .prepare(
        `SELECT COUNT(*) AS count, AVG(duration_ms) AS avg_duration,
                MIN(created_at) AS first_at, MAX(created_at) AS last_at
         FROM votes WHERE survey_id = ?`
      )
      .get(id)
    const total = agg.count
    const durations = db
      .prepare("SELECT duration_ms FROM votes WHERE survey_id = ? AND duration_ms IS NOT NULL ORDER BY duration_ms ASC")
      .all(id)
      .map((r) => r.duration_ms)
    const durationBuckets = [
      { label: "10 秒内", min: 0, max: 10_000 },
      { label: "10-30 秒", min: 10_000, max: 30_000 },
      { label: "30-60 秒", min: 30_000, max: 60_000 },
      { label: "1-3 分钟", min: 60_000, max: 180_000 },
      { label: "3-10 分钟", min: 180_000, max: 600_000 },
      { label: "10 分钟以上", min: 600_000, max: Number.POSITIVE_INFINITY },
    ].map((bucket) => ({
      label: bucket.label,
      count: durations.filter((d) => d >= bucket.min && d < bucket.max).length,
    }))
    const minDurationMs = durations.length > 0 ? durations[0] : null
    const maxDurationMs = durations.length > 0 ? durations[durations.length - 1] : null
    const medianDurationMs =
      durations.length > 0 ? durations[Math.floor(durations.length / 2)] : null
    const stmtTally = db.prepare(
      `SELECT va.option_ids FROM vote_answers va
       JOIN votes v ON v.id = va.vote_id
       WHERE v.survey_id = ? AND va.question_id = ? AND va.option_ids IS NOT NULL`
    )
    const stmtAnsweredChoice = db.prepare(
      `SELECT COUNT(*) AS count FROM vote_answers va
       JOIN votes v ON v.id = va.vote_id
       WHERE v.survey_id = ? AND va.question_id = ? AND va.option_ids IS NOT NULL`
    )
    const stmtAnsweredText = db.prepare(
      `SELECT COUNT(*) AS count FROM vote_answers va
       JOIN votes v ON v.id = va.vote_id
       WHERE v.survey_id = ? AND va.question_id = ? AND va.text_value IS NOT NULL AND va.text_value <> ''`
    )

    const questionStats = questions.map((q) => {
      const base = {
        id: q.id,
        position: q.position,
        type: q.type,
        title: q.title,
        description: q.description,
        required: q.required,
        maxSelections: q.maxSelections,
      }
      if (q.type === "single" || q.type === "multiple") {
        const answeredCount = stmtAnsweredChoice.get(id, q.id).count
        const counts = new Map(q.options.map((o) => [o.id, 0]))
        for (const r of stmtTally.all(id, q.id)) {
          let ids = []
          try {
            ids = JSON.parse(r.option_ids)
          } catch {
            ids = []
          }
          if (!Array.isArray(ids)) continue
          for (const oid of ids) {
            if (counts.has(oid)) counts.set(oid, counts.get(oid) + 1)
          }
        }
        return {
          ...base,
          answeredCount,
          unansweredCount: Math.max(0, total - answeredCount),
          answeredPercent: total > 0 ? (answeredCount / total) * 100 : 0,
          options: q.options.map((o) => {
            const count = counts.get(o.id) || 0
            return {
              id: o.id,
              label: o.label,
              allowInput: o.allowInput === true,
              count,
              percentOfResponses: total > 0 ? (count / total) * 100 : 0,
              percentOfAnswered: answeredCount > 0 ? (count / answeredCount) * 100 : 0,
            }
          }),
        }
      }
      const answeredCount = stmtAnsweredText.get(id, q.id).count
      return {
        ...base,
        answeredCount,
        unansweredCount: Math.max(0, total - answeredCount),
        answeredPercent: total > 0 ? (answeredCount / total) * 100 : 0,
      }
    })

    const timeline = []
    if (total > 0 && agg.first_at !== null && agg.last_at !== null) {
      const span = Math.max(0, agg.last_at - agg.first_at)
      const bucketMs = Math.max(
        3_600_000,
        Math.ceil(Math.max(span, 1) / 28 / 3_600_000) * 3_600_000
      )
      const rows = db
        .prepare(
          `SELECT CAST(created_at / ? AS INTEGER) * ? AS bucket, COUNT(*) AS count
           FROM votes WHERE survey_id = ? GROUP BY bucket ORDER BY bucket ASC`
        )
        .all(bucketMs, bucketMs, id)
      if (rows.length > 0) {
        const countMap = new Map(rows.map((r) => [r.bucket, r.count]))
        const firstBucket = rows[0].bucket
        const lastBucket = rows[rows.length - 1].bucket
        let bucket = firstBucket
        let guard = 0
        while (bucket <= lastBucket && guard < 60) {
          timeline.push({ start: bucket, count: countMap.get(bucket) || 0 })
          bucket += bucketMs
          guard++
        }
      }
    }
    res.setHeader("Cache-Control", "no-store")
    return res.json({
      survey: { ...surveySummary(row), questionCount: questions.length },
      totals: {
        responses: total,
        avgDurationMs: agg.avg_duration === null ? null : Math.round(agg.avg_duration),
        minDurationMs,
        maxDurationMs,
        medianDurationMs,
        durationBuckets,
        firstAt: agg.first_at,
        lastAt: agg.last_at,
        timeline,
      },
      questions: questionStats,
    })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.get("/surveys/:id/questions/:questionId/text", requireAuth, (req, res) => {
  try {
    const id = parseId(req.params.id)
    assertSurveyAccess(req, id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    const questionId = parseId(req.params.questionId, "题目不存在")
    const question = db
      .prepare("SELECT * FROM questions WHERE id = ? AND survey_id = ?")
      .get(questionId, id)
    if (!question) throw new HttpError(404, "题目不存在", "NOT_FOUND")
    if (question.type !== "text" && question.type !== "textarea") {
      const hasOtherInput = db
        .prepare("SELECT 1 FROM options WHERE question_id = ? AND allow_input = 1 LIMIT 1")
        .get(questionId)
      if (!hasOtherInput) {
        throw new HttpError(400, "该题目没有可查看的文本内容", "BAD_REQUEST")
      }
    }
    const { page, pageSize, offset } = parsePagination(req.query, 10, 50)
    const rawQ = typeof req.query.q === "string" ? req.query.q : ""
    const q = sanitizeText(rawQ, 100)

    let items
    let total
    if (q) {
      const escaped = q.replace(/[\\%_]/g, "\\$&")
      const pattern = `%${escaped}%`
      total = db
        .prepare(
          `SELECT COUNT(*) AS count FROM vote_answers va
           JOIN votes v ON v.id = va.vote_id
           WHERE v.survey_id = ? AND va.question_id = ?
             AND va.text_value IS NOT NULL AND va.text_value <> ''
             AND va.text_value LIKE ? ESCAPE '\\'`
        )
        .get(id, questionId, pattern).count
      items = db
        .prepare(
          `SELECT va.text_value AS text, v.created_at AS createdAt, v.id AS voteId
           FROM vote_answers va JOIN votes v ON v.id = va.vote_id
           WHERE v.survey_id = ? AND va.question_id = ?
             AND va.text_value IS NOT NULL AND va.text_value <> ''
             AND va.text_value LIKE ? ESCAPE '\\'
           ORDER BY v.id DESC LIMIT ? OFFSET ?`
        )
        .all(id, questionId, pattern, pageSize, offset)
    } else {
      total = db
        .prepare(
          `SELECT COUNT(*) AS count FROM vote_answers va
           JOIN votes v ON v.id = va.vote_id
           WHERE v.survey_id = ? AND va.question_id = ?
             AND va.text_value IS NOT NULL AND va.text_value <> ''`
        )
        .get(id, questionId).count
      items = db
        .prepare(
          `SELECT va.text_value AS text, v.created_at AS createdAt, v.id AS voteId
           FROM vote_answers va JOIN votes v ON v.id = va.vote_id
           WHERE v.survey_id = ? AND va.question_id = ?
             AND va.text_value IS NOT NULL AND va.text_value <> ''
           ORDER BY v.id DESC LIMIT ? OFFSET ?`
        )
        .all(id, questionId, pageSize, offset)
    }
    res.setHeader("Cache-Control", "no-store")
    return res.json({ items, total, page, pageSize })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.get("/surveys/:id/responses", requireAuth, (req, res) => {
  try {
    const id = parseId(req.params.id)
    assertSurveyAccess(req, id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    const { page, pageSize, offset } = parsePagination(req.query, 20, 100)
    const total = db.prepare("SELECT COUNT(*) AS count FROM votes WHERE survey_id = ?").get(id).count
    const items = db
      .prepare(
        `SELECT id, created_at AS createdAt, duration_ms AS durationMs
         FROM votes WHERE survey_id = ? ORDER BY id DESC LIMIT ? OFFSET ?`
      )
      .all(id, pageSize, offset)
    res.setHeader("Cache-Control", "no-store")
    return res.json({ items, total, page, pageSize })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.get("/surveys/:id/responses/:voteId", requireAuth, (req, res) => {
  try {
    const id = parseId(req.params.id)
    assertSurveyAccess(req, id)
    const voteId = parseId(req.params.voteId, "答卷不存在")
    const vote = db
      .prepare("SELECT * FROM votes WHERE id = ? AND survey_id = ?")
      .get(voteId, id)
    if (!vote) throw new HttpError(404, "答卷不存在", "NOT_FOUND")
    const questions = loadQuestions(id)
    const answerRows = db
      .prepare("SELECT question_id, option_ids, text_value FROM vote_answers WHERE vote_id = ?")
      .all(voteId)
    const answerMap = new Map(answerRows.map((a) => [a.question_id, a]))
    const answers = questions.map((q) => {
      const a = answerMap.get(q.id)
      if (q.type === "single" || q.type === "multiple") {
        let optionIds = []
        if (a && a.option_ids) {
          try {
            const parsed = JSON.parse(a.option_ids)
            if (Array.isArray(parsed)) optionIds = parsed
          } catch {
            optionIds = []
          }
        }
        const labelMap = new Map(q.options.map((o) => [o.id, o.label]))
        const labels = optionIds.map((oid) => labelMap.get(oid)).filter((v) => v !== undefined)
        return {
          questionId: q.id,
          title: q.title,
          type: q.type,
          required: q.required,
          answered: optionIds.length > 0,
          optionIds,
          labels,
          text: a && typeof a.text_value === "string" ? a.text_value : null,
        }
      }
      const text = a && typeof a.text_value === "string" ? a.text_value : null
      return {
        questionId: q.id,
        title: q.title,
        type: q.type,
        required: q.required,
        answered: Boolean(text),
        optionIds: [],
        labels: [],
        text,
      }
    })
    res.setHeader("Cache-Control", "no-store")
    return res.json({
      response: {
        id: vote.id,
        createdAt: vote.created_at,
        durationMs: vote.duration_ms,
        answers,
      },
    })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

router.delete(
  "/surveys/:id/responses/:voteId",
  requireAuth,
  requireCsrf,
  requireAdmin,
  (req, res) => {
    try {
      const id = parseId(req.params.id)
      const voteId = parseId(req.params.voteId, "答卷不存在")
      const vote = db
        .prepare("SELECT id FROM votes WHERE id = ? AND survey_id = ?")
        .get(voteId, id)
      if (!vote) throw new HttpError(404, "答卷不存在", "NOT_FOUND")
      const tx = db.transaction(() => {
        db.prepare("DELETE FROM votes WHERE id = ?").run(voteId)
        db.prepare(
          "UPDATE surveys SET response_count = MAX(response_count - 1, 0) WHERE id = ?"
        ).run(id)
      })
      tx()
      return res.json({ ok: true })
    } catch (err) {
      return errorToResponseSafe(res, err)
    }
  }
)

function csvCell(value) {
  let s = value === null || value === undefined ? "" : String(value)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

async function forEachVoteBatch(surveyId, handler) {
  const batchSize = 500
  const stmtVotes = db.prepare(
    "SELECT id, created_at, duration_ms FROM votes WHERE survey_id = ? AND id > ? ORDER BY id ASC LIMIT ?"
  )
  let afterId = 0
  while (true) {
    const votes = stmtVotes.all(surveyId, afterId, batchSize)
    if (votes.length === 0) break
    const ids = votes.map((v) => v.id)
    const placeholders = ids.map(() => "?").join(",")
    const answerRows = db
      .prepare(
        `SELECT vote_id, question_id, option_ids, text_value
         FROM vote_answers WHERE vote_id IN (${placeholders}) ORDER BY vote_id ASC, id ASC`
      )
      .all(...ids)
    const grouped = new Map()
    for (const answer of answerRows) {
      let list = grouped.get(answer.vote_id)
      if (!list) {
        list = []
        grouped.set(answer.vote_id, list)
      }
      list.push(answer)
    }
    for (const vote of votes) {
      await handler(vote, grouped.get(vote.id) || [])
    }
    afterId = votes[votes.length - 1].id
    if (votes.length < batchSize) break
  }
}

router.get("/surveys/:id/export", requireAuth, exportLimiter, async (req, res) => {
  try {
    const id = parseId(req.params.id)
    assertSurveyAccess(req, id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    const format = String(req.query.format || "csv").toLowerCase()
    if (format !== "csv" && format !== "json") {
      throw new HttpError(400, "导出格式仅支持 csv 或 json", "BAD_REQUEST")
    }
    const questions = loadQuestions(id)
    const optionMaps = questions.map((q) => new Map(q.options.map((o) => [o.id, o.label])))
    res.setHeader("Cache-Control", "no-store")
    res.setHeader("X-Content-Type-Options", "nosniff")
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="aletheia-${row.public_id}.${format}"`
    )

    if (format === "csv") {
      res.setHeader("Content-Type", "text/csv; charset=utf-8")
      res.write("\uFEFF")
      const header = ["答卷编号", "提交时间(UTC)", "用时(秒)"]
      questions.forEach((q, i) => header.push(`Q${i + 1} ${q.title.replace(/[\r\n]+/g, " ")}`))
      res.write(header.map(csvCell).join(",") + "\r\n")

      await forEachVoteBatch(id, async (vote, answerRows) => {
        const answers = new Map(answerRows.map((a) => [a.question_id, a]))
        const cells = [
          String(vote.id),
          new Date(vote.created_at).toISOString(),
          vote.duration_ms === null ? "" : (vote.duration_ms / 1000).toFixed(1),
        ]
        questions.forEach((q, qi) => {
          const a = answers.get(q.id)
          if (!a) {
            cells.push("")
            return
          }
          if (q.type === "single" || q.type === "multiple") {
            let ids = []
            try {
              const parsed = JSON.parse(a.option_ids || "[]")
              if (Array.isArray(parsed)) ids = parsed
            } catch {
              ids = []
            }
            const map = optionMaps[qi]
            const parts = ids.map((oid) => map.get(oid) || "").filter(Boolean)
            if (a.text_value) parts.push(`其他：${a.text_value}`)
            cells.push(parts.join(" | "))
          } else {
            cells.push(a.text_value || "")
          }
        })
        if (!res.write(cells.map(csvCell).join(",") + "\r\n")) {
          await once(res, "drain")
        }
      })
      res.end()
      return
    }

    res.setHeader("Content-Type", "application/json; charset=utf-8")
    const meta = {
      exportedAt: new Date().toISOString(),
      survey: surveySummary(row),
      questions: questions.map((q) => ({
        id: q.id,
        position: q.position,
        type: q.type,
        title: q.title,
        description: q.description,
        required: q.required,
        maxSelections: q.maxSelections,
        options: q.options.map((o) => ({ id: o.id, label: o.label })),
      })),
    }
    res.write(`{"exportedAt":${JSON.stringify(meta.exportedAt)},"survey":${JSON.stringify(meta.survey)},"questions":${JSON.stringify(meta.questions)},"responses":[`)
    let first = true
    await forEachVoteBatch(id, async (vote, answerRows) => {
      const answers = new Map(answerRows.map((a) => [a.question_id, a]))
      const answerList = questions.map((q, qi) => {
        const a = answers.get(q.id)
        if (q.type === "single" || q.type === "multiple") {
          let ids = []
          try {
            const parsed = JSON.parse(a?.option_ids || "[]")
            if (Array.isArray(parsed)) ids = parsed
          } catch {
            ids = []
          }
          const map = optionMaps[qi]
          return {
            questionId: q.id,
            type: q.type,
            optionIds: ids,
            labels: ids.map((oid) => map.get(oid) || "").filter(Boolean),
            otherText: a && typeof a.text_value === "string" ? a.text_value : null,
          }
        }
        return {
          questionId: q.id,
          type: q.type,
          text: a && typeof a.text_value === "string" ? a.text_value : null,
        }
      })
      const item = {
        id: vote.id,
        createdAt: new Date(vote.created_at).toISOString(),
        durationMs: vote.duration_ms,
        answers: answerList,
      }
      const chunk = (first ? "" : ",") + JSON.stringify(item)
      first = false
      if (!res.write(chunk)) await once(res, "drain")
    })
    res.end("]}")
  } catch (err) {
    if (res.headersSent) {
      try {
        res.destroy(err)
      } catch {
        // ignore
      }
      return
    }
    errorToResponseSafe(res, err)
  }
})

router.get("/surveys/:id/temp-accounts", requireAuth, requireAdmin, (req, res) => {
  try {
    const id = parseId(req.params.id)
    const row = getSurveyById(id)
    if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    const now = Date.now()
    const accounts = db
      .prepare(
        `SELECT id, label, created_at AS createdAt, expires_at AS expiresAt, revoked
         FROM temp_accounts WHERE survey_id = ? ORDER BY id DESC`
      )
      .all(id)
      .map((a) => ({
        id: a.id,
        label: a.label,
        createdAt: a.createdAt,
        expiresAt: a.expiresAt,
        status:
          a.revoked === 1
            ? "revoked"
            : a.expiresAt !== null && a.expiresAt <= now
              ? "expired"
              : "active",
      }))
    res.setHeader("Cache-Control", "no-store")
    return res.json({ accounts })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

const TEMP_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789"

function generateTempPassword() {
  const groups = []
  for (let g = 0; g < 3; g++) {
    let part = ""
    for (let i = 0; i < 4; i++) {
      part += TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)]
    }
    groups.push(part)
  }
  return groups.join("-")
}

router.post(
  "/surveys/:id/temp-accounts",
  requireAuth,
  requireCsrf,
  requireAdmin,
  requireJson,
  (req, res) => {
    try {
      const id = parseId(req.params.id)
      const row = getSurveyById(id)
      if (!row) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
      const parsed = validateTempAccountPayload(req.body, Date.now())
      if (!parsed.ok) return validationError(res, parsed.errors)
      const now = Date.now()
      const activeCount = db
        .prepare(
          `SELECT COUNT(*) AS count FROM temp_accounts
           WHERE survey_id = ? AND revoked = 0 AND (expires_at IS NULL OR expires_at > ?)`
        )
        .get(id, now).count
      if (activeCount >= 100) {
        throw new HttpError(400, "该问卷的临时账户数量已达上限（100）", "LIMIT_REACHED")
      }
      const password = parsed.data.password || generateTempPassword()
      const passwordHash = hashPassword(password)
      const lookupKey = tempLookupKey(password)
      const info = db
        .prepare(
          `INSERT INTO temp_accounts (survey_id, label, password_hash, lookup_key, created_at, expires_at, revoked)
           VALUES (?, ?, ?, ?, ?, ?, 0)`
        )
        .run(id, parsed.data.label || "临时查看者", passwordHash, lookupKey, now, parsed.data.expiresAt)
      res.status(201)
      return res.json({
        account: {
          id: Number(info.lastInsertRowid),
          label: parsed.data.label || "临时查看者",
          createdAt: now,
          expiresAt: parsed.data.expiresAt,
          status: "active",
        },
        password,
      })
    } catch (err) {
      return errorToResponseSafe(res, err)
    }
  }
)

router.delete("/temp-accounts/:id", requireAuth, requireCsrf, requireAdmin, (req, res) => {
  try {
    const id = parseId(req.params.id, "临时账户不存在")
    const account = db.prepare("SELECT id FROM temp_accounts WHERE id = ?").get(id)
    if (!account) throw new HttpError(404, "临时账户不存在", "NOT_FOUND")
    const tx = db.transaction(() => {
      db.prepare("DELETE FROM admin_sessions WHERE temp_account_id = ?").run(id)
      db.prepare("DELETE FROM temp_accounts WHERE id = ?").run(id)
    })
    tx()
    return res.json({ ok: true })
  } catch (err) {
    return errorToResponseSafe(res, err)
  }
})

function errorToResponseSafe(res, err) {
  if (res.headersSent) return
  if (err instanceof HttpError) {
    return sendError(res, err.status, err.message, err.code, err.details)
  }
  console.error("[admin error]", err)
  return sendError(res, 500, "服务器内部错误", "INTERNAL_ERROR")
}
