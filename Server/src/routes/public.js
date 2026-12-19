import { randomBytes } from "node:crypto"
import express from "express"
import { config } from "../config.js"
import { db } from "../db.js"
import { generateChallengeData, renderSequencePng } from "../captcha.js"
import {
  createRateLimiter,
  deviceHash,
  ipHash,
  randomToken,
  requireJson,
  safeEqualStr,
  sha256Hex,
  uaHash,
} from "../security.js"
import {
  formatQuestionForPublic,
  loadQuestions,
  surveyState,
} from "../surveyService.js"
import { HttpError, errorToResponse, isPlainObject } from "../utils.js"
import { validateAnswers } from "../validation.js"

export const router = express.Router()

const challengeLimiter = createRateLimiter({
  windowMs: 60_000,
  max: config.rate.challengePerMin,
  name: "challenge",
})
const verifyLimiter = createRateLimiter({
  windowMs: 60_000,
  max: config.rate.verifyPerMin,
  name: "verify",
})
const submitLimiter = createRateLimiter({
  windowMs: 60_000,
  max: config.rate.submitPerMin,
  name: "submit",
})
const globalKey = () => "global"
const challengeGlobalLimiter = createRateLimiter({
  windowMs: 60_000,
  max: config.rate.challengeGlobalPerMin,
  name: "challenge-global",
  keyFn: globalKey,
})
const verifyGlobalLimiter = createRateLimiter({
  windowMs: 60_000,
  max: config.rate.verifyGlobalPerMin,
  name: "verify-global",
  keyFn: globalKey,
})
const submitGlobalLimiter = createRateLimiter({
  windowMs: 60_000,
  max: config.rate.submitGlobalPerMin,
  name: "submit-global",
  keyFn: globalKey,
})

const PUBLIC_ID_RE = /^[A-Za-z0-9_-]{6,32}$/
const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/
const CHALLENGE_ID_RE = /^[a-f0-9]{16,64}$/
const OPTION_ID_RE = /^[a-f0-9]{8}$/
const NONCE_RE = /^[A-Za-z0-9]{1,40}$/
const PASS_RE = /^[A-Za-z0-9_-]{20,120}$/

const stmtSurveyByPid = db.prepare("SELECT * FROM surveys WHERE public_id = ?")
const stmtChallengeById = db.prepare("SELECT * FROM challenges WHERE id = ?")
const stmtDeleteChallengesForDevice = db.prepare(
  "DELETE FROM challenges WHERE survey_id = ? AND device_hash = ? AND used = 0"
)
const stmtInsertChallenge = db.prepare(
  `INSERT INTO challenges (id, survey_id, device_hash, answer, pow_salt, pow_difficulty, created_at, expires_at, attempts, used, ip_hash)
   VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`
)
const stmtCountOutstandingByIp = db.prepare(
  "SELECT COUNT(*) AS count FROM challenges WHERE ip_hash = ? AND expires_at > ?"
)
const stmtBumpAttempts = db.prepare(
  "UPDATE challenges SET attempts = attempts + 1 WHERE id = ? AND used = 0 AND attempts < ?"
)
const stmtMarkChallengeUsed = db.prepare("UPDATE challenges SET used = 1 WHERE id = ?")
const stmtConsumeChallenge = db.prepare(
  "DELETE FROM challenges WHERE id = ? AND used = 0 AND expires_at > ?"
)
const stmtInsertPass = db.prepare(
  `INSERT INTO passes (token_hash, survey_id, device_hash, challenge_id, created_at, expires_at, used)
   VALUES (?, ?, ?, ?, ?, ?, 0)`
)
const stmtPassByHash = db.prepare("SELECT * FROM passes WHERE token_hash = ?")
const stmtDeviceVote = db.prepare(
  "SELECT 1 FROM votes WHERE survey_id = ? AND device_hash = ? LIMIT 1"
)
const stmtIpVote = db.prepare(
  "SELECT 1 FROM votes WHERE survey_id = ? AND ip_hash = ? LIMIT 1"
)
const stmtInsertVote = db.prepare(
  `INSERT INTO votes (survey_id, device_hash, ip_hash, ua_hash, created_at, duration_ms)
   VALUES (?, ?, ?, ?, ?, ?)`
)
const stmtInsertAnswer = db.prepare(
  `INSERT INTO vote_answers (vote_id, question_id, option_ids, text_value)
   VALUES (?, ?, ?, ?)`
)
const stmtIncrementCount = db.prepare(
  "UPDATE surveys SET response_count = response_count + 1 WHERE id = ?"
)
const stmtUsePass = db.prepare("UPDATE passes SET used = 1 WHERE token_hash = ?")

