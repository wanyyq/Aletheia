import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = dirname(fileURLToPath(import.meta.url))
const outDir = resolve(root, "..", "web-dist")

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

rmSync(outDir, { recursive: true, force: true })
mkdirSync(join(outDir, "resources"), { recursive: true })
mkdirSync(join(outDir, "vendor"), { recursive: true })

writeFileSync(join(outDir, "index.html"), minifyHtml(readFileSync(join(root, "index.html"), "utf8")), "utf8")
writeFileSync(join(outDir, "styles.css"), minifyCss(readFileSync(join(root, "styles.css"), "utf8")), "utf8")
writeFileSync(join(outDir, "app.js"), minifyJs(readFileSync(join(root, "app.js"), "utf8")), "utf8")
copyFileSync(join(root, "config.js"), join(outDir, "config.js"))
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
console.log(`TOTAL                                ${String(total).padStart(8)} bytes (${(total / 1024).toFixed(1)} KiB)`)
if (total >= 150_000) {
  console.error("产物超过 150KB 限制！")
  process.exit(1)
}
