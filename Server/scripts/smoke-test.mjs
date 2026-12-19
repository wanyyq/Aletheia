import { createHash } from "node:crypto"
import { existsSync, rmSync } from "node:fs"
import { resolve } from "node:path"
import { once } from "node:events"

const dbFile = resolve(import.meta.dirname, "..", "data", `smoke-${process.pid}.db`)
process.env.DB_PATH = dbFile
process.env.ADMIN_USERNAME = "admin"
process.env.ADMIN_PASSWORD = "SmokeTest-Pass-123"
process.env.APP_SECRET = "smoke-test-secret-0123456789abcdef0123456789"
process.env.MIN_VERIFY_MS = "0"
process.env.MIN_SUBMIT_MS = "0"
process.env.MIN_PER_QUESTION_MS = "0"
process.env.POW_DIFFICULTY = "1"
process.env.COOKIE_SECURE = "false"
process.env.PUBLIC_VOTE_BASE_URL = "https://vote.example.test"
process.env.ALLOWED_ORIGINS = "*"
process.env.RATE_PUBLIC_PER_MIN = "100000"
process.env.RATE_CHALLENGE_PER_MIN = "100000"
process.env.RATE_VERIFY_PER_MIN = "100000"
process.env.RATE_SUBMIT_PER_MIN = "100000"
process.env.RATE_LOGIN_PER_15MIN = "1000"
process.env.NODE_ENV = "test"

const { app } = await import("../src/app.js")
const { db } = await import("../src/db.js")
const security = await import("../src/security.js")

const server = app.listen(0, "127.0.0.1")
await once(server, "listening")
const port = server.address().port
const base = `http://127.0.0.1:${port}`

let passed = 0
let failed = 0
function check(name, cond, extra) {
  if (cond) {
    passed++
    console.log(`  PASS  ${name}`)
  } else {
    failed++
    console.error(`  FAIL  ${name}${extra !== undefined ? ` -> ${JSON.stringify(extra)}` : ""}`)
  }
}

function sha256Hex(data) {
  return createHash("sha256").update(data).digest("hex")
}

function solvePow(salt, difficulty, answer) {
  const prefix = "0".repeat(difficulty)
  let nonce = 0
  while (true) {
    if (sha256Hex(`${salt}:${answer}:${nonce}`).startsWith(prefix)) return String(nonce)
    nonce++
  }
}

