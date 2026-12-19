export class HttpError extends Error {
  constructor(status, message, code = "ERROR", details = undefined) {
    super(message)
    this.name = "HttpError"
    this.status = status
    this.code = code
    this.details = details
  }
}

export function sendError(res, status, message, code = "ERROR", details) {
  const body = { error: message, code }
  if (details !== undefined) body.details = details
  return res.status(status).json(body)
}

export function errorToResponse(res, err) {
  if (err instanceof HttpError) {
    return sendError(res, err.status, err.message, err.code, err.details)
  }
  console.error("[server error]", err)
  return sendError(res, 500, "服务器内部错误", "INTERNAL_ERROR")
}

export function isPlainObject(value) {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  )
}

export function isInteger(value) {
  return typeof value === "number" && Number.isInteger(value) && Number.isSafeInteger(value)
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function sanitizeText(value, maxLength) {
  let out = ""
  for (const ch of value) {
    const code = ch.codePointAt(0)
    if (ch === "\n" || ch === "\t") {
      out += ch
    } else if (ch === "\r") {
      continue
    } else if (code < 0x20 || code === 0x7f) {
      continue
    } else {
      out += ch
    }
    if (out.length > maxLength + 1) break
  }
  return out.trim()
}
