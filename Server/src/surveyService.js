import { randomBytes } from "node:crypto"
import { db } from "./db.js"
import { LIMITS } from "./validation.js"

export function surveyState(row, now = Date.now()) {
  if (row.status === "draft") return { state: "draft", reason: null }
  if (row.status === "closed") return { state: "closed", reason: "manual" }
  if (row.deadline_at !== null && now >= row.deadline_at) {
    return { state: "closed", reason: "deadline" }
  }
  if (row.max_responses !== null && row.response_count >= row.max_responses) {
    return { state: "closed", reason: "quota" }
  }
  return { state: "open", reason: null }
}

export function generatePublicId() {
  for (let i = 0; i < 20; i++) {
    const id = randomBytes(9).toString("base64url")
    const exists = db.prepare("SELECT 1 FROM surveys WHERE public_id = ?").get(id)
    if (!exists) return id
  }
  throw new Error("无法生成问卷公开编号")
}

export function getSurveyById(id) {
  return db.prepare("SELECT * FROM surveys WHERE id = ?").get(id)
}

export function getSurveyByPublicId(publicId) {
  return db.prepare("SELECT * FROM surveys WHERE public_id = ?").get(publicId)
}

export function surveySummary(row, now = Date.now()) {
  const { state, reason } = surveyState(row, now)
  return {
    id: row.id,
    publicId: row.public_id,
    title: row.title,
    intro: row.intro,
    outro: row.outro,
    state,
    status: state,
    closedReason: reason,
    deadlineAt: row.deadline_at,
    maxResponses: row.max_responses,
    strictIp: row.strict_ip === 1,
    responseCount: row.response_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
    closedAt: row.closed_at,
  }
}

export function loadQuestions(surveyId) {
  const questions = db
    .prepare("SELECT * FROM questions WHERE survey_id = ? ORDER BY position ASC, id ASC")
    .all(surveyId)
  if (questions.length === 0) return []
  const options = db
    .prepare(
      `SELECT o.id, o.question_id, o.position, o.label, o.allow_input
       FROM options o JOIN questions q ON q.id = o.question_id
       WHERE q.survey_id = ? ORDER BY o.position ASC, o.id ASC`
    )
    .all(surveyId)
  const byQuestion = new Map()
  for (const opt of options) {
    let arr = byQuestion.get(opt.question_id)
    if (!arr) {
      arr = []
      byQuestion.set(opt.question_id, arr)
    }
    arr.push({
      id: opt.id,
      label: opt.label,
      position: opt.position,
      allowInput: opt.allow_input === 1,
    })
  }
  return questions.map((q) => ({
    id: q.id,
    position: q.position,
    type: q.type,
    title: q.title,
    description: q.description,
    required: q.required === 1,
    maxSelections: q.max_selections,
    placeholder: q.placeholder,
    options: byQuestion.get(q.id) || [],
  }))
}

export function formatQuestionForAdmin(q, index) {
  return {
    id: q.id,
    position: index,
    type: q.type,
    title: q.title,
    description: q.description,
    required: q.required,
    maxSelections: q.maxSelections,
    placeholder: q.placeholder,
    options: q.options.map((o) => ({
      id: o.id,
      label: o.label,
      allowInput: o.allowInput === true,
    })),
  }
}

export function formatQuestionForPublic(q, index) {
  return {
    id: q.id,
    position: index,
    type: q.type,
    title: q.title,
    description: q.description,
    required: q.required,
    maxSelections: q.maxSelections,
    placeholder: q.placeholder,
    maxLength: q.type === "textarea" ? LIMITS.textLong : q.type === "text" ? LIMITS.textShort : null,
    options: q.options.map((o) => ({
      id: o.id,
      label: o.label,
      allowInput: o.allowInput === true,
    })),
  }
}

export function loadSurveyFull(id) {
  const row = getSurveyById(id)
  if (!row) return null
  const questions = loadQuestions(id)
  return {
    survey: surveySummary(row),
    questions: questions.map(formatQuestionForAdmin),
  }
}

export function replaceQuestions(surveyId, questions) {
  db.prepare("DELETE FROM questions WHERE survey_id = ?").run(surveyId)
  const insertQ = db.prepare(
    `INSERT INTO questions (survey_id, position, type, title, description, required, max_selections, placeholder)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
  const insertO = db.prepare(
    "INSERT INTO options (question_id, position, label, allow_input) VALUES (?, ?, ?, ?)"
  )
  questions.forEach((q, index) => {
    const info = insertQ.run(
      surveyId,
      index,
      q.type,
      q.title,
      q.description,
      q.required ? 1 : 0,
      q.type === "multiple" ? q.maxSelections : null,
      q.placeholder
    )
    if (q.type === "single" || q.type === "multiple") {
      q.options.forEach((opt, oi) => {
        const label = typeof opt === "string" ? opt : opt.label
        const allowInput = typeof opt === "object" && opt && opt.allowInput ? 1 : 0
        insertO.run(info.lastInsertRowid, oi, label, allowInput)
      })
    }
  })
}

export function insertSurvey(data, now = Date.now()) {
  const publicId = generatePublicId()
  const info = db
    .prepare(
      `INSERT INTO surveys (public_id, title, intro, outro, status, deadline_at, max_responses, strict_ip, response_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, 'draft', ?, ?, ?, 0, ?, ?)`
    )
    .run(
      publicId,
      data.title,
      data.intro,
      data.outro,
      data.deadlineAt,
      data.maxResponses,
      data.strictIp ? 1 : 0,
      now,
      now
    )
  const id = Number(info.lastInsertRowid)
  replaceQuestions(id, data.questions)
  return id
}

export function updateDraftSurvey(id, data, now = Date.now()) {
  db.prepare(
    `UPDATE surveys SET title = ?, intro = ?, outro = ?, deadline_at = ?, max_responses = ?, strict_ip = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    data.title,
    data.intro,
    data.outro,
    data.deadlineAt,
    data.maxResponses,
    data.strictIp ? 1 : 0,
    now,
    id
  )
  replaceQuestions(id, data.questions)
}

export function listSurveys({ surveyId = null } = {}) {
  const base = `SELECT s.*, (SELECT COUNT(*) FROM questions q WHERE q.survey_id = s.id) AS question_count
                FROM surveys s`
  const rows = surveyId === null
    ? db.prepare(`${base} ORDER BY s.created_at DESC, s.id DESC`).all()
    : db.prepare(`${base} WHERE s.id = ?`).all(surveyId)
  return rows.map((row) => ({
    ...surveySummary(row),
    questionCount: row.question_count,
  }))
}
