import { randomBytes, randomInt } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { db } from "../src/db.js"
import { loadQuestions } from "../src/surveyService.js"

const SHORT_FLAGS = {
  "-n": "count",
  "-d": "days",
  "-a": "answers",
  "-y": "yes",
  "-o": "out",
  "-h": "help",
}

function parseArgv(argv) {
  const positional = []
  const flags = {}
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i]
    if (raw === "-h" || raw === "--help") {
      flags.help = true
      continue
    }
    if (raw.startsWith("-")) {
      const name = SHORT_FLAGS[raw] || raw.replace(/^--/, "")
      const next = argv[i + 1]
      if (next === undefined || next.startsWith("-")) {
        flags[name] = true
      } else {
        flags[name] = next
        i++
      }
    } else {
      positional.push(raw)
    }
  }
  return { positional, flags }
}

function usage() {
  console.log(`Aletheia 服务器端数据修改器（仅服务器本地 CLI，不通过 HTTP 暴露）

用法：
  node tools/data-modifier.mjs <命令> [参数]

命令：
  list                                  列出所有问卷
  show <问卷> [--json]                  查看问卷题目、选项 ID 与答卷数
  prompt <问卷> [--out 文件]            生成供 AI 批量填写的内容池 JSON 提示词
  seed <问卷> [-n 数量] [-d 天数]       批量生成答卷
       [-a answers.json] [--skip-rate 0~1]
  clear <问卷> --yes                    清空该问卷全部答卷与验证记录
  delete-vote <答卷ID> --yes           删除单份答卷

说明：
  <问卷> 可以是问卷数字 ID 或 public_id。
  --answers 文件路径相对于当前执行目录。

answers JSON 格式（AI 生成的内容池）：
{
  "questions": {
    "题目ID": {
      "options": ["选项A", "选项B"],
      "weights": { "选项A": 5, "选项B": 2 },
      "other": ["其他可填写内容"],
      "texts": ["填空/问答题文本答案"]
    }
  }
}

示例：
  node tools/data-modifier.mjs list
  node tools/data-modifier.mjs show 1
  node tools/data-modifier.mjs prompt 1 --out answers-prompt.txt
  node tools/data-modifier.mjs seed 1 -n 200 -d 7 -a answers.json
  node tools/data-modifier.mjs clear 1 --yes`)
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

function resolveSurvey(target) {
  if (!target) fail("缺少问卷参数（数字 ID 或 public_id）")
  let row
  if (/^\d+$/.test(target)) {
    row = db.prepare("SELECT * FROM surveys WHERE id = ?").get(Number(target))
  } else {
    row = db.prepare("SELECT * FROM surveys WHERE public_id = ?").get(target)
  }
  if (!row) fail(`找不到问卷：${target}（可先运行 list 查看）`)
  return row
}

function loadQuestionData(surveyId) {
  return loadQuestions(surveyId).map((q, index) => ({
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
      allowInput: o.allowInput,
    })),
  }))
}

const shortFallbacks = [
  "很方便，体验不错",
  "还行，基本满意",
  "有一些改进空间",
  "支持这个想法",
  "暂时没有特别的意见",
]
const longFallbacks = [
  "整体体验挺好的，流程也比较清晰，希望后续能继续优化细节。",
  "我比较关注实际效果，目前看还可以，如果能增加更多说明会更好。",
  "暂时没有特别的问题，祝项目顺利。",
  "有一些小建议：可以多收集大家的使用反馈并持续改进。",
  "总体比较满意，期待后续更新。",
]

function pick(list) {
  return list[randomInt(list.length)]
}

function pickWeighted(items, weights) {
  if (items.length === 1) return items[0]
  const ws = items.map((item) => {
    const n = weights && typeof weights === "object" ? Number(weights[item]) : 1
    return Number.isFinite(n) && n > 0 ? n : 1
  })
  const total = ws.reduce((a, b) => a + b, 0)
  let r = Math.random() * total
  for (let i = 0; i < items.length; i++) {
    r -= ws[i]
    if (r <= 0) return items[i]
  }
  return items[items.length - 1]
}

