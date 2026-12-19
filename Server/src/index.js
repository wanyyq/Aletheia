import { config } from "./config.js"
import { db, startCleanupLoop } from "./db.js"
import { app } from "./app.js"

const cleanupTimer = startCleanupLoop()

const server = app.listen(config.port, config.host, () => {
  console.log(`[Aletheia] 服务已启动: http://${config.host}:${config.port}`)
  console.log(`[Aletheia] 管理后台: http://${config.host}:${config.port}/admin/`)
  console.log(`[Aletheia] 数据库: ${config.dbPath}`)
})

server.requestTimeout = 30_000
server.headersTimeout = 20_000
server.keepAliveTimeout = 65_000

let shuttingDown = false
function shutdown(signal) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`[Aletheia] 收到 ${signal}，正在关闭...`)
  clearInterval(cleanupTimer)
  server.close(() => {
    try {
      db.close()
    } catch {
      // ignore
    }
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 8000).unref()
}

process.on("SIGINT", () => shutdown("SIGINT"))
process.on("SIGTERM", () => shutdown("SIGTERM"))
