import { randomBytes, randomInt } from "node:crypto"
import { deflateSync } from "node:zlib"

export const CHALLENGE_SHAPES = Object.freeze(["circle", "square", "triangle", "diamond"])
export const CHALLENGE_COLORS = Object.freeze([
  "#1cb0f6",
  "#58cc02",
  "#ff9600",
  "#ce82ff",
  "#ff4b4b",
])

const W = 360
const H = 112
const R = 33
const CENTERS = [
  { x: 62, y: 56 },
  { x: 180, y: 56 },
  { x: 298, y: 56 },
]
const ARROWS = [
  { x: 121, y: 56 },
  { x: 239, y: 56 },
]

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, "ascii")
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crc])
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const stride = width * 4
  const raw = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }
  const idat = deflateSync(raw, { level: 6 })
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ])
}

function hexToRgb(hex) {
  const h = hex.replace("#", "")
  return {
    r: Number.parseInt(h.slice(0, 2), 16),
    g: Number.parseInt(h.slice(2, 4), 16),
    b: Number.parseInt(h.slice(4, 6), 16),
  }
}

function shapeInside(shape, u, v) {
  switch (shape) {
    case "circle":
      return u * u + v * v <= 0.92 * 0.92
    case "square":
      return Math.abs(u) <= 0.8 && Math.abs(v) <= 0.8
    case "diamond":
      return Math.abs(u) + Math.abs(v) <= 0.98
    case "triangle": {
      const tip = -0.9
      const base = 0.78
      if (v < tip || v > base) return false
      const half = ((v - tip) / (base - tip)) * 0.88
      return Math.abs(u) <= half
    }
    default:
      return false
  }
}

function setPixel(buf, x, y, r, g, b) {
  if (x < 0 || y < 0 || x >= W || y >= H) return
  const i = (y * W + x) * 4
  buf[i] = r
  buf[i + 1] = g
  buf[i + 2] = b
  buf[i + 3] = 255
}

const maskCache = new Map()

function getShapeMask(shape) {
  let mask = maskCache.get(shape)
  if (mask) return mask
  mask = []
  const bound = R + 1
  for (let dy = -bound; dy <= bound; dy++) {
    for (let dx = -bound; dx <= bound; dx++) {
      let hits = 0
      for (let sy = 0; sy < 3; sy++) {
        for (let sx = 0; sx < 3; sx++) {
          const u = (dx + (sx + 0.5) / 3) / R
          const v = (dy + (sy + 0.5) / 3) / R
          if (shapeInside(shape, u, v)) hits++
        }
      }
      if (hits > 0) mask.push({ dx, dy, a: hits / 9 })
    }
  }
  maskCache.set(shape, mask)
  return mask
}

function drawIcon(buf, cx, cy, shape, hex) {
  const { r, g, b } = hexToRgb(hex)
  const mask = getShapeMask(shape)
  for (const { dx, dy, a } of mask) {
    const x = cx + dx
    const y = cy + dy
    if (x < 0 || y < 0 || x >= W || y >= H) continue
    setPixel(
      buf,
      x,
      y,
      Math.round(255 * (1 - a) + r * a),
      Math.round(255 * (1 - a) + g * a),
      Math.round(255 * (1 - a) + b * a)
    )
  }
}

function drawArrow(buf, cx, cy) {
  const { r, g, b } = hexToRgb("#c7ced6")
  const x0 = cx - 8
  const x1 = cx + 8
  for (let y = cy - 10; y <= cy + 10; y++) {
    for (let x = x0; x <= x1; x++) {
      let hits = 0
      for (let sy = 0; sy < 3; sy++) {
        for (let sx = 0; sx < 3; sx++) {
          const fx = x + (sx + 0.5) / 3
          const fy = y + (sy + 0.5) / 3
          const halfH = ((x1 - fx) / (x1 - x0)) * 9
          if (fx >= x0 && fx <= x1 && Math.abs(fy - cy) <= halfH) hits++
        }
      }
      if (hits === 0) continue
      const a = hits / 9
      setPixel(
        buf,
        x,
        y,
        Math.round(255 * (1 - a) + r * a),
        Math.round(255 * (1 - a) + g * a),
        Math.round(255 * (1 - a) + b * a)
      )
    }
  }
}

let baseCanvas = null

function getBaseCanvas() {
  if (!baseCanvas) {
    baseCanvas = Buffer.alloc(W * H * 4, 255)
    for (const arrow of ARROWS) drawArrow(baseCanvas, arrow.x, arrow.y)
  }
  return baseCanvas
}

export function renderSequencePng(sequence) {
  const buf = Buffer.from(getBaseCanvas())
  sequence.forEach((combo, i) => {
    const c = CENTERS[i]
    drawIcon(buf, c.x, c.y, combo.shape, combo.color)
  })
  return encodePng(W, H, buf)
}

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

function comboKey(combo) {
  return `${combo.shape}:${combo.color}`
}

function allCombos() {
  const out = []
  for (const shape of CHALLENGE_SHAPES) {
    for (const color of CHALLENGE_COLORS) {
      out.push({ shape, color })
    }
  }
  return out
}

export function pickRandomCombos(count, exclude) {
  const pool = shuffle(allCombos().filter((c) => !exclude.has(comboKey(c))))
  return pool.slice(0, count)
}

export function generateChallengeData() {
  const targets = pickRandomCombos(3, new Set())
  const exclude = new Set(targets.map(comboKey))
  const distractors = pickRandomCombos(3, exclude)
  const options = shuffle([...targets, ...distractors]).map((combo) => ({
    id: randomBytes(4).toString("hex"),
    shape: combo.shape,
    color: combo.color,
  }))
  const answer = targets
    .map((t) => options.find((o) => o.shape === t.shape && o.color === t.color).id)
    .join(",")
  return { sequence: targets, options, answer }
}