function loadAnswerBank(file) {
  if (!file) return { questions: {} }
  const path = resolve(process.cwd(), file)
  if (!existsSync(path)) fail(`找不到 answers 文件：${path}`)
  let parsed
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"))
  } catch (err) {
    fail(`answers 文件不是合法 JSON：${err.message}`)
  }
  if (!parsed || typeof parsed !== "object" || !parsed.questions || typeof parsed.questions !== "object") {
    fail('answers 文件必须包含 "questions" 对象')
  }
  return parsed
}

function pickBank(bank, q, kind) {
  const qBank = bank.questions[String(q.id)] || {}
  const value = qBank[kind]
  return Array.isArray(value) ? value.filter((v) => typeof v === "string" && v.trim()) : []
}

function buildChoiceAnswer(q, bank) {
  const qBank = bank.questions[String(q.id)] || {}
  const labels = q.options.map((o) => o.label)
  let pool = pickBank(bank, q, "options").filter((label) => labels.includes(label))
  if (pool.length === 0) pool = labels
  const weights = qBank.weights

  let chosenLabels
  if (q.type === "single") {
    chosenLabels = [pickWeighted(pool, weights)]
  } else {
    const max = Math.max(1, Math.min(q.maxSelections ?? labels.length, pool.length))
    const n = Math.max(1, Math.min(max, randomInt(1, Math.min(max, 3) + 1)))
    const remaining = [...pool]
    const picked = []
    while (picked.length < n && remaining.length > 0) {
      const label = pickWeighted(remaining, weights)
      picked.push(label)
      remaining.splice(remaining.indexOf(label), 1)
    }
    chosenLabels = picked
  }

  const optionIds = chosenLabels.map((label) => q.options.find((o) => o.label === label).id)
  const otherOption = q.options.find((o) => o.allowInput)
  let otherText = null
  if (otherOption && chosenLabels.includes(otherOption.label)) {
    const otherPool = pickBank(bank, q, "other")
    otherText = otherPool.length > 0 ? pick(otherPool) : `其他补充 ${randomInt(1, 999)}`
  }
  return { optionIds, otherText }
}

function buildTextAnswer(q, bank) {
  const pool = pickBank(bank, q, "texts")
  if (pool.length > 0) return pick(pool)
  return q.type === "textarea" ? pick(longFallbacks) : pick(shortFallbacks)
}

function buildEntries(questions, bank, skipRate) {
  const entries = []
  for (const q of questions) {
    const optionalSkip = !q.required && Math.random() < skipRate
    if (optionalSkip) continue
    if (q.type === "single" || q.type === "multiple") {
      const { optionIds, otherText } = buildChoiceAnswer(q, bank)
      entries.push({ questionId: q.id, optionIds: JSON.stringify(optionIds), textValue: otherText })
    } else {
      entries.push({ questionId: q.id, optionIds: null, textValue: buildTextAnswer(q, bank) })
    }
  }
  return entries
}

function commandList() {
  const rows = db
    .prepare(
      `SELECT s.id, s.public_id, s.title, s.status, s.response_count, s.max_responses,
              (SELECT COUNT(*) FROM questions q WHERE q.survey_id = s.id) AS question_count
       FROM surveys s ORDER BY s.id`
    )
    .all()
  if (rows.length === 0) {
    console.log("暂无问卷")
    return
  }
  console.log("ID\tpublic_id\t状态\t答卷数\t最大份数\t题目数\t标题")
  for (const r of rows) {
    console.log(
      `${r.id}\t${r.public_id}\t${r.status}\t${r.response_count}\t${r.max_responses ?? "-"}\t${r.question_count}\t${r.title}`
    )
  }
  console.log(`\n数据库：${db.name}`)
}

function commandShow(target, flags) {
  const survey = resolveSurvey(target)
  const questions = loadQuestionData(survey.id)
  const voteCount = db.prepare("SELECT COUNT(*) AS count FROM votes WHERE survey_id = ?").get(survey.id).count
  if (flags.json) {
    console.log(
      JSON.stringify(
        {
          survey: {
            id: survey.id,
            publicId: survey.public_id,
            title: survey.title,
            status: survey.status,
            responseCount: survey.response_count,
            maxResponses: survey.max_responses,
            deadlineAt: survey.deadline_at,
            strictIp: survey.strict_ip === 1,
            votes: voteCount,
          },
          questions,
        },
        null,
        2
      )
    )
    return
  }
  console.log(`#${survey.id}  ${survey.title}`)
  console.log(`public_id: ${survey.public_id}  状态: ${survey.status}  答卷: ${voteCount}/${survey.max_responses ?? "不限"}`)
  console.log(`题目数: ${questions.length}`)
  for (const q of questions) {
    const req = q.required ? "必答" : "选答"
    const maxSel = q.type === "multiple" ? ` 最多选${q.maxSelections ?? q.options.length}` : ""
    console.log(`\n[${q.id}] ${q.type} (${req}${maxSel}) ${q.title}`)
    if (q.description) console.log(`    说明: ${q.description}`)
    for (const o of q.options) {
      console.log(`    - [${o.id}] ${o.label}${o.allowInput ? "（其他可填写）" : ""}`)
    }
  }
}