async function request(path, options = {}) {
  const headers = { ...(options.headers || {}) }
  if (options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json"
  }
  if (options.cookie) headers.Cookie = options.cookie
  if (options.csrf) headers["X-CSRF-Token"] = options.csrf
  const res = await fetch(`${base}${path}`, {
    method: options.method || "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
  const text = await res.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    json = null
  }
  return { res, text, json }
}

let adminCookie = ""
let adminCsrf = ""

function adminOpts(extra = {}) {
  return { cookie: adminCookie, csrf: adminCsrf, ...extra }
}

async function getChallenge(publicId, deviceId) {
  const r = await request(`/api/public/surveys/${publicId}/challenge`, {
    method: "POST",
    body: { deviceId },
  })
  return r
}

async function passVerification(publicId, deviceId) {
  const ch = await getChallenge(publicId, deviceId)
  if (ch.res.status !== 200) return { error: ch }
  const row = db.prepare("SELECT answer, pow_salt, pow_difficulty FROM challenges WHERE id = ?").get(ch.json.challengeId)
  const answer = row.answer.split(",")
  const nonce = solvePow(row.pow_salt, row.pow_difficulty, row.answer)
  const vr = await request(`/api/public/surveys/${publicId}/verify`, {
    method: "POST",
    body: { deviceId, challengeId: ch.json.challengeId, answer, nonce },
  })
  return { challenge: ch, verify: vr }
}

async function createAndPublish(payload) {
  const create = await request("/api/admin/surveys", {
    method: "POST",
    ...adminOpts(),
    body: payload,
  })
  if (create.res.status !== 201) throw new Error(`create failed: ${create.text}`)
  const id = create.json.survey.id
  const pub = await request(`/api/admin/surveys/${id}/publish`, {
    method: "POST",
    ...adminOpts(),
  })
  if (pub.res.status !== 200) throw new Error(`publish failed: ${pub.text}`)
  return pub.json
}

const baseSurveyPayload = {
  title: "测试问卷",
  intro: "这是引导语",
  outro: "感谢参与",
  deadlineAt: null,
  maxResponses: null,
  strictIp: false,
  questions: [
    {
      type: "single",
      title: "单选题",
      description: "",
      required: true,
      maxSelections: null,
      placeholder: "",
      options: ["选项A", "选项B", "选项C"],
    },
    {
      type: "multiple",
      title: "多选题",
      description: "最多两个",
      required: false,
      maxSelections: 2,
      placeholder: "",
      options: ["多选1", "多选2", "多选3"],
    },
    {
      type: "text",
      title: "填空题",
      description: "",
      required: false,
      maxSelections: null,
      placeholder: "填一填",
      options: [],
    },
    {
      type: "textarea",
      title: "问答题",
      description: "",
      required: true,
      maxSelections: null,
      placeholder: "写一写",
      options: [],
    },
  ],
}

let firstSurveyId = null
let firstPublicId = null

try {
  console.log("== 基础与认证 ==")
  {
    const r = await request("/api/health")
    check("health 200", r.res.status === 200 && r.json?.ok === true)
    check(
      "IP/UA 哈希按问卷隔离",
      security.ipHash("surveyA", "1.2.3.4") !== security.ipHash("surveyB", "1.2.3.4") &&
        security.uaHash("surveyA", "ua") !== security.uaHash("surveyB", "ua")
    )
  }
  {
    const r = await request("/api/admin/login", {
      method: "POST",
      body: { mode: "admin", username: "admin", password: "wrong-password" },
    })
    check("错误密码登录返回 401", r.res.status === 401)
  }
  {
    const r = await request("/api/admin/login", {
      method: "POST",
      body: { mode: "admin", username: "admin", password: "SmokeTest-Pass-123" },
    })
    const setCookies = typeof r.res.headers.getSetCookie === "function" ? r.res.headers.getSetCookie() : [r.res.headers.get("set-cookie")]
    const cookieRaw = setCookies.filter(Boolean).join("; ")
    check("管理员登录成功", r.res.status === 200 && typeof r.json?.csrfToken === "string")
    check("Cookie 含 HttpOnly/SameSite=Strict", /HttpOnly/i.test(cookieRaw) && /SameSite=Strict/i.test(cookieRaw), cookieRaw)
    const m = /aletheia_session=([^;]+)/.exec(cookieRaw)
    adminCookie = m ? `aletheia_session=${m[1]}` : ""
    adminCsrf = r.json?.csrfToken || ""
    check("登录返回 voteBaseUrl", r.json?.meta?.voteBaseUrl === "https://vote.example.test")
  }
  {
    const r = await request("/api/admin/me", { headers: { Cookie: adminCookie } })
    check("me 返回管理员身份", r.res.status === 200 && r.json?.user?.role === "admin")
  }
  {
    const evil = await request("/api/admin/me", {
      headers: {
        Cookie: adminCookie,
        Origin: "https://evil.example",
        "X-Forwarded-Host": "evil.example",
      },
    })
    check(
      "伪造 Origin + X-Forwarded-Host 被拒绝",
      evil.res.status === 403 && evil.json?.code === "ORIGIN_FORBIDDEN",
      evil.json
    )
    const good = await request("/api/admin/me", {
      headers: { Cookie: adminCookie, Origin: base },
    })
    check("同源 Origin 请求允许", good.res.status === 200)
  }
  {
    const stale = security.createSession(db, {
      role: "admin",
      ttlMs: 10_000,
      credentialVersion: "stale-credential-version",
    })
    const staleReq = {
      headers: { cookie: `aletheia_session=${stale.token}` },
      secure: false,
    }
    check("管理员凭据版本过期后旧会话失效", security.getSession(db, staleReq) === null)
    const fresh = security.createSession(db, { role: "admin", ttlMs: 10_000 })
    const freshReq = {
      headers: { cookie: `aletheia_session=${fresh.token}` },
      secure: false,
    }
    check("管理员有效凭据版本会话可用", security.getSession(db, freshReq)?.role === "admin")
  }
  {
    const r = await request("/api/admin/surveys", {
      method: "POST",
      cookie: adminCookie,
      body: baseSurveyPayload,
    })
    check("缺少 CSRF 头被拒绝", r.res.status === 403 && r.json?.code === "CSRF_INVALID")
  }
  {
    const r = await request("/api/admin/surveys", {
      method: "POST",
      ...adminOpts(),
      body: { ...baseSurveyPayload, title: "" },
    })
    check("缺少标题被校验拒绝", r.res.status === 400 && r.json?.code === "VALIDATION_ERROR")
  }

  console.log("== 问卷创建、发布与公开读取 ==")
  {
    const r = await request("/api/admin/surveys", {
      method: "POST",
      ...adminOpts(),
      body: baseSurveyPayload,
    })
    check("创建草稿 201", r.res.status === 201 && r.json?.survey?.state === "draft")
    firstSurveyId = r.json?.survey?.id
    firstPublicId = r.json?.survey?.publicId
    check("草稿包含 4 道题", r.json?.questions?.length === 4)
  }
  {
    const r = await request(`/api/public/surveys/${firstPublicId}`)
    check("草稿不对外公开(404)", r.res.status === 404)
  }
  {
    const r = await request(`/api/admin/surveys/${firstSurveyId}/publish`, {
      method: "POST",
      ...adminOpts(),
    })
    check("发布问卷成功", r.res.status === 200 && r.json?.survey?.state === "open")
  }
  {
    const r = await request(`/api/public/surveys/${firstPublicId}`, {
      headers: { Origin: "https://vote.example.test" },
    })
    check("公开读取 200 且包含题目", r.res.status === 200 && r.json?.questions?.length === 4)
    check("公开数据不泄露内部字段", r.json && r.json.strictIp === undefined && r.json.responseCount === undefined)
    check("CORS 白名单响应头", r.res.headers.get("access-control-allow-origin") === "*")
  }
  {
    const r = await request(`/api/public/surveys/${firstPublicId}/submit`, {
      method: "POST",
      body: {
        deviceId: "a".repeat(32),
        pass: "x".repeat(43),
        answers: [],
      },
    })
    check("无有效通行证直接提交被拒绝", r.res.status === 403 && r.json?.code === "PASS_INVALID")
  }

  console.log("== 人机验证（挑战 + PoW + 一次性令牌） ==")
  const deviceA = "a".repeat(32)
  const deviceB = "b".repeat(32)
  const deviceC = "c".repeat(32)
  {
    const r = await getChallenge(firstPublicId, deviceA)
    check("获取挑战 200", r.res.status === 200 && typeof r.json?.challengeId === "string")
    check("挑战返回 6 个图形选项", Array.isArray(r.json?.options) && r.json.options.length === 6)
    const b64 = String(r.json?.image || "").split(",")[1] || ""
    const png = Buffer.from(b64, "base64")
    check("挑战图片为合法 PNG", png.slice(0, 4).toString("hex") === "89504e47")
    const chRow = db.prepare("SELECT answer FROM challenges WHERE id = ?").get(r.json.challengeId)
    const answer = chRow.answer.split(",")
    const nonce = solvePow(r.json.pow.salt, r.json.pow.difficulty, chRow.answer)
    const wrongAnswer = [answer[0], answer[2], answer[1]]
    const bad2 = await request(`/api/public/surveys/${firstPublicId}/verify`, {
      method: "POST",
      body: { deviceId: deviceA, challengeId: r.json.challengeId, answer: wrongAnswer, nonce: "0" },
    })
    check("错误答案验证被拒绝", bad2.res.status === 400 && bad2.json?.code === "CHALLENGE_FAILED", bad2.json)
    // 同一挑战已有一次尝试，继续用正确答案验证
    const ok = await request(`/api/public/surveys/${firstPublicId}/verify`, {
      method: "POST",
      body: { deviceId: deviceA, challengeId: r.json.challengeId, answer, nonce },
    })
    check("正确解答 + PoW 通过验证", ok.res.status === 200 && typeof ok.json?.pass === "string", ok.json)
    const replayVerify = await request(`/api/public/surveys/${firstPublicId}/verify`, {
      method: "POST",
      body: { deviceId: deviceA, challengeId: r.json.challengeId, answer, nonce },
    })
    check(
      "已消费挑战不可重放验证",
      replayVerify.res.status === 400 && replayVerify.json?.code === "CHALLENGE_EXPIRED",
      replayVerify.json
    )

    const publicSurvey = (await request(`/api/public/surveys/${firstPublicId}`)).json
    const qs = publicSurvey.questions
    const singleQ = qs.find((q) => q.type === "single")
    const multiQ = qs.find((q) => q.type === "multiple")
    const textQ = qs.find((q) => q.type === "text")
    const textareaQ = qs.find((q) => q.type === "textarea")
    const validAnswers = [
      { questionId: singleQ.id, optionIds: [singleQ.options[0].id] },
      { questionId: multiQ.id, optionIds: [multiQ.options[0].id, multiQ.options[1].id] },
      { questionId: textQ.id, text: "=SUM(A1:A2)" },
      { questionId: textareaQ.id, text: "这是问答题回答\n第二行" },
    ]
    {
      const invalid = await request(`/api/public/surveys/${firstPublicId}/submit`, {
        method: "POST",
        body: {
          deviceId: deviceA,
          pass: ok.json.pass,
          answers: [{ questionId: singleQ.id, optionIds: [singleQ.options[0].id] }],
        },
      })
      check("缺少必答题被服务端拒绝", invalid.res.status === 400 && invalid.json?.code === "VALIDATION_ERROR")
    }
    {
      const tooMany = await request(`/api/public/surveys/${firstPublicId}/submit`, {
        method: "POST",
        body: {
          deviceId: deviceA,
          pass: ok.json.pass,
          answers: validAnswers.map((a) =>
            a.questionId === multiQ.id
              ? { questionId: multiQ.id, optionIds: multiQ.options.map((o) => o.id) }
              : a
          ),
        },
      })
      check("多选题超出最多可选数被拒绝", tooMany.res.status === 400 && tooMany.json?.code === "VALIDATION_ERROR")
    }
    {
      const unknown = await request(`/api/public/surveys/${firstPublicId}/submit`, {
        method: "POST",
        body: {
          deviceId: deviceA,
          pass: ok.json.pass,
          answers: [...validAnswers, { questionId: 99999, text: "x" }],
        },
      })
      check("未知题目 id 被拒绝", unknown.res.status === 400 && unknown.json?.code === "VALIDATION_ERROR")
      check("校验失败不会消耗通行证/写入答卷", db.prepare("SELECT COUNT(*) AS c FROM votes WHERE survey_id = ?").get(firstSurveyId).c === 0)
    }
    {
      const okSubmit = await request(`/api/public/surveys/${firstPublicId}/submit`, {
        method: "POST",
        body: { deviceId: deviceA, pass: ok.json.pass, answers: validAnswers },
      })
      check("提交有效答卷成功", okSubmit.res.status === 200 && okSubmit.json?.ok === true, okSubmit.json)
    }
    {
    const reuse = await request(`/api/public/surveys/${firstPublicId}/submit`, {
      method: "POST",
      body: { deviceId: deviceA, pass: ok.json.pass, answers: validAnswers },
    })
    check("通行证一次性，重复使用被拒绝", reuse.res.status === 403 && reuse.json?.code === "PASS_INVALID")
    const statusA = await request(
      `/api/public/surveys/${firstPublicId}/status?deviceId=${encodeURIComponent(deviceA)}`
    )
    check("已提交设备状态查询返回 submitted=true", statusA.res.status === 200 && statusA.json?.submitted === true)
    const statusFresh = await request(
      `/api/public/surveys/${firstPublicId}/status?deviceId=${encodeURIComponent("z".repeat(32))}`
    )
    check("未提交设备状态查询返回 submitted=false", statusFresh.res.status === 200 && statusFresh.json?.submitted === false)
    const statusBad = await request(`/api/public/surveys/${firstPublicId}/status?deviceId=bad`)
    check("非法设备标识状态查询被拒绝", statusBad.res.status === 400)
    }
  }

  console.log("== 去重、蜜罐与严格 IP ==")
  {
    const pv = await passVerification(firstPublicId, deviceA)
    check("同一设备可重新获取验证", pv.verify?.res?.status === 200)
    const publicSurvey = (await request(`/api/public/surveys/${firstPublicId}`)).json
    const qs = publicSurvey.questions
    const singleQ = qs.find((q) => q.type === "single")
    const textareaQ = qs.find((q) => q.type === "textarea")
    const answers = [
      { questionId: singleQ.id, optionIds: [singleQ.options[1].id] },
      { questionId: textareaQ.id, text: "第二次提交" },
    ]
    const dup = await request(`/api/public/surveys/${firstPublicId}/submit`, {
      method: "POST",
      body: { deviceId: deviceA, pass: pv.verify.json.pass, answers },
    })
    check("同一设备重复提交被拒绝", dup.res.status === 409 && dup.json?.code === "ALREADY_VOTED")
  }
  {
    const pv = await passVerification(firstPublicId, deviceB)
    check("设备 B 验证通过", pv.verify?.res?.status === 200)
    const publicSurvey = (await request(`/api/public/surveys/${firstPublicId}`)).json
    const qs = publicSurvey.questions
    const singleQ = qs.find((q) => q.type === "single")
    const multiQ = qs.find((q) => q.type === "multiple")
    const textQ = qs.find((q) => q.type === "text")
    const textareaQ = qs.find((q) => q.type === "textarea")
    const answers = [
      { questionId: singleQ.id, optionIds: [singleQ.options[1].id] },
      { questionId: multiQ.id, optionIds: [multiQ.options[2].id] },
      { questionId: textQ.id, text: "设备B填空" },
      { questionId: textareaQ.id, text: "设备B问答" },
    ]
    const hp = await request(`/api/public/surveys/${firstPublicId}/submit`, {
      method: "POST",
      body: { deviceId: deviceB, pass: pv.verify.json.pass, answers, website: "http://spam.example" },
    })
    check("蜜罐字段触发拒绝", hp.res.status === 400 && hp.json?.code === "REJECTED")
    check("蜜罐拦截不写入答卷", db.prepare("SELECT COUNT(*) AS c FROM votes WHERE survey_id = ?").get(firstSurveyId).c === 1)
    const okSubmit = await request(`/api/public/surveys/${firstPublicId}/submit`, {
      method: "POST",
      body: { deviceId: deviceB, pass: pv.verify.json.pass, answers },
    })
    check("设备 B 提交成功（默认非严格IP，允许 NAT 多设备）", okSubmit.res.status === 200)
  }
  {
    const pv = await passVerification(firstPublicId, deviceC)
    const publicSurvey = (await request(`/api/public/surveys/${firstPublicId}`)).json
    const qs = publicSurvey.questions
    const singleQ = qs.find((q) => q.type === "single")
    const textareaQ = qs.find((q) => q.type === "textarea")
    const answers = [
      { questionId: singleQ.id, optionIds: [singleQ.options[2].id] },
      { questionId: textareaQ.id, text: "第三次提交" },
    ]
    const r = await request(`/api/public/surveys/${firstPublicId}/submit`, {
      method: "POST",
      body: { deviceId: deviceC, pass: pv.verify.json.pass, answers },
    })
    check("设备 C 提交成功", r.res.status === 200)
  }

  console.log("== 统计、答卷明细与导出 ==")
  {
    const r = await request(`/api/admin/surveys/${firstSurveyId}/stats`, {
      headers: { Cookie: adminCookie },
    })
    check("统计接口 200", r.res.status === 200)
    check("统计答卷总数正确", r.json?.totals?.responses === 3)
    check(
      "统计包含趋势与用时分布",
      Array.isArray(r.json?.totals?.timeline) &&
        Array.isArray(r.json?.totals?.durationBuckets) &&
        r.json?.questions?.every((q) => typeof q.answeredPercent === "number")
    )
    const singleStat = r.json?.questions?.find((q) => q.type === "single")
    check("单选计数正确", singleStat?.options?.map((o) => o.count).join(",") === "1,1,1", singleStat?.options)
    const multiStat = r.json?.questions?.find((q) => q.type === "multiple")
    check("多选计数正确", multiStat?.options?.map((o) => o.count).join(",") === "1,1,1", multiStat?.options)
    const textStat = r.json?.questions?.find((q) => q.type === "text")
    check("填空题已答人数正确", textStat?.answeredCount === 2)
  }
  {
    const survey = (await request(`/api/public/surveys/${firstPublicId}`)).json
    const textQ = survey.questions.find((q) => q.type === "text")
    const r = await request(`/api/admin/surveys/${firstSurveyId}/questions/${textQ.id}/text?page=1&pageSize=10&q=${encodeURIComponent("设备B")}`, {
      headers: { Cookie: adminCookie },
    })
    check("文本答案搜索分页", r.res.status === 200 && r.json?.total === 1 && r.json?.items?.[0]?.text === "设备B填空")
  }
  {
    const r = await request(`/api/admin/surveys/${firstSurveyId}/responses?page=1&pageSize=20`, {
      headers: { Cookie: adminCookie },
    })
    check("答卷列表 200", r.res.status === 200 && r.json?.total === 3 && r.json?.items?.length === 3)
    const voteId = r.json.items[0].id
    const d = await request(`/api/admin/surveys/${firstSurveyId}/responses/${voteId}`, {
      headers: { Cookie: adminCookie },
    })
    check("答卷详情包含题目与答案", d.res.status === 200 && d.json?.response?.answers?.length === 4)
  }
  {
    const rawRes = await fetch(`${base}/api/admin/surveys/${firstSurveyId}/export?format=csv`, {
      headers: { Cookie: adminCookie },
    })
    const buf = Buffer.from(await rawRes.arrayBuffer())
    const text = buf.toString("utf8")
    check("CSV 导出 200", rawRes.status === 200 && /text\/csv/i.test(rawRes.headers.get("content-type") || ""))
    check("CSV 含 BOM 与表头", buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf && text.includes("答卷编号"))
    check("CSV 公式注入防护", text.includes("'=SUM(A1:A2)"), text.slice(0, 400))
    check("CSV 行数正确", text.split("\r\n").filter(Boolean).length === 4)
  }
  {
    const r = await request(`/api/admin/surveys/${firstSurveyId}/export?format=json`, {
      headers: { Cookie: adminCookie },
    })
    const parsed = r.json
    check("JSON 导出结构正确", r.res.status === 200 && parsed?.responses?.length === 3 && parsed?.questions?.length === 4)
  }

  console.log("== 草稿 JSON 导出 / 导入与重新发布 ==")
  {
    const draft = await request("/api/admin/surveys", {
      method: "POST",
      ...adminOpts(),
      body: { ...baseSurveyPayload, title: "草稿导入导出测试", questions: baseSurveyPayload.questions.slice(0, 2) },
    })
    check("创建草稿用于导出", draft.res.status === 201)
    const draftId = draft.json.survey.id
    const exported = await request(`/api/admin/surveys/${draftId}/export-draft`, {
      headers: { Cookie: adminCookie },
    })
    check(
      "草稿导出 JSON 200",
      exported.res.status === 200 && /application\/json/i.test(exported.res.headers.get("content-type") || "")
    )
    check(
      "草稿导出格式正确",
      exported.json?.format === "aletheia-survey" &&
        exported.json?.version === 1 &&
        exported.json?.survey?.title === "草稿导入导出测试" &&
        exported.json?.survey?.questions?.length === 2
    )
    check(
      "草稿导出包含选项文本",
      Array.isArray(exported.json?.survey?.questions?.[0]?.options) &&
        exported.json.survey.questions[0].options[0] === "选项A"
    )
    const pubExport = await request(`/api/admin/surveys/${firstSurveyId}/export-draft`, {
      headers: { Cookie: adminCookie },
    })
    check("已发布问卷不允许导出草稿 JSON", pubExport.res.status === 409 && pubExport.json?.code === "NOT_DRAFT")
    const importBody = {
      ...exported.json,
      survey: { ...exported.json.survey, title: "导入后的新草稿" },
    }
    const imported = await request("/api/admin/surveys/import", {
      method: "POST",
      ...adminOpts(),
      body: importBody,
    })
    check(
      "导入 JSON 创建新草稿",
      imported.res.status === 201 &&
        imported.json?.survey?.state === "draft" &&
        imported.json?.survey?.title === "导入后的新草稿" &&
        imported.json?.survey?.id !== draftId
    )
    check(
      "导入问卷保留题目与选项",
      imported.json?.questions?.length === 2 &&
        imported.json?.questions?.[0]?.options?.map((o) => o.label).join(",") === "选项A,选项B,选项C"
    )
    const badImport = await request("/api/admin/surveys/import", {
      method: "POST",
      ...adminOpts(),
      body: { format: "other", version: 1, survey: {} },
    })
    check("非法格式导入被拒绝", badImport.res.status === 400 && badImport.json?.code === "INVALID_IMPORT")
  }
  {
    const repPayload = {
      ...baseSurveyPayload,
      title: "重新发布测试",
      questions: [baseSurveyPayload.questions[0]],
    }
    const pub = await createAndPublish(repPayload)
    const sid = pub.survey.id
    const pid = pub.survey.publicId
    const pv = await passVerification(pid, "7".repeat(32))
    const publicSurvey = (await request(`/api/public/surveys/${pid}`)).json
    const q = publicSurvey.questions[0]
    const submitted = await request(`/api/public/surveys/${pid}/submit`, {
      method: "POST",
      body: {
        deviceId: "7".repeat(32),
        pass: pv.verify.json.pass,
        answers: [{ questionId: q.id, optionIds: [q.options[0].id] }],
      },
    })
    check("重新发布测试问卷先投 1 票", submitted.res.status === 200)
    const modified = {
      ...repPayload,
      title: "重新发布后的标题",
      questions: [{ ...baseSurveyPayload.questions[0], title: "修改后的题目", options: ["新A", "新B"] }],
    }
    const noConfirm = await request(`/api/admin/surveys/${sid}/republish`, {
      method: "POST",
      ...adminOpts(),
      body: { confirmReset: false, survey: modified },
    })
    check(
      "有答卷时未确认清空被拒绝",
      noConfirm.res.status === 409 && noConfirm.json?.code === "RESET_CONFIRM_REQUIRED"
    )
    const republished = await request(`/api/admin/surveys/${sid}/republish`, {
      method: "POST",
      ...adminOpts(),
      body: { confirmReset: true, survey: modified },
    })
    check(
      "确认后重新发布成功",
      republished.res.status === 200 &&
        republished.json?.survey?.state === "open" &&
        republished.json?.survey?.title === "重新发布后的标题"
    )
    check(
      "重新发布后答卷计数清零",
      republished.json?.survey?.responseCount === 0 &&
        db.prepare("SELECT COUNT(*) AS c FROM votes WHERE survey_id = ?").get(sid).c === 0
    )
    check(
      "重新发布后旧通行证与挑战清空",
      db.prepare("SELECT COUNT(*) AS c FROM passes WHERE survey_id = ?").get(sid).c === 0 &&
        db.prepare("SELECT COUNT(*) AS c FROM challenges WHERE survey_id = ?").get(sid).c === 0
    )
    const afterPublic = await request(`/api/public/surveys/${pid}`)
    check(
      "重新发布后公开问卷为修改后的内容",
      afterPublic.json?.title === "重新发布后的标题" &&
        afterPublic.json?.questions?.[0]?.title === "修改后的题目" &&
        afterPublic.json?.questions?.[0]?.options?.map((o) => o.label).join(",") === "新A,新B"
    )
    const closeIt = await request(`/api/admin/surveys/${sid}/close`, {
      method: "POST",
      ...adminOpts(),
    })
    check("重新发布测试问卷可手动结束", closeIt.res.status === 200 && closeIt.json?.survey?.state === "closed")
    const reopened = await request(`/api/admin/surveys/${sid}/republish`, {
      method: "POST",
      ...adminOpts(),
      body: { confirmReset: true, survey: modified },
    })
    check(
      "已结束问卷重新发布后可重新开放",
      reopened.res.status === 200 && reopened.json?.survey?.state === "open"
    )
    const invalidRepublish = await request(`/api/admin/surveys/${sid}/republish`, {
      method: "POST",
      ...adminOpts(),
      body: { confirmReset: true, survey: { ...modified, questions: [] } },
    })
    check(
      "空题目重新发布被拒绝",
      invalidRepublish.res.status === 400 && invalidRepublish.json?.code === "VALIDATION_ERROR"
    )
  }

  console.log("== 选择题“其他可填写” ==")
  {
    const otherPayload = {
      ...baseSurveyPayload,
      title: "其他可填写测试",
      questions: [
        {
          type: "single",
          title: "单选其他",
          description: "",
          required: true,
          maxSelections: null,
          placeholder: "",
          options: ["满意", "不满意", "其他"],
          otherOptionIndex: 2,
        },
        {
          type: "multiple",
          title: "多选其他",
          description: "",
          required: true,
          maxSelections: 3,
          placeholder: "",
          options: ["A", "B", "其他原因"],
          otherOptionIndex: 2,
        },
      ],
    }
    const pub = await createAndPublish(otherPayload)
    const sid = pub.survey.id
    const pid = pub.survey.publicId
    const publicSurvey = (await request(`/api/public/surveys/${pid}`)).json
    const qSingle = publicSurvey.questions[0]
    const qMulti = publicSurvey.questions[1]
    check(
      "公开选项带 allowInput",
      qSingle.options[2].allowInput === true &&
        qSingle.options[0].allowInput === false &&
        qMulti.options[2].allowInput === true
    )
    const pv = await passVerification(pid, "8".repeat(32))
    check("其他可填写测试设备验证通过", pv.verify?.res?.status === 200)
    const missingOther = await request(`/api/public/surveys/${pid}/submit`, {
      method: "POST",
      body: {
        deviceId: "8".repeat(32),
        pass: pv.verify.json.pass,
        answers: [
          { questionId: qSingle.id, optionIds: [qSingle.options[2].id] },
          { questionId: qMulti.id, optionIds: [qMulti.options[0].id] },
        ],
      },
    })
    check(
      "选择其他但未填写被拒绝",
      missingOther.res.status === 400 && missingOther.json?.code === "VALIDATION_ERROR",
      missingOther.json
    )
    const okSubmit = await request(`/api/public/surveys/${pid}/submit`, {
      method: "POST",
      body: {
        deviceId: "8".repeat(32),
        pass: pv.verify.json.pass,
        answers: [
          {
            questionId: qSingle.id,
            optionIds: [qSingle.options[2].id],
            otherText: "其他满意原因",
          },
          {
            questionId: qMulti.id,
            optionIds: [qMulti.options[0].id, qMulti.options[2].id],
            otherText: "补充原因",
          },
        ],
      },
    })
    check("带其他内容提交成功", okSubmit.res.status === 200, okSubmit.json)
    const stats = await request(`/api/admin/surveys/${sid}/stats`, {
      headers: { Cookie: adminCookie },
    })
    const singleStat = stats.json?.questions?.find((q) => q.id === qSingle.id)
    check(
      "统计保留 allowInput 并正确计数",
      singleStat?.options?.[2]?.allowInput === true && singleStat?.options?.[2]?.count === 1,
      singleStat
    )
    const otherTexts = await request(
      `/api/admin/surveys/${sid}/questions/${qSingle.id}/text?page=1&pageSize=10`,
      { headers: { Cookie: adminCookie } }
    )
    check(
      "可查询选择题的其他填写内容",
      otherTexts.res.status === 200 &&
        otherTexts.json?.total === 1 &&
        otherTexts.json?.items?.[0]?.text === "其他满意原因",
      otherTexts.json
    )
    const responses = await request(`/api/admin/surveys/${sid}/responses?page=1&pageSize=20`, {
      headers: { Cookie: adminCookie },
    })
    const voteId = responses.json?.items?.[0]?.id
    const detail = await request(`/api/admin/surveys/${sid}/responses/${voteId}`, {
      headers: { Cookie: adminCookie },
    })
    check(
      "答卷详情包含其他填写内容",
      detail.json?.response?.answers?.[0]?.text === "其他满意原因" &&
        detail.json?.response?.answers?.[1]?.text === "补充原因",
      detail.json
    )
    const rawCsv = await fetch(`${base}/api/admin/surveys/${sid}/export?format=csv`, {
      headers: { Cookie: adminCookie },
    })
    const csvText = Buffer.from(await rawCsv.arrayBuffer()).toString("utf8")
    check("CSV 导出包含其他填写内容", csvText.includes("其他：其他满意原因"), csvText.slice(0, 400))
    const jsonExport = await request(`/api/admin/surveys/${sid}/export?format=json`, {
      headers: { Cookie: adminCookie },
    })
    const exportedSingle = jsonExport.json?.responses?.[0]?.answers?.find(
      (a) => a.questionId === qSingle.id
    )
    check("JSON 导出包含 otherText", exportedSingle?.otherText === "其他满意原因", exportedSingle)

    const otherDraft = await request("/api/admin/surveys", {
      method: "POST",
      ...adminOpts(),
      body: otherPayload,
    })
    const otherDraftId = otherDraft.json?.survey?.id
    const otherExport = await request(`/api/admin/surveys/${otherDraftId}/export-draft`, {
      headers: { Cookie: adminCookie },
    })
    check(
      "草稿导出包含 otherOptionIndex",
      otherExport.json?.survey?.questions?.[0]?.otherOptionIndex === 2,
      otherExport.json?.survey?.questions?.[0]
    )
    const otherImport = await request("/api/admin/surveys/import", {
      method: "POST",
      ...adminOpts(),
      body: { ...otherExport.json, survey: { ...otherExport.json.survey, title: "其他导入草稿" } },
    })
    check(
      "草稿导入保留 allowInput 标记",
      otherImport.res.status === 201 &&
        otherImport.json?.questions?.[0]?.options?.[2]?.allowInput === true &&
        otherImport.json?.questions?.[0]?.options?.[0]?.allowInput === false,
      otherImport.json
    )
    const updatedDraft = await request(`/api/admin/surveys/${otherDraftId}`, {
      method: "PUT",
      ...adminOpts(),
      body: {
        ...otherPayload,
        questions: [{ ...otherPayload.questions[0], otherOptionIndex: 1 }],
      },
    })
    check(
      "编辑草稿可保存其他选项变更",
      updatedDraft.res.status === 200 &&
        updatedDraft.json?.questions?.[0]?.options?.[1]?.allowInput === true &&
        updatedDraft.json?.questions?.[0]?.options?.[2]?.allowInput === false,
      updatedDraft.json
    )
  }

  console.log("== 严格 IP、最大份数与截止时间 ==")
  {
    const strictPayload = {
      ...baseSurveyPayload,
      title: "严格IP问卷",
      strictIp: true,
      questions: [baseSurveyPayload.questions[0]],
    }
    const pub = await createAndPublish(strictPayload)
    const pid = pub.survey.publicId
    const sid = pub.survey.id
    const pv1 = await passVerification(pid, "d".repeat(32))
    const survey = (await request(`/api/public/surveys/${pid}`)).json
    const q = survey.questions[0]
    const s1 = await request(`/api/public/surveys/${pid}/submit`, {
      method: "POST",
      body: { deviceId: "d".repeat(32), pass: pv1.verify.json.pass, answers: [{ questionId: q.id, optionIds: [q.options[0].id] }] },
    })
    check("严格IP问卷第一票成功", s1.res.status === 200)
    const pv2 = await passVerification(pid, "e".repeat(32))
    const s2 = await request(`/api/public/surveys/${pid}/submit`, {
      method: "POST",
      body: { deviceId: "e".repeat(32), pass: pv2.verify.json.pass, answers: [{ questionId: q.id, optionIds: [q.options[0].id] }] },
    })
    check("严格IP问卷同IP第二设备被拒绝", s2.res.status === 409 && s2.json?.code === "IP_ALREADY_VOTED")
  }
  {
    const quotaPayload = {
      ...baseSurveyPayload,
      title: "限额问卷",
      maxResponses: 1,
      questions: [baseSurveyPayload.questions[0]],
    }
    const pub = await createAndPublish(quotaPayload)
    const pid = pub.survey.publicId
    const pv = await passVerification(pid, "f".repeat(32))
    const survey = (await request(`/api/public/surveys/${pid}`)).json
    const q = survey.questions[0]
    const s = await request(`/api/public/surveys/${pid}/submit`, {
      method: "POST",
      body: { deviceId: "f".repeat(32), pass: pv.verify.json.pass, answers: [{ questionId: q.id, optionIds: [q.options[0].id] }] },
    })
    check("限额问卷第 1 票成功", s.res.status === 200)
    const g = await request(`/api/public/surveys/${pid}`)
    check("达到最大份数后公开接口显示关闭", g.res.status === 200 && g.json?.state === "closed" && g.json?.closedReason === "quota")
    const ch = await getChallenge(pid, "9".repeat(32))
    check("达到最大份数后挑战接口返回 410", ch.res.status === 410 && ch.json?.code === "CLOSED")
  }
  {
    const deadlinePayload = {
      ...baseSurveyPayload,
      title: "截止时间问卷",
      deadlineAt: Date.now() + 400,
      questions: [baseSurveyPayload.questions[0]],
    }
    const pub = await createAndPublish(deadlinePayload)
    await new Promise((r) => setTimeout(r, 500))
    const g = await request(`/api/public/surveys/${pub.survey.publicId}`)
    check("超过截止时间自动关闭", g.res.status === 200 && g.json?.state === "closed" && g.json?.closedReason === "deadline")
    const settings = await request(`/api/admin/surveys/${pub.survey.id}/settings`, {
      method: "PATCH",
      ...adminOpts(),
      body: { deadlineAt: Date.now() + 3600_000, maxResponses: 10 },
    })
    check("管理员延长截止时间可重新开放", settings.res.status === 200 && settings.json?.survey?.state === "open")
  }

  console.log("== 临时账户权限隔离 ==")
  let tempAccountId = null
  let tempPassword = null
  {
    const r = await request(`/api/admin/surveys/${firstSurveyId}/temp-accounts`, {
      method: "POST",
      ...adminOpts(),
      body: { label: "只读老师", password: "", expiresAt: null },
    })
    check("创建临时账户 201", r.res.status === 201 && typeof r.json?.password === "string")
    tempAccountId = r.json?.account?.id
    tempPassword = r.json?.password
    const lookup = db
      .prepare("SELECT lookup_key FROM temp_accounts WHERE id = ?")
      .get(tempAccountId)?.lookup_key
    check("临时账户保存查找索引键", typeof lookup === "string" && lookup.length === 64)
  }
  let tempCookie = ""
  let tempCsrf = ""
  {
    const wrong = await request("/api/admin/login", {
      method: "POST",
      body: { mode: "temp", password: "Wrong-Temp-Password-123" },
    })
    check("错误临时密码登录返回 401", wrong.res.status === 401)
    const r = await request("/api/admin/login", {
      method: "POST",
      body: { mode: "temp", password: tempPassword },
    })
    check("临时密码登录成功", r.res.status === 200 && r.json?.user?.role === "temp" && r.json?.user?.surveyId === firstSurveyId)
    const raw = (typeof r.res.headers.getSetCookie === "function" ? r.res.headers.getSetCookie().join("; ") : r.res.headers.get("set-cookie")) || ""
    const m = /aletheia_session=([^;]+)/.exec(raw)
    tempCookie = m ? `aletheia_session=${m[1]}` : ""
    tempCsrf = r.json?.csrfToken || ""
  }
  {
    const okStats = await request(`/api/admin/surveys/${firstSurveyId}/stats`, { headers: { Cookie: tempCookie } })
    check("临时账户可看绑定问卷统计", okStats.res.status === 200)
    const okExport = await request(`/api/admin/surveys/${firstSurveyId}/export?format=csv`, { headers: { Cookie: tempCookie } })
    check("临时账户可导出绑定问卷", okExport.res.status === 200)
    const other = await request(`/api/admin/surveys/${firstSurveyId + 1}/stats`, { headers: { Cookie: tempCookie } })
    check("临时账户不能看其他问卷", other.res.status === 403)
    const create = await request("/api/admin/surveys", {
      method: "POST",
      cookie: tempCookie,
      csrf: tempCsrf,
      body: baseSurveyPayload,
    })
    check("临时账户不能新建问卷", create.res.status === 403)
    const tempList = await request(`/api/admin/surveys/${firstSurveyId}/temp-accounts`, { headers: { Cookie: tempCookie } })
    check("临时账户不能管理临时账户", tempList.res.status === 403)
    const tempImport = await request("/api/admin/surveys/import", {
      method: "POST",
      cookie: tempCookie,
      csrf: tempCsrf,
      body: { format: "aletheia-survey", version: 1, survey: baseSurveyPayload },
    })
    check("临时账户不能导入 JSON", tempImport.res.status === 403)
    const tempExportDraft = await request(`/api/admin/surveys/${firstSurveyId}/export-draft`, {
      headers: { Cookie: tempCookie },
    })
    check("临时账户不能导出草稿 JSON", tempExportDraft.res.status === 403)
    const delResp = await request(`/api/admin/surveys/${firstSurveyId}/responses/1`, {
      method: "DELETE",
      cookie: tempCookie,
      csrf: tempCsrf,
    })
    check("临时账户不能删除答卷", delResp.res.status === 403)
  }
  {
    const r = await request(`/api/admin/temp-accounts/${tempAccountId}`, {
      method: "DELETE",
      ...adminOpts(),
    })
    check("管理员删除临时账户", r.res.status === 200)
    const me = await request("/api/admin/me", { headers: { Cookie: tempCookie } })
    check("删除临时账户后原会话立即失效", me.res.status === 401)
  }

  console.log("== 结束设置、手动结束与删除答卷 ==")
  {
    const r = await request(`/api/admin/surveys/${firstSurveyId}/responses/1`, {
      method: "DELETE",
      ...adminOpts(),
    })
    check("管理员删除答卷", r.res.status === 200)
    const stats = await request(`/api/admin/surveys/${firstSurveyId}/stats`, { headers: { Cookie: adminCookie } })
    check("删除后统计同步减少", stats.json?.totals?.responses === 2)
  }
  {
    const r = await request(`/api/admin/surveys/${firstSurveyId}/close`, {
      method: "POST",
      ...adminOpts(),
    })
    check("手动结束问卷", r.res.status === 200 && r.json?.survey?.state === "closed" && r.json?.survey?.closedReason === "manual")
    const g = await request(`/api/public/surveys/${firstPublicId}`)
    check("结束后公开接口返回关闭状态", g.res.status === 200 && g.json?.state === "closed")
  }
  {
    const r = await request("/api/admin/login", {
      method: "POST",
      body: { mode: "admin", username: "admin", password: "SmokeTest-Pass-123" },
    })
    const raw = (typeof r.res.headers.getSetCookie === "function" ? r.res.headers.getSetCookie().join("; ") : r.res.headers.get("set-cookie")) || ""
    const m = /aletheia_session=([^;]+)/.exec(raw)
    const freshCookie = m ? `aletheia_session=${m[1]}` : ""
    const lo = await request("/api/admin/logout", {
      method: "POST",
      cookie: freshCookie,
      csrf: r.json?.csrfToken,
    })
    check("退出登录成功", lo.res.status === 200)
    const me = await request("/api/admin/me", { headers: { Cookie: freshCookie } })
    check("退出后会话失效", me.res.status === 401)
  }
  {
    const r = await request("/api/public/surveys/doesnotexist")
    check("不存在问卷返回 404", r.res.status === 404)
    const bad = await fetch(`${base}/api/public/surveys/${firstPublicId}/challenge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad json",
    })
    check("非法 JSON 返回 400", bad.status === 400)
  }
  {
    const r = await fetch(`${base}/admin/`)
    const html = await r.text()
    check("管理后台静态页可访问", r.status === 200 && html.includes('<div id="root"></div>'))
    check("管理后台带 CSP 头", (r.headers.get("content-security-policy") || "").includes("default-src 'self'"))
  }
} catch (err) {
  failed++
  console.error("测试脚本异常：", err)
} finally {
  try {
    server.close()
  } catch {
    // ignore
  }
  try {
    db.close()
  } catch {
    // ignore
  }
  await new Promise((r) => setTimeout(r, 100))
  for (const suffix of ["", "-wal", "-shm"]) {
    const f = dbFile + suffix
    if (existsSync(f)) {
      try {
        rmSync(f)
      } catch {
        // ignore
      }
    }
  }
}

console.log(`\n结果：${passed} 通过，${failed} 失败`)
if (failed > 0) process.exit(1)
