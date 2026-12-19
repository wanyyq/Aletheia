import { isInteger, isPlainObject, sanitizeText } from "./utils.js"

export const LIMITS = Object.freeze({
  surveyTitle: 150,
  introOutro: 4000,
  questionTitle: 300,
  questionDescription: 1000,
  optionLabel: 200,
  placeholder: 200,
  maxQuestions: 50,
  maxOptions: 20,
  maxResponses: 10_000_000,
  textShort: 200,
  textLong: 1000,
  otherText: 200,
  tempLabel: 80,
  tempPasswordMin: 8,
  tempPasswordMax: 128,
})

export const QUESTION_TYPES = Object.freeze(["single", "multiple", "text", "textarea"])

function strField(value, max, name, errors, { required = false } = {}) {
  if (typeof value !== "string") {
    if (value === undefined || value === null) {
      if (required) errors.push(`${name}不能为空`)
      return ""
    }
    errors.push(`${name}格式不正确`)
    return ""
  }
  const text = sanitizeText(value, max)
  if (required && text.length === 0) {
    errors.push(`${name}不能为空`)
    return ""
  }
  if (text.length > max) {
    errors.push(`${name}不能超过 ${max} 个字符`)
    return ""
  }
  return text
}

export function validateSurveyPayload(body) {
  const errors = []
  if (!isPlainObject(body)) {
    return { ok: false, errors: ["请求体格式不正确"] }
  }

  const title = strField(body.title, LIMITS.surveyTitle, "问卷标题", errors, { required: true })
  const intro =
    body.intro === undefined
      ? ""
      : strField(body.intro, LIMITS.introOutro, "引导语", errors)
  const outro =
    body.outro === undefined
      ? ""
      : strField(body.outro, LIMITS.introOutro, "结束语", errors)

  let deadlineAt = null
  if (body.deadlineAt !== undefined && body.deadlineAt !== null) {
    if (!isInteger(body.deadlineAt) || body.deadlineAt < 0 || body.deadlineAt > 4_102_444_800_000) {
      errors.push("截止时间格式不正确")
    } else {
      deadlineAt = body.deadlineAt
    }
  }

  let maxResponses = null
  if (body.maxResponses !== undefined && body.maxResponses !== null) {
    if (!isInteger(body.maxResponses) || body.maxResponses < 1 || body.maxResponses > LIMITS.maxResponses) {
      errors.push(`最大份数必须是 1 到 ${LIMITS.maxResponses} 之间的整数`)
    } else {
      maxResponses = body.maxResponses
    }
  }

  let strictIp = false
  if (body.strictIp !== undefined) {
    if (typeof body.strictIp !== "boolean") errors.push("严格 IP 去重设置格式不正确")
    else strictIp = body.strictIp
  }

  const questions = []
  if (!Array.isArray(body.questions)) {
    errors.push("题目列表格式不正确")
  } else if (body.questions.length > LIMITS.maxQuestions) {
    errors.push(`题目数量不能超过 ${LIMITS.maxQuestions} 道`)
  } else {
    body.questions.forEach((raw, qi) => {
      const qn = `第 ${qi + 1} 题`
      if (!isPlainObject(raw)) {
        errors.push(`${qn}格式不正确`)
        return
      }
      const type = raw.type
      if (typeof type !== "string" || !QUESTION_TYPES.includes(type)) {
        errors.push(`${qn}题型不支持`)
        return
      }
      const qTitle = strField(raw.title, LIMITS.questionTitle, `${qn}题干`, errors, { required: true })
      const description =
        raw.description === undefined
          ? ""
          : strField(raw.description, LIMITS.questionDescription, `${qn}说明`, errors)
      let required = true
      if (raw.required !== undefined) {
        if (typeof raw.required !== "boolean") errors.push(`${qn}必答设置格式不正确`)
        else required = raw.required
      }
      const placeholder =
        raw.placeholder === undefined
          ? ""
          : strField(raw.placeholder, LIMITS.placeholder, `${qn}占位提示`, errors)

      let maxSelections = null
      let options = []
      if (type === "single" || type === "multiple") {
        if (raw.maxSelections !== undefined && raw.maxSelections !== null) {
          if (type !== "multiple") {
            errors.push(`${qn}不是多选题，不能设置最多可选数`)
          } else if (!isInteger(raw.maxSelections)) {
            errors.push(`${qn}最多可选数格式不正确`)
          } else {
            maxSelections = raw.maxSelections
          }
        }
        if (!Array.isArray(raw.options)) {
          errors.push(`${qn}选项列表格式不正确`)
        } else if (raw.options.length < 2 || raw.options.length > LIMITS.maxOptions) {
          errors.push(`${qn}选项数量必须在 2 到 ${LIMITS.maxOptions} 之间`)
        } else {
          const seen = new Set()
          const parsedOptions = []
          const allowFlags = []
          raw.options.forEach((opt, oi) => {
            let label = ""
            let allowInput = false
            if (typeof opt === "string") {
              label = sanitizeText(opt, LIMITS.optionLabel)
            } else if (isPlainObject(opt) && typeof opt.label === "string") {
              label = sanitizeText(opt.label, LIMITS.optionLabel)
              if (opt.allowInput !== undefined) {
                if (typeof opt.allowInput !== "boolean") {
                  errors.push(`${qn}第 ${oi + 1} 个选项的“其他可填写”设置格式不正确`)
                } else {
                  allowInput = opt.allowInput
                }
              }
            }
            if (!label) {
              errors.push(`${qn}第 ${oi + 1} 个选项不能为空`)
              return
            }
            if (label.length > LIMITS.optionLabel) {
              errors.push(`${qn}第 ${oi + 1} 个选项不能超过 ${LIMITS.optionLabel} 个字符`)
              return
            }
            if (seen.has(label)) {
              errors.push(`${qn}选项内容不能重复：“${label}”`)
              return
            }
            seen.add(label)
            parsedOptions.push(label)
            allowFlags.push(allowInput)
          })
          let otherOptionIndex = null
          if (raw.otherOptionIndex !== undefined && raw.otherOptionIndex !== null) {
            if (
              !isInteger(raw.otherOptionIndex) ||
              raw.otherOptionIndex < 0 ||
              raw.otherOptionIndex >= parsedOptions.length
            ) {
              errors.push(`${qn}“其他可填写”选项位置无效`)
            } else {
              otherOptionIndex = raw.otherOptionIndex
            }
          }
          if (otherOptionIndex !== null) allowFlags[otherOptionIndex] = true
          const allowCount = allowFlags.filter(Boolean).length
          if (allowCount > 1) errors.push(`${qn}最多只能设置一个可填写的“其他”选项`)
          options = parsedOptions.map((label, i) => ({
            label,
            allowInput: allowFlags[i] === true,
          }))
        }
        if (maxSelections !== null && options.length >= 2) {
          if (maxSelections < 2 || maxSelections > options.length) {
            errors.push(`${qn}最多可选数必须在 2 到选项数量之间`)
            maxSelections = null
          }
        }
      } else {
        if (raw.options !== undefined) {
          if (!Array.isArray(raw.options) || raw.options.length > 0) {
            errors.push(`${qn}是填空题/问答题，不应包含选项`)
          }
        }
        if (raw.maxSelections !== undefined && raw.maxSelections !== null) {
          errors.push(`${qn}是填空题/问答题，不能设置最多可选数`)
        }
        if (raw.otherOptionIndex !== undefined && raw.otherOptionIndex !== null) {
          errors.push(`${qn}是填空题/问答题，不能设置“其他可填写”选项`)
        }
      }

      questions.push({
        type,
        title: qTitle,
        description,
        required,
        maxSelections,
        placeholder,
        options,
      })
    })
  }

  if (errors.length > 0) return { ok: false, errors }
  return {
    ok: true,
    errors: [],
    data: { title, intro, outro, deadlineAt, maxResponses, strictIp, questions },
  }
}