function validPid(publicId) {
  return typeof publicId === "string" && PUBLIC_ID_RE.test(publicId)
}

function closedMessage(reason) {
  if (reason === "deadline") return "问卷已截止"
  if (reason === "quota") return "问卷已达到最大份数"
  if (reason === "manual") return "问卷已结束"
  return "问卷已结束"
}

function requireOpenSurvey(publicId) {
  if (!validPid(publicId)) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
  const survey = stmtSurveyByPid.get(publicId)
  if (!survey || survey.status === "draft") {
    throw new HttpError(404, "问卷不存在或未发布", "NOT_FOUND")
  }
  const { state, reason } = surveyState(survey)
  if (state !== "open") {
    throw new HttpError(410, closedMessage(reason), "CLOSED", { closedReason: reason })
  }
  return survey
}

router.get("/surveys/:publicId", (req, res) => {
  const publicId = req.params.publicId
  if (!validPid(publicId)) {
    return res.status(404).json({ error: "问卷不存在或未发布", code: "NOT_FOUND" })
  }
  const survey = stmtSurveyByPid.get(publicId)
  if (!survey || survey.status === "draft") {
    return res.status(404).json({ error: "问卷不存在或未发布", code: "NOT_FOUND" })
  }
  const { state, reason } = surveyState(survey)
  res.setHeader("Cache-Control", "no-store")
  if (state !== "open") {
    return res.json({
      id: survey.public_id,
      title: survey.title,
      state: "closed",
      closedReason: reason,
      message: closedMessage(reason),
      outro: survey.outro || "",
    })
  }
  const questions = loadQuestions(survey.id).map(formatQuestionForPublic)
  return res.json({
    id: survey.public_id,
    title: survey.title,
    intro: survey.intro,
    outro: survey.outro,
    state: "open",
    questionCount: questions.length,
    questions,
  })
})

router.get("/surveys/:publicId/status", (req, res) => {
  try {
    const publicId = req.params.publicId
    if (!validPid(publicId)) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    const survey = stmtSurveyByPid.get(publicId)
    if (!survey || survey.status === "draft") {
      throw new HttpError(404, "问卷不存在或未发布", "NOT_FOUND")
    }
    const deviceId = req.query.deviceId
    if (typeof deviceId !== "string" || !DEVICE_ID_RE.test(deviceId)) {
      throw new HttpError(400, "设备标识无效", "INVALID_DEVICE")
    }
    const devHash = deviceHash(survey.public_id, deviceId)
    let submitted = Boolean(stmtDeviceVote.get(survey.id, devHash))
    if (!submitted && survey.strict_ip === 1) {
      const ip = req.ip || req.socket?.remoteAddress || "unknown"
      submitted = Boolean(stmtIpVote.get(survey.id, ipHash(survey.public_id, ip)))
    }
    res.setHeader("Cache-Control", "no-store")
    return res.json({ submitted })
  } catch (err) {
    return errorToResponse(res, err)
  }
})

router.post(
  "/surveys/:publicId/challenge",
  challengeLimiter,
  challengeGlobalLimiter,
  requireJson,
  (req, res, next) => {
  try {
    const survey = requireOpenSurvey(req.params.publicId)
    const body = req.body
    if (!isPlainObject(body) || typeof body.deviceId !== "string" || !DEVICE_ID_RE.test(body.deviceId)) {
      throw new HttpError(400, "设备标识无效", "INVALID_DEVICE")
    }
    const devHash = deviceHash(survey.public_id, body.deviceId)
    const now = Date.now()
    const ipH = ipHash(survey.public_id, req.ip || req.socket?.remoteAddress || "unknown")
    const outstanding = stmtCountOutstandingByIp.get(ipH, now).count
    if (outstanding >= config.challengeMaxOutstandingPerIp) {
      throw new HttpError(429, "当前网络待处理的验证过多，请稍后再试", "CHALLENGE_BUSY")
    }
    const data = generateChallengeData()
    const png = renderSequencePng(data.sequence)
    const id = randomBytes(16).toString("hex")
    const expiresAt = now + config.challengeTtlMs
    const powSalt = randomBytes(16).toString("hex")

    const tx = db.transaction(() => {
      stmtDeleteChallengesForDevice.run(survey.id, devHash)
      stmtInsertChallenge.run(
        id,
        survey.id,
        devHash,
        data.answer,
        powSalt,
        config.powDifficulty,
        now,
        expiresAt,
        ipH
      )
    })
    tx()

    res.setHeader("Cache-Control", "no-store")
    return res.json({
      challengeId: id,
      image: `data:image/png;base64,${png.toString("base64")}`,
      options: data.options,
      pow: { salt: powSalt, difficulty: config.powDifficulty },
      expiresInMs: config.challengeTtlMs,
      sequenceLength: 3,
    })
  } catch (err) {
    return errorToResponse(res, err)
  }
})

