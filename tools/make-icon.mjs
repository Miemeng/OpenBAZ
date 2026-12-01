// 生成打包用的应用图标（`build/icon.png`，512 × 512、透明背景）。
//
// 图形 = OpenBaz 的标识：**瘦长空心菱形**（宽 ≈ 0.65 × 高）+ **金属渐变蓝**（亮边 → 深蓝 → 反光条 → 深蓝）。
// 只依赖 Node 内置模块（zlib），自己编码 PNG —— 这样打包前不必再装图片工具。
// 运行：`npm run icon`（`desktop:pack` 会自动先调它）；electron-builder 会把这张 PNG 转成 .ico。
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const SIZE = 512
/** 每像素的超采样倍率（抗锯齿） */
const SAMPLES = 4
/** 菱形的半高（占画面比例）与半宽（宽 = 0.65 × 高） */
const HALF_HEIGHT = 0.98
const HALF_WIDTH = HALF_HEIGHT * 0.65
/** 内圈比例：`s = |x|/半宽 + |y|/半高`，只有 s 落在 [INNER, 1] 才是实体（空心菱形） */
const INNER = 0.70

const OUT = join(process.cwd(), 'build', 'icon.png')

/** 线性插值 */
function mix(a, b, t) {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  }
}

/** 沿竖向的金属渐变（t: 0 = 顶、1 = 底），在 t≈0.5 处加一条斜向反光 */
function colorAt(nx, ny) {
  const t = Math.min(1, Math.max(0, (ny + 1) / 2))
  const top = { r: 234, g: 246, b: 255 }
  const mid = { r: 110, g: 170, b: 228 }
  const deep = { r: 31, g: 79, b: 143 }
  const bottom = { r: 18, g: 42, b: 80 }

  let c
  if (t < 0.42) c = mix(top, mid, t / 0.42)
  else if (t < 0.78) c = mix(mid, deep, (t - 0.42) / 0.36)
  else c = mix(deep, bottom, (t - 0.78) / 0.22)

  // 斜向反光条：沿 (nx*0.8 + ny*0.6) 的一条窄带提亮
  const band = Math.exp(-Math.pow((nx * 0.8 + ny * 0.6 + 0.05) / 0.16, 2))
  if (band > 0.02) c = mix(c, { r: 191, g: 226, b: 255 }, 0.45 * band)
  return c
}

/** 计算一个采样点的颜色与是否在实体内 */
function sample(nx, ny) {
  const s = Math.abs(nx) / HALF_WIDTH + Math.abs(ny) / HALF_HEIGHT
  if (s > 1 || s < INNER) return null

  const c = colorAt(nx, ny)
  // 外缘压暗（描边感）+ 内缘略暗（避免扁平）
  const edge = s > 0.97 ? 0.55 : s < INNER + 0.03 ? 0.78 : 1
  return {
    r: Math.round(c.r * edge),
    g: Math.round(c.g * edge),
    b: Math.round(c.b * edge),
  }
}

/** 生成 RGBA 像素 */
function render() {
  const rgba = Buffer.alloc(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      let r = 0
      let g = 0
      let b = 0
      let hits = 0
      for (let sy = 0; sy < SAMPLES; sy += 1) {
        for (let sx = 0; sx < SAMPLES; sx += 1) {
          const px = x + (sx + 0.5) / SAMPLES
          const py = y + (sy + 0.5) / SAMPLES
          const nx = (px / SIZE) * 2 - 1
          const ny = (py / SIZE) * 2 - 1
          const hit = sample(nx, ny)
          if (hit === null) continue
          r += hit.r
          g += hit.g
          b += hit.b
          hits += 1
        }
      }
      const at = (y * SIZE + x) * 4
      if (hits === 0) continue
      rgba[at] = Math.round(r / hits)
      rgba[at + 1] = Math.round(g / hits)
      rgba[at + 2] = Math.round(b / hits)
      rgba[at + 3] = Math.round((hits / (SAMPLES * SAMPLES)) * 255)
    }
  }
  return rgba
}

/** CRC32（PNG 每个 chunk 的校验） */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length, 0)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body), 0)
  return Buffer.concat([length, body, crc])
}

/** 把 RGBA 像素编码成 PNG（8 位 / RGBA / 无隔行） */
function encodePng(rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(SIZE, 0)
  ihdr.writeUInt32BE(SIZE, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type: RGBA
  ihdr[10] = 0 // compression
  ihdr[11] = 0 // filter
  ihdr[12] = 0 // interlace

  const stride = SIZE * 4
  const raw = Buffer.alloc((stride + 1) * SIZE)
  for (let y = 0; y < SIZE; y += 1) {
    raw[y * (stride + 1)] = 0 // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride)
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

mkdirSync(join(process.cwd(), 'build'), { recursive: true })
const png = encodePng(render())
writeFileSync(OUT, png)
console.log(`图标已生成：${OUT}（${SIZE}×${SIZE}，${String(png.length)} 字节）`)
