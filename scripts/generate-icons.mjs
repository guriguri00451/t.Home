// アイコン生成: 図形定義（コインと家）から SVG と PNG を出力する。
// 外部の画像パッケージは使わず、node 標準の zlib だけで PNG を書く。
// 使い方: node scripts/generate-icons.mjs
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const VIEW = 512
const SUPERSAMPLE = 4 // 1px あたり 4x4 点でアンチエイリアス
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')

// 図形は 512x512 座標。maskable の安全領域（中心から半径 ~205）に収まる配置にしてあるので、
// any / maskable で同じ絵を使い回せる。
const SHAPES = [
  { type: 'rect', x: 0, y: 0, w: VIEW, h: VIEW, fill: '#2f855a' },
  { type: 'poly', points: [[96, 275], [256, 135], [416, 275]], fill: '#fffaf0' },
  { type: 'rect', x: 140, y: 270, w: 232, h: 130, fill: '#fffaf0' },
  { type: 'circle', cx: 256, cy: 322, r: 62, fill: '#f6c945' },
  { type: 'circle', cx: 256, cy: 322, r: 42, fill: '#d69e2e' },
  { type: 'circle', cx: 256, cy: 322, r: 34, fill: '#f6c945' },
]

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))

function contains(shape, x, y) {
  switch (shape.type) {
    case 'rect':
      return x >= shape.x && x < shape.x + shape.w && y >= shape.y && y < shape.y + shape.h
    case 'circle':
      return (x - shape.cx) ** 2 + (y - shape.cy) ** 2 <= shape.r ** 2
    case 'poly': {
      let isInside = false
      const pts = shape.points
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i]
        const [xj, yj] = pts[j]
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) isInside = !isInside
      }
      return isInside
    }
  }
}

function toSvg() {
  const body = SHAPES.map((s) => {
    if (s.type === 'rect') return `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="${s.fill}"/>`
    if (s.type === 'circle') return `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r}" fill="${s.fill}"/>`
    return `<polygon points="${s.points.map((p) => p.join(',')).join(' ')}" fill="${s.fill}"/>`
  }).join('\n  ')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${VIEW} ${VIEW}">\n  ${body}\n</svg>\n`
}

function rasterize(size) {
  const scale = VIEW / size
  const pixels = Buffer.alloc(size * size * 3)
  const samples = SUPERSAMPLE * SUPERSAMPLE
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0]
      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const x = (px + (sx + 0.5) / SUPERSAMPLE) * scale
          const y = (py + (sy + 0.5) / SUPERSAMPLE) * scale
          let rgb = [0, 0, 0]
          // 後に描く図形が上に重なる
          for (const shape of SHAPES) if (contains(shape, x, y)) rgb = hexToRgb(shape.fill)
          sum[0] += rgb[0]; sum[1] += rgb[1]; sum[2] += rgb[2]
        }
      }
      const o = (py * size + px) * 3
      pixels[o] = Math.round(sum[0] / samples)
      pixels[o + 1] = Math.round(sum[1] / samples)
      pixels[o + 2] = Math.round(sum[2] / samples)
    }
  }
  return pixels
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const head = Buffer.alloc(4)
  head.writeUInt32BE(data.length)
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(typeAndData))
  return Buffer.concat([head, typeAndData, crc])
}

function encodePng(size, rgb) {
  const stride = size * 3
  const raw = Buffer.alloc((stride + 1) * size) // 各行の先頭はフィルタ種別 0（None）
  for (let y = 0; y < size; y++) rgb.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // color type: RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync(OUT_DIR, { recursive: true })
writeFileSync(join(OUT_DIR, 'icon.svg'), toSvg())
const targets = [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-512.png', 512],
]
for (const [name, size] of targets) writeFileSync(join(OUT_DIR, name), encodePng(size, rasterize(size)))
console.log(`generated: icon.svg, ${targets.map(([n]) => n).join(', ')}`)
