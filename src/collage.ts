import type { Cfg, Highlight } from './types'

export const PRESETS: Record<string, [string, string]> = {
  '1080x1350': ['Instagram Portrait', '4:5'],
  '1080x1080': ['Square', '1:1'],
  '1080x1920': ['Instagram Story', '9:16'],
  '1920x1080': ['Desktop Landscape', '16:9'],
  '1080x1440': ['Classic Portrait', '3:4'],
  custom: ['Custom Size', 'custom'],
}

export const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

const RING = [0, 0.06, 0.1]
const cache = new Map<string, Promise<HTMLImageElement | null>>()
const drawTokens = new WeakMap<HTMLCanvasElement, number>()

const load = (h: Highlight): Promise<HTMLImageElement | null> => {
  const key = h.coverImage || h.id
  let p = cache.get(key)
  if (!p) {
    p = new Promise((resolve) => {
      if (!h.coverImage) return resolve(null)
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => resolve(null)
      img.src = h.coverImage
    })
    cache.set(key, p)
  }
  return p
}

/** Grid layout: fixed columns, left-aligned rows (matches the reference) unless `center` is on. */
export function layout(c: Cfg, W: number, H: number, n: number) {
  if (n <= 0) return []
  const cols = Math.max(1, Math.min(n, c.cols))
  const rows = Math.ceil(n / cols)
  const gap = (c.gap / 100) * W
  let rg = (c.rg / 100) * W
  const cw = (W - gap * (cols + 1)) / cols
  const pad = W * 0.035
  let d = cw * c.size
  let lab = c.labels ? d * 0.4 : 0
  const tot = rows * (d + lab) + (rows - 1) * rg
  const maxH = H - 2 * pad

  if (tot > maxH && tot > 0) {
    const k = maxH / tot
    d *= k
    lab *= k
    rg *= k
  }

  const t = rows * (d + lab) + (rows - 1) * rg
  const y0 = c.top ? pad : (H - t) / 2

  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols)
    const k = i % cols
    const inRow = Math.min(cols, n - r * cols)
    const x0 = c.center && inRow < cols ? (W - (inRow * cw + (inRow - 1) * gap)) / 2 : gap
    return {
      x: x0 + k * (cw + gap) + cw / 2,
      y: y0 + r * (d + lab + rg) + d / 2,
      d,
      lab,
      cw: cw + gap * 0.6,
    }
  })
}

function isDarkHex(hex: string): boolean {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return true
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  return (r * 299 + g * 587 + b * 114) / 1000 < 128
}

export async function draw(cv: HTMLCanvasElement, W: number, H: number, c: Cfg, L: Highlight[]) {
  const token = (drawTokens.get(cv) ?? 0) + 1
  drawTokens.set(cv, token)

  const imgs = await Promise.all(L.map(load))
  if (drawTokens.get(cv) !== token) return

  cv.width = W
  cv.height = H
  const x = cv.getContext('2d')!
  x.fillStyle = c.bg
  x.fillRect(0, 0, W, H)

  const P = layout(c, W, H, L.length)
  const dark = isDarkHex(c.bg)

  L.forEach((h, i) => {
    const p = P[i]
    const R = p.d / 2
    const im = imgs[i]
    const rw = R * RING[c.border]
    const ir = rw ? R - rw - R * 0.05 : R

    x.save()
    x.beginPath()
    x.arc(p.x, p.y, ir, 0, Math.PI * 2)
    x.clip()

    if (im && im.width > 0 && im.height > 0) {
      const s = Math.min(im.width, im.height)
      x.drawImage(im, (im.width - s) / 2, (im.height - s) / 2, s, s, p.x - ir, p.y - ir, ir * 2, ir * 2)
    } else {
      x.fillStyle = dark ? '#1c212b' : '#e5e7eb'
      x.fillRect(p.x - ir, p.y - ir, ir * 2, ir * 2)
      x.fillStyle = dark ? '#9ca3af' : '#4b5563'
      x.textAlign = 'center'
      x.textBaseline = 'middle'
      x.font = `700 ${Math.max(12, ir * 0.7)}px Inter,system-ui,sans-serif`
      x.fillText((h.title || '?').slice(0, 1).toUpperCase(), p.x, p.y)
    }
    x.restore()

    if (rw) {
      x.beginPath()
      x.arc(p.x, p.y, R - rw / 2, 0, Math.PI * 2)
      x.lineWidth = rw
      x.strokeStyle = c.bc
      x.stroke()
    }

    if (c.labels) {
      x.fillStyle = dark ? '#f3f4f6' : '#18181b'
      x.textAlign = 'center'
      x.textBaseline = 'middle'
      x.font = `700 ${Math.max(8, p.d * 0.145)}px Inter,system-ui,sans-serif`
      let t = h.title
      if (x.measureText(t).width > p.cw) {
        while (x.measureText(t + '…').width > p.cw && t.length > 1) {
          t = t.slice(0, -1)
        }
        t += '…'
      }
      x.fillText(t, p.x, p.y + R + p.lab * 0.58)
    }
  })
}

export async function exportBlob(c: Cfg, L: Highlight[]) {
  const cv = document.createElement('canvas')
  await draw(cv, c.w, c.h, c, L)
  return new Promise<Blob | null>((r) => cv.toBlob(r, c.fmt, c.q / 100))
}
