/**
 * Writes the app icons as PNGs with no image dependencies: a dark tile with an
 * amber play triangle, supersampled 3x for smooth edges. Full-bleed background
 * so iOS can apply its own corner mask.
 */
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'

const BG = [0x16, 0x16, 0x1a]
const FG = [0xf5, 0xa5, 0x24]

const crcTable = (() => {
  const table = new Int32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c
  }
  return table
})()

function crc32(buf) {
  let c = -1
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ -1) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

function png(size, pixels) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 2 // truecolour
  const raw = Buffer.alloc(size * (size * 3 + 1))
  let offset = 0
  for (let y = 0; y < size; y += 1) {
    raw[offset] = 0 // no filter
    offset += 1
    for (let x = 0; x < size; x += 1) {
      const p = pixels[y * size + x]
      raw[offset] = p[0]
      raw[offset + 1] = p[1]
      raw[offset + 2] = p[2]
      offset += 3
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** Play triangle, kept inside the central 60% so a circular mask can't clip it. */
function coverage(nx, ny) {
  const ax = 0.38
  const bx = 0.68
  const top = 0.30
  const bottom = 0.70
  if (nx < ax || nx > bx) return 0
  const t = (nx - ax) / (bx - ax)
  const halfHeight = ((bottom - top) / 2) * (1 - t)
  const mid = (top + bottom) / 2
  return ny >= mid - halfHeight && ny <= mid + halfHeight ? 1 : 0
}

function render(size) {
  const pixels = new Array(size * size)
  const samples = 3
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let hit = 0
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const nx = (x + (sx + 0.5) / samples) / size
          const ny = (y + (sy + 0.5) / samples) / size
          hit += coverage(nx, ny)
        }
      }
      const a = hit / (samples * samples)
      pixels[y * size + x] = [
        Math.round(BG[0] + (FG[0] - BG[0]) * a),
        Math.round(BG[1] + (FG[1] - BG[1]) * a),
        Math.round(BG[2] + (FG[2] - BG[2]) * a),
      ]
    }
  }
  return pixels
}

mkdirSync(new URL('../public/', import.meta.url), { recursive: true })
for (const [name, size] of [
  ['apple-touch-icon.png', 180],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
]) {
  const file = new URL(`../public/${name}`, import.meta.url)
  writeFileSync(file, png(size, render(size)))
  console.log('wrote', name, size)
}