export function validatePublishable(survey, now = Date.now()) {
  const errors = []
  if (!survey.questions || survey.questions.length === 0) {
    errors.push("至少需要添加一道题目才能发布")
  }
  if (survey.deadline_at !== null && survey.deadline_at <= now) {
    errors.push("截止时间必须晚于当前时间")
  }
  return errors
}

export function validateAnswers(questions, rawAnswers) {
  if (!Array.isArray(rawAnswers)) {
    return { ok: false, error: "答案格式不正确" }
  }
  if (rawAnswers.length > questions.length) {
    return { ok: false, error: "答案数量不正确" }
  }
  const qMap = new Map(questions.map((q) => [q.id, q]))
  const answers = new Map()
  for (const item of rawAnswers) {
    if (!isPlainObject(item)) return { ok: false, error: "答案格式不正确" }
    if (!isInteger(item.questionId) || !qMap.has(item.questionId)) {
      return { ok: false, error: "包含未知题目" }
    }
    if (answers.has(item.questionId)) {
      return { ok: false, error: "同一题目不能重复作答" }
    }
    answers.set(item.questionId, item)
  }

  const entries = []
  for (const q of questions) {
    const raw = answers.get(q.id)
    const label = `「${q.title.slice(0, 30)}」`
    const required = q.required === 1 || q.required === true
    if (q.type === "single" || q.type === "multiple") {
      let ids = []
      if (raw && raw.optionIds !== undefined && raw.optionIds !== null) {
        if (!Array.isArray(raw.optionIds)) {
          return { ok: false, error: `题目${label}选项格式不正确` }
        }
        const validIds = new Set(q.options.map((o) => o.id))
        const seen = new Set()
        for (const id of raw.optionIds) {
          if (!isInteger(id) || !validIds.has(id) || seen.has(id)) {
            return { ok: false, error: `题目${label}包含无效选项` }
          }
          seen.add(id)
          ids.push(id)
        }
      }
      if (q.type === "single" && ids.length > 1) {
        return { ok: false, error: `题目${label}是单选题，只能选择一个选项` }
      }
      if (ids.length === 0) {
        if (required) return { ok: false, error: `请回答必答题${label}` }
        continue
      }
      if (q.type === "multiple" && q.maxSelections !== null && ids.length > q.maxSelections) {
        return { ok: false, error: `题目${label}最多只能选择 ${q.maxSelections} 项` }
      }
      const otherOption = q.options.find((o) => o.allowInput === true)
      let otherText = null
      if (otherOption && ids.includes(otherOption.id)) {
        if (!raw || typeof raw.otherText !== "string") {
          return { ok: false, error: `请填写题目${label}中“其他”的具体内容` }
        }
        otherText = sanitizeText(raw.otherText, LIMITS.otherText)
        if (!otherText) {
          return { ok: false, error: `请填写题目${label}中“其他”的具体内容` }
        }
        if (otherText.length > LIMITS.otherText) {
          return { ok: false, error: `题目${label}的“其他”内容不能超过 ${LIMITS.otherText} 个字符` }
        }
      }
      entries.push({ questionId: q.id, optionIds: JSON.stringify(ids), textValue: otherText })
    } else {
      let text = ""
      if (raw && raw.text !== undefined && raw.text !== null) {
        if (typeof raw.text !== "string") {
          return { ok: false, error: `题目${label}答案格式不正确` }
        }
        const maxLen = q.type === "textarea" ? LIMITS.textLong : LIMITS.textShort
        text = sanitizeText(raw.text, maxLen)
        if (text.length > maxLen) {
          return { ok: false, error: `题目${label}答案不能超过 ${maxLen} 个字符` }
        }
      }
      if (!text) {
        if (required) return { ok: false, error: `请回答必答题${label}` }
        continue
      }
      entries.push({ questionId: q.id, optionIds: null, textValue: text })
    }
  }
  return { ok: true, entries }
}

