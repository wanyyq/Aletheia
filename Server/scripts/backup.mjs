import Database from "better-sqlite3"
import { existsSync, mkdirSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { config, rootDir } from "../src/config.js"

if (!existsSync(config.dbPath)) {
  console.error(`数据库文件不存在：${config.dbPath}`)
  process.exit(1)
}

const now = new Date()
const pad = (n) => String(n).padStart(2, "0")
const stamp =
  `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
  `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
const destination = process.argv[2]
  ? resolve(process.cwd(), process.argv[2])
  : join(rootDir, "backups", `aletheia-${stamp}.db`)

mkdirSync(dirname(destination), { recursive: true })

const source = new Database(config.dbPath)
source.pragma("busy_timeout = 5000")
try {
  await source.backup(destination)
} finally {
  source.close()
}

const verify = new Database(destination, { readonly: true })
try {
  const integrity = verify.prepare("PRAGMA integrity_check").pluck().get()
  if (integrity !== "ok") {
    throw new Error(`备份完整性检查失败: ${String(integrity)}`)
  }
  const surveyCount = verify.prepare("SELECT COUNT(*) FROM surveys").pluck().get()
  const voteCount = verify.prepare("SELECT COUNT(*) FROM votes").pluck().get()
  console.log(`备份成功：${destination}`)
  console.log(`完整性：ok，问卷 ${surveyCount} 份，答卷 ${voteCount} 份`)
} finally {
  verify.close()
}
