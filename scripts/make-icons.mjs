// Generates resources/icon.png (256 px, app + installer) and resources/tray.png (32 px).
// The approved Visor V in Warm Stone. Geometry also drives the renderer's SVG mark.
// Run: node scripts/make-icons.mjs
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const ts = require('typescript')
const source = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../src/shared/brand.ts'), 'utf8')
const brand = {}
new Function('exports', ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(brand)
const { BRAND_COLORS, BRAND_V_POINTS, BRAND_VISOR_POINTS } = brand

const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}

function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x + 0.5, y + 0.5, size)
      const o = y * (size * 4 + 1) + 1 + x * 4
      raw[o] = r
      raw[o + 1] = g
      raw[o + 2] = b
      raw[o + 3] = a
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const colors = Object.fromEntries(Object.entries(BRAND_COLORS).map(([name, hex]) => [name, rgb(hex)]))

function inPolygon(x, y, points) {
  let inside = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i]
    const [xj, yj] = points[j]
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}

function pixel(x, y, size) {
  const sum = [0, 0, 0]
  let covered = 0
  for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) {
    const u = ((x - 0.5 + (sx + 0.5) / 4) / size) * 64
    const v = ((y - 0.5 + (sy + 0.5) / 4) / size) * 64
    const dx = Math.max(Math.abs(u - 32) - 18, 0)
    const dy = Math.max(Math.abs(v - 32) - 18, 0)
    if (dx * dx + dy * dy > 14 * 14) continue
    const color = inPolygon(u, v, BRAND_VISOR_POINTS) ? colors.sand : inPolygon(u, v, BRAND_V_POINTS) ? colors.ivory : colors.stone
    for (let i = 0; i < 3; i++) sum[i] += color[i]
    covered++
  }
  return [...sum.map((v) => covered ? Math.round(v / covered) : 0), Math.round(255 * covered / 16)]
}

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'resources')
fs.mkdirSync(out, { recursive: true })
fs.writeFileSync(path.join(out, 'icon.png'), png(512, pixel))
fs.writeFileSync(path.join(out, 'tray.png'), png(32, pixel))
const points = (p) => p.map((point) => point.join(',')).join(' ')
fs.writeFileSync(path.join(out, 'vizor-logo.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${BRAND_COLORS.stone}"/><polygon points="${points(BRAND_V_POINTS)}" fill="${BRAND_COLORS.ivory}"/><polygon points="${points(BRAND_VISOR_POINTS)}" fill="${BRAND_COLORS.sand}"/></svg>\n`)
console.log('wrote', path.join(out, 'icon.png'), 'and tray.png')