router.post("/surveys/:publicId/verify", verifyLimiter, verifyGlobalLimiter, requireJson, (req, res, next) => {
  try {
    const survey = requireOpenSurvey(req.params.publicId)
    const body = req.body
    if (!isPlainObject(body)) throw new HttpError(400, "请求格式不正确", "BAD_REQUEST")
    const { deviceId, challengeId, answer, nonce } = body
    if (typeof deviceId !== "string" || !DEVICE_ID_RE.test(deviceId)) {
      throw new HttpError(400, "设备标识无效", "INVALID_DEVICE")
    }
    if (typeof challengeId !== "string" || !CHALLENGE_ID_RE.test(challengeId)) {
      throw new HttpError(400, "验证编号无效", "CHALLENGE_INVALID")
    }
    if (!Array.isArray(answer) || answer.length !== 3 || !answer.every((v) => typeof v === "string" && OPTION_ID_RE.test(v))) {
      throw new HttpError(400, "验证答案格式不正确", "CHALLENGE_INVALID")
    }
    if (typeof nonce !== "string" || !NONCE_RE.test(nonce)) {
      throw new HttpError(400, "工作量证明格式不正确", "CHALLENGE_INVALID")
    }

    const devHash = deviceHash(survey.public_id, deviceId)
    const challenge = stmtChallengeById.get(challengeId)
    const now = Date.now()

    if (
      !challenge ||
      challenge.survey_id !== survey.id ||
      !safeEqualStr(challenge.device_hash, devHash)
    ) {
      throw new HttpError(400, "验证已失效，请刷新重试", "CHALLENGE_EXPIRED")
    }
    if (challenge.used === 1 || challenge.expires_at <= now || challenge.attempts >= config.challengeMaxAttempts) {
      stmtMarkChallengeUsed.run(challenge.id)
      throw new HttpError(400, "验证已失效，请刷新重试", "CHALLENGE_EXPIRED")
    }
    if (now - challenge.created_at < config.minVerifyMs) {
      throw new HttpError(400, "操作过快，请稍后再试", "CHALLENGE_FAILED")
    }

    const bumped = stmtBumpAttempts.run(challenge.id, config.challengeMaxAttempts)
    if (bumped.changes !== 1) {
      throw new HttpError(400, "验证已失效，请刷新重试", "CHALLENGE_EXPIRED")
    }
    const nextAttempts = challenge.attempts + 1

    const answerStr = answer.join(",")
    const answerOk = safeEqualStr(answerStr, challenge.answer)
    let powOk = false
    if (answerOk) {
      const hash = sha256Hex(`${challenge.pow_salt}:${answerStr}:${nonce}`)
      powOk = hash.startsWith("0".repeat(challenge.pow_difficulty))
    }
    if (!answerOk || !powOk) {
      if (nextAttempts >= config.challengeMaxAttempts) {
        stmtMarkChallengeUsed.run(challenge.id)
        throw new HttpError(400, "尝试次数过多，请刷新验证", "CHALLENGE_EXPIRED")
      }
      throw new HttpError(400, "验证未通过，请再试一次", "CHALLENGE_FAILED")
    }

    const pass = randomToken(32)
    const expiresAt = now + config.passTtlMs
    const tx = db.transaction(() => {
      const consumed = stmtConsumeChallenge.run(challenge.id, now)
      if (consumed.changes !== 1) {
        throw new HttpError(400, "验证已失效，请刷新重试", "CHALLENGE_EXPIRED")
      }
      stmtInsertPass.run(sha256Hex(pass), survey.id, devHash, challenge.id, now, expiresAt)
    })
    tx()

    res.setHeader("Cache-Control", "no-store")
    return res.json({ pass, expiresAt })
  } catch (err) {
    return errorToResponse(res, err)
  }
})