function commandPrompt(target, flags) {
  const survey = resolveSurvey(target)
  const questions = loadQuestionData(survey.id)
  const schema = {
    questions: Object.fromEntries(
      questions.map((q) => {
        if (q.type === "single" || q.type === "multiple") {
          const entry = {
            options: q.options.map((o) => o.label),
            weights: Object.fromEntries(q.options.map((o) => [o.label, 1])),
          }
          if (q.options.some((o) => o.allowInput)) {
            entry.other = ["当选中可填写选项时的具体内容（写 5~10 条）"]
          }
          return [String(q.id), entry]
        }
        return [String(q.id), { texts: ["写 10~20 条自然、多样的中文回答"] }]
      })
    ),
  }
  const lines = []
  lines.push("你是一个问卷数据生成助手。请根据以下问卷题目，生成真实感强、自然多样的中文回答内容池。")
  lines.push("只输出一个 JSON 对象，不要输出解释文字。格式示例：")
  lines.push(JSON.stringify(schema, null, 2))
  lines.push("")
  lines.push("要求：")
  lines.push("- 题目 ID 必须与下面一致；只使用给出的内容池字段。")
  lines.push("- 单选题 options 中列出候选选项（可只放部分，但必须与选项文字完全一致）；weights 表示相对权重（正整数）。")
  lines.push("- 多选题同样从 options 中抽取，服务端会自动遵守最多可选数量。")
  lines.push("- 文本题 texts 提供多条口语化、不重复的答案，短填空不超过 200 字，问答题不超过 1000 字。")
  lines.push('- 带“其他可填写”的题目，在 other 中提供选中该选项时填写的具体内容，不超过 200 字。')
  lines.push("")
  lines.push(`问卷标题：${survey.title}`)
  lines.push("题目列表：")
  for (const q of questions) {
    const req = q.required ? "必答" : "选答"
    const maxSel = q.type === "multiple" ? `，最多可选 ${q.maxSelections ?? q.options.length} 项` : ""
    lines.push(`- 题目ID ${q.id}：${q.title}【类型: ${q.type}，${req}${maxSel}】`)
    if (q.description) lines.push(`  说明：${q.description}`)
    if (q.options.length > 0) {
      lines.push(
        `  选项：${q.options.map((o) => `${o.label}${o.allowInput ? "（其他可填写）" : ""}`).join(" / ")}`
      )
    }
  }
  const prompt = lines.join("\n")
  if (flags.out) {
    const outPath = resolve(process.cwd(), String(flags.out))
    writeFileSync(outPath, prompt, "utf8")
    console.log(`已写入提示词文件：${outPath}`)
  } else {
    console.log(prompt)
  }
}