export function validateTempAccountPayload(body, now = Date.now()) {
  const errors = []
  if (!isPlainObject(body)) return { ok: false, errors: ["请求体格式不正确"] }
  const label =
    body.label === undefined || body.label === null
      ? ""
      : strField(body.label, LIMITS.tempLabel, "备注名称", errors)
  let password = ""
  if (body.password !== undefined && body.password !== null && body.password !== "") {
    if (typeof body.password !== "string") {
      errors.push("密码格式不正确")
    } else if (
      body.password.length < LIMITS.tempPasswordMin ||
      body.password.length > LIMITS.tempPasswordMax
    ) {
      errors.push(`临时密码长度必须在 ${LIMITS.tempPasswordMin} 到 ${LIMITS.tempPasswordMax} 之间`)
    } else {
      password = body.password
    }
  }
  let expiresAt = null
  if (body.expiresAt !== undefined && body.expiresAt !== null) {
    if (!isInteger(body.expiresAt) || body.expiresAt <= now || body.expiresAt > 4_102_444_800_000) {
      errors.push("过期时间必须晚于当前时间")
    } else {
      expiresAt = body.expiresAt
    }
  }
  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, errors: [], data: { label, password, expiresAt } }
}

export function validateSettingsPayload(body, survey, now = Date.now()) {
  const errors = []
  if (!isPlainObject(body)) return { ok: false, errors: ["请求体格式不正确"] }
  const update = {}
  if (Object.prototype.hasOwnProperty.call(body, "deadlineAt")) {
    if (body.deadlineAt === null) {
      update.deadlineAt = null
    } else if (!isInteger(body.deadlineAt) || body.deadlineAt <= now) {
      errors.push("截止时间必须晚于当前时间")
    } else {
      update.deadlineAt = body.deadlineAt
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, "maxResponses")) {
    if (body.maxResponses === null) {
      update.maxResponses = null
    } else if (
      !isInteger(body.maxResponses) ||
      body.maxResponses < 1 ||
      body.maxResponses > LIMITS.maxResponses
    ) {
      errors.push(`最大份数必须是 1 到 ${LIMITS.maxResponses} 之间的整数`)
    } else if (body.maxResponses < survey.response_count) {
      errors.push(`最大份数不能小于当前已收份数（${survey.response_count}）`)
    } else {
      update.maxResponses = body.maxResponses
    }
  }
  if (Object.keys(update).length === 0 && errors.length === 0) {
    errors.push("没有可更新的设置")
  }
  if (errors.length > 0) return { ok: false, errors }
  return { ok: true, errors: [], data: update }
}