router.post("/surveys/:publicId/submit", submitLimiter, submitGlobalLimiter, requireJson, (req, res, next) => {
  try {
    if (!validPid(req.params.publicId)) throw new HttpError(404, "问卷不存在", "NOT_FOUND")
    const body = req.body
    if (!isPlainObject(body)) throw new HttpError(400, "请求格式不正确", "BAD_REQUEST")
    const { deviceId, pass, answers } = body
    if (typeof deviceId !== "string" || !DEVICE_ID_RE.test(deviceId)) {
      throw new HttpError(400, "设备标识无效", "INVALID_DEVICE")
    }
    if (typeof pass !== "string" || !PASS_RE.test(pass)) {
      throw new HttpError(403, "请先完成人机验证", "PASS_INVALID")
    }
    if (!Array.isArray(answers)) {
      throw new HttpError(400, "答案格式不正确", "VALIDATION_ERROR")
    }
    for (const field of ["website", "email"]) {
      const hp = body[field]
      if (hp !== undefined && hp !== null && hp !== "" && (typeof hp !== "string" || hp.trim() !== "")) {
        throw new HttpError(400, "提交被拒绝", "REJECTED")
      }
    }

    const ip = req.ip || req.socket?.remoteAddress || "unknown"
    const devHash = deviceHash(req.params.publicId, deviceId)
    const ipH = ipHash(req.params.publicId, ip)
    const uaH = uaHash(req.params.publicId, req.headers["user-agent"] || "")
    const passHash = sha256Hex(pass)
    const now = Date.now()

    const tx = db.transaction(() => {
      const survey = stmtSurveyByPid.get(req.params.publicId)
      if (!survey || survey.status === "draft") {
        throw new HttpError(404, "问卷不存在或未发布", "NOT_FOUND")
      }
      const { state, reason } = surveyState(survey, now)
      if (state !== "open") {
        throw new HttpError(410, closedMessage(reason), "CLOSED", { closedReason: reason })
      }

      const passRow = stmtPassByHash.get(passHash)
      if (
        !passRow ||
        passRow.used !== 0 ||
        passRow.expires_at <= now ||
        passRow.survey_id !== survey.id ||
        !safeEqualStr(passRow.device_hash, devHash)
      ) {
        throw new HttpError(403, "验证已失效，请重新验证后再提交", "PASS_INVALID")
      }
      const questions = loadQuestions(survey.id)
      const minRequiredMs = Math.max(
        config.minSubmitMs,
        questions.length * config.minPerQuestionMs
      )
      if (now - passRow.created_at < minRequiredMs) {
        throw new HttpError(400, "作答速度过快，请认真阅读题目后再提交", "TOO_FAST")
      }
      const validated = validateAnswers(questions, answers)
      if (!validated.ok) {
        throw new HttpError(400, validated.error, "VALIDATION_ERROR")
      }

      if (stmtDeviceVote.get(survey.id, devHash)) {
        throw new HttpError(409, "你已经提交过这份问卷了", "ALREADY_VOTED")
      }
      if (survey.strict_ip === 1 && stmtIpVote.get(survey.id, ipH)) {
        throw new HttpError(409, "当前网络已提交过这份问卷", "IP_ALREADY_VOTED")
      }

      const durationMs = Math.max(0, now - passRow.created_at)
      const info = stmtInsertVote.run(survey.id, devHash, ipH, uaH, now, durationMs)
      const voteId = Number(info.lastInsertRowid)
      for (const entry of validated.entries) {
        stmtInsertAnswer.run(voteId, entry.questionId, entry.optionIds, entry.textValue)
      }
      stmtIncrementCount.run(survey.id)
      stmtUsePass.run(passHash)
      return voteId
    })

    tx()
    res.setHeader("Cache-Control", "no-store")
    return res.json({ ok: true, message: "提交成功" })
  } catch (err) {
    return errorToResponse(res, err)
  }
})