function commandSeed(target, flags) {
  const survey = resolveSurvey(target)
  const score = Number.parseInt(flags.count ?? flags.n ?? "50", 10)
  const days = Number.parseFloat(flags.days ?? "7")
  const skipRate = Number.parseFloat(flags["skip-rate"] ?? "0.1")
  if (!Number.isFinite(score) || score <= 0) fail("--count 必须是正整数")
  if (!Number.isFinite(days) || days <= 0) fail("--days 必须是正数")
  if (!Number.isFinite(skipRate) || skipRate < 0 || skipRate > 1) fail("--skip-rate 必须在 0~1 之间")

  const questions = loadQuestions(survey.id)
  if (questions.length === 0) fail("该问卷还没有题目，无法生成答卷")
  const bank = loadAnswerBank(flags.answers)

  let count = score
  if (survey.max_responses !== null) {
    const available = Math.max(0, survey.max_responses - survey.response_count)
    if (count > available) {
      console.log(`问卷最多 ${survey.max_responses} 份，剩余 ${available} 份，已自动调整为 ${available}`)
      count = available
    }
  }
  if (count === 0) {
    console.log("已达到最大份数，无需填充")
    return
  }

  const now = Date.now()
  const start = now - Math.round(days * 24 * 3600 * 1000)
  const timestamps = Array.from({ length: count }, () => randomInt(start, now + 1)).sort((a, b) => a - b)

  const insertVote = db.prepare(
    `INSERT INTO votes (survey_id, device_hash, ip_hash, ua_hash, created_at, duration_ms)
     VALUES (?, ?, ?, ?, ?, ?)`
  )
  const insertAnswer = db.prepare(
    `INSERT INTO vote_answers (vote_id, question_id, option_ids, text_value)
     VALUES (?, ?, ?, ?)`
  )

  const tx = db.transaction(() => {
    for (const createdAt of timestamps) {
      const durationMs = randomInt(25_000, 420_000)
      const info = insertVote.run(
        survey.id,
        `seed-${survey.id}-${randomBytes(16).toString("hex")}`,
        `seed-ip-${randomBytes(12).toString("hex")}`,
        `seed-ua-${randomBytes(8).toString("hex")}`,
        createdAt,
        durationMs
      )
      const voteId = Number(info.lastInsertRowid)
      for (const entry of buildEntries(questions, bank, skipRate)) {
        insertAnswer.run(voteId, entry.questionId, entry.optionIds, entry.textValue)
      }
    }
    db.prepare(
      "UPDATE surveys SET response_count = (SELECT COUNT(*) FROM votes WHERE survey_id = ?) WHERE id = ?"
    ).run(survey.id, survey.id)
  })

  tx()
  const total = db.prepare("SELECT COUNT(*) AS count FROM votes WHERE survey_id = ?").get(survey.id).count
  console.log(`已为问卷 #${survey.id}「${survey.title}」生成 ${count} 份答卷，当前共 ${total} 份。`)
  console.log(`数据库：${db.name}`)
}

function commandClear(target, flags) {
  const survey = resolveSurvey(target)
  if (!flags.yes) fail("此操作会清空该问卷全部答卷，确认请加 --yes")
  const voteCount = db.prepare("SELECT COUNT(*) AS count FROM votes WHERE survey_id = ?").get(survey.id).count
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM votes WHERE survey_id = ?").run(survey.id)
    db.prepare("DELETE FROM passes WHERE survey_id = ?").run(survey.id)
    db.prepare("DELETE FROM challenges WHERE survey_id = ?").run(survey.id)
    db.prepare("UPDATE surveys SET response_count = 0 WHERE id = ?").run(survey.id)
  })
  tx()
  console.log(`已清空问卷 #${survey.id}「${survey.title}」的 ${voteCount} 份答卷。`)
}

function commandDeleteVote(voteId, flags) {
  if (!voteId || !/^\d+$/.test(voteId)) fail("缺少有效的答卷 ID")
  if (!flags.yes) fail("删除答卷请加 --yes 确认")
  const id = Number(voteId)
  const vote = db.prepare("SELECT id, survey_id FROM votes WHERE id = ?").get(id)
  if (!vote) fail(`找不到答卷：${id}`)
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM votes WHERE id = ?").run(id)
    db.prepare(
      "UPDATE surveys SET response_count = (SELECT COUNT(*) FROM votes WHERE survey_id = ?) WHERE id = ?"
    ).run(vote.survey_id, vote.survey_id)
  })
  tx()
  console.log(`已删除答卷 #${id}（问卷 #${vote.survey_id}）。`)
}

const { positional, flags } = parseArgv(process.argv.slice(2))
const command = positional[0]

if (!command || flags.help) {
  usage()
  process.exit(0)
}

try {
  if (command === "list") {
    commandList()
  } else if (command === "show") {
    commandShow(positional[1], flags)
  } else if (command === "prompt") {
    commandPrompt(positional[1], flags)
  } else if (command === "seed") {
    commandSeed(positional[1], flags)
  } else if (command === "clear") {
    commandClear(positional[1], flags)
  } else if (command === "delete-vote") {
    commandDeleteVote(positional[1], flags)
  } else {
    fail(`未知命令：${command}\n`)
  }
} catch (err) {
  throw err
}
