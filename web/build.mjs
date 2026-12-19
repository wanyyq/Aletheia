import { createCipheriv, randomBytes } from "node:crypto"
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { createInterface } from "node:readline/promises"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"

const root = dirname(fileURLToPath(import.meta.url))
const outDir = resolve(root, "..", "web-dist")

function readDefaultApiBase() {
  try {
    const source = readFileSync(join(root, "config.js"), "utf8")
    const match = /apiBase\s*:\s*["']([^"']*)["']/.exec(source)
    return match ? match[1].trim().replace(/\/+$/, "") : ""
  } catch {
    return ""
  }
}

function normalizeApiBase(input) {
  let raw = String(input || "").trim()
  if (!raw) return { ok: true, value: "" }
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(raw)) raw = `https://${raw}`
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, error: "URL 格式不正确" }
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, error: "仅支持 http/https 地址" }
  }
  const localHosts = ["localhost", "127.0.0.1", "::1", "[::1]"]
  if (parsed.protocol === "http:" && !localHosts.includes(parsed.hostname)) {
    return { ok: false, error: "生产环境必须使用 HTTPS（仅 localhost/127.0.0.1 允许 http）" }
  }
  if (parsed.username || parsed.password) return { ok: false, error: "地址不能包含用户名或密码" }
  if (parsed.search || parsed.hash) return { ok: false, error: "地址不能包含查询参数或 #" }
  return { ok: true, value: (parsed.origin + parsed.pathname).replace(/\/+$/, "") }
}

async function askApiBase(current) {
  if (process.env.ALETHEIA_API_BASE !== undefined) {
    const result = normalizeApiBase(process.env.ALETHEIA_API_BASE)
    if (!result.ok) throw new Error(`ALETHEIA_API_BASE 无效：${result.error}`)
    return result.value
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  try {
    for (let attempt = 0; attempt < 20; attempt++) {
      const hint = current ? `（直接回车沿用 ${current}）` : "（直接回车表示与页面同源）"
      let answer = ""
      try {
        answer = (await rl.question(`请输入后端 API 地址，例如 https://api.example.com ${hint}: `)).trim()
      } catch {
        return current
      }
      const result = normalizeApiBase(answer || current)
      if (result.ok) return result.value
      console.error(`地址无效：${result.error}`)
      if (!process.stdin.isTTY) throw new Error(`API 地址无效：${result.error}`)
    }
    throw new Error("输入无效次数过多")
  } finally {
    rl.close()
  }
}

function minifyHtml(source) {
  return source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/>\s+</g, "><")
    .replace(/\s{2,}/g, " ")
    .trim()
}

function minifyCss(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .replace(/\s*([{};])\s*/g, "$1")
    .replace(/:\s+/g, ":")
    .replace(/;}/g, "}")
    .trim()
}

function minifyJs(source) {
  const lines = source.split(/\r?\n/)
  const out = []
  for (const raw of lines) {
    const line = raw.trim()
    if (!line) continue
    if (line.startsWith("//")) continue
    out.push(line)
  }
  return out.join("\n")
}

function encryptApp(source) {
  const plain = Buffer.from(minifyJs(source), "utf8")
  const gz = gzipSync(plain, { level: 9 })
  const key = randomBytes(32)
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 })
  const ciphertext = Buffer.concat([cipher.update(gz), cipher.final()])
  const tag = cipher.getAuthTag()
  const payload = Buffer.concat([iv, ciphertext, tag]).toString("base64")
  const keyB64 = key.toString("base64")

  const loader = `(function(){var d=document;function fail(m){var a=d.getElementById("app");if(!a)return;a.textContent="";var e=d.createElement("div");e.className="screen";var c=d.createElement("div");c.className="card card-center";var i=d.createElement("div");i.className="notice-icon";i.textContent="!";var t=d.createElement("p");t.className="intro intro-center";t.textContent=m;c.appendChild(i);c.appendChild(t);e.appendChild(c);a.appendChild(e)}function b64(s){var b=atob(s),a=new Uint8Array(b.length);for(var i=0;i<b.length;i++)a[i]=b.charCodeAt(i);return a}if(!(window.crypto&&window.crypto.subtle&&window.DecompressionStream&&window.Blob&&window.URL&&URL.createObjectURL)){fail("当前浏览器版本过低，无法加载问卷页面，请升级浏览器后重试。");return}(async function(){try{var raw=b64("__PAYLOAD__"),iv=raw.slice(0,12),ct=raw.slice(12),key=await crypto.subtle.importKey("raw",b64("__KEY__"),{name:"AES-GCM"},false,["decrypt"]),gz=await crypto.subtle.decrypt({name:"AES-GCM",iv:iv,tagLength:128},key,ct),stream=new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip")),code=await new Response(stream).text(),url=URL.createObjectURL(new Blob([code],{type:"text/javascript"})),s=d.createElement("script");s.src=url;s.onload=function(){URL.revokeObjectURL(url)};s.onerror=function(){URL.revokeObjectURL(url);fail("页面脚本加载失败，请刷新重试。")};(d.body||d.documentElement).appendChild(s)}catch(e){fail("页面解密失败，请刷新重试。")}})()})()`
    .replace("__PAYLOAD__", payload)
    .replace("__KEY__", keyB64)

  return {
    code: loader,
    plainBytes: plain.length,
    gzBytes: gz.length,
    encBytes: Buffer.byteLength(payload),
  }
}

const apiBase = await askApiBase(readDefaultApiBase())

rmSync(outDir, { recursive: true, force: true })
mkdirSync(join(outDir, "resources"), { recursive: true })
mkdirSync(join(outDir, "vendor"), { recursive: true })

writeFileSync(join(outDir, "index.html"), minifyHtml(readFileSync(join(root, "index.html"), "utf8")), "utf8")
writeFileSync(join(outDir, "styles.css"), minifyCss(readFileSync(join(root, "styles.css"), "utf8")), "utf8")
const encrypted = encryptApp(readFileSync(join(root, "app.js"), "utf8"))
writeFileSync(join(outDir, "app.js"), encrypted.code, "utf8")
writeFileSync(
  join(outDir, "config.js"),
  `window.ALETHEIA_CONFIG = {\n  apiBase: ${JSON.stringify(apiBase)},\n}\n`,
  "utf8"
)
copyFileSync(join(root, "resources", "google_sans_flex.woff"), join(outDir, "resources", "google_sans_flex.woff"))
copyFileSync(join(root, "vendor", "gsap.min.js"), join(outDir, "vendor", "gsap.min.js"))
for (const rel of ["_headers", "vercel.json"]) {
  if (existsSync(join(root, rel))) copyFileSync(join(root, rel), join(outDir, rel))
}

const files = [
  "index.html",
  "styles.css",
  "app.js",
  "config.js",
  "resources/google_sans_flex.woff",
  "vendor/gsap.min.js",
]
for (const rel of ["_headers", "vercel.json"]) {
  if (existsSync(join(outDir, rel))) files.push(rel)
}

let total = 0
for (const rel of files) {
  const size = statSync(join(outDir, rel)).size
  total += size
  console.log(`${rel.padEnd(36)} ${String(size).padStart(8)} bytes`)
}
console.log(`API_BASE: ${apiBase || "(same-origin)"}`)
console.log(
  `app.js encrypted: plain=${encrypted.plainBytes} gzip=${encrypted.gzBytes} base64=${encrypted.encBytes}`
)
console.log(`TOTAL                                ${String(total).padStart(8)} bytes (${(total / 1024).toFixed(1)} KiB)`)
if (total >= 150_000) {
  console.error("产物超过 150KB 限制！")
  process.exit(1)
}
