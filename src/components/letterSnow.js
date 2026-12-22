// Snow that settles on a heading: on top of every letter, on inner ledges,
// and filling the closed holes of letters such as A, B, O and e.

const S = 2                 // raster samples per px
const MAX_SLOPE = 1.75      // steeper edges don't hold snow
const HOLE_FILL = 0.55      // how full a closed hole gets

const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

// Draw the heading exactly where the browser laid it out and return its opaque pixels
function rasterize(el) {
  const box = el.getBoundingClientRect()
  const pad = 4
  const w = Math.ceil((box.width + pad * 2) * S), h = Math.ceil((box.height + pad * 2) * S)
  if (!box.width || !box.height) return null
  const c = document.createElement('canvas')
  c.width = w; c.height = h
  const ctx = c.getContext('2d', { willReadFrequently: true })
  const cs = getComputedStyle(el)
  ctx.scale(S, S)
  ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
  const ascent = ctx.measureText('A').fontBoundingBoxAscent
  const range = document.createRange()
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    for (let i = 0; i < node.length; i++) {
      if (!node.data[i].trim()) continue
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      const r = range.getBoundingClientRect()
      ctx.fillText(node.data[i], r.left - box.left + pad, r.top - box.top + pad + ascent)
    }
  }
  const data = ctx.getImageData(0, 0, w, h).data
  const solid = new Uint8Array(w * h)
  for (let i = 0; i < solid.length; i++) solid[i] = data[i * 4 + 3] > 127 ? 1 : 0
  return { w, h, solid, pad, fontSize: parseFloat(cs.fontSize) }
}

// Label empty pixels: 1 = open air, 2+ = closed holes
function labelAir({ w, h, solid }) {
  const label = new Int32Array(w * h)
  const stack = []
  let next = 1
  for (let start = 0; start < label.length; start++) {
    if (solid[start] || label[start]) continue
    label[start] = next
    stack.push(start)
    while (stack.length) {
      const i = stack.pop(), x = i % w
      const visit = (j) => { if (!solid[j] && !label[j]) { label[j] = next; stack.push(j) } }
      if (x > 0) visit(i - 1)
      if (x < w - 1) visit(i + 1)
      if (i >= w) visit(i - w)
      if (i < w * (h - 1)) visit(i + w)
    }
    next++
  }
  return label
}

export function createLetterSnow(el, hero) {
  let ledges = []           // { x, y[], h[], target[] }  one entry per px column
  let holes  = []           // { x, floor[], ceil[], bottom, full, fill }
  let ox = 0, oy = 0        // heading position inside the hero
  let size = ''

  const build = () => {
    const ras = rasterize(el)
    if (!ras) return
    const { w, h, solid, pad, fontSize } = ras
    const label = labelAir(ras)
    const cap = clamp(fontSize * 0.13, 4.5, 9)
    ledges = []
    const open = []
    const holeMap = new Map()

    for (let x = 0; x < w; x += S) {
      let lastSolid = -1
      const found = []
      for (let y = 1; y < h; y++) {
        const i = y * w + x
        if (solid[i] && !solid[i - w]) {
          const id = label[i - w]
          const top = lastSolid < 0 ? -Infinity : lastSolid
          if (id > 1) {
            if (!holeMap.has(id)) holeMap.set(id, { x: x / S - pad, floor: [], ceil: [] })
            const hole = holeMap.get(id)
            hole.floor.push(y / S - pad)
            hole.ceil.push((top + 1) / S - pad)
          } else {
            found.push({ y: y / S - pad, gap: (y - top) / S })
          }
        }
        if (solid[i]) lastSolid = y
      }
      for (const f of found) {
        let run = open.find(r => r.end === x - S && Math.abs(r.y[r.y.length - 1] - f.y) <= MAX_SLOPE)
        if (!run) {
          run = { x: x / S - pad, y: [], gap: Infinity, end: x }
          open.push(run)
        }
        run.y.push(f.y)
        run.gap = Math.min(run.gap, f.gap)
        run.end = x
      }
    }

    for (const r of open) {
      const n = r.y.length
      if (n < 5) continue
      const depth = Math.min(cap, r.gap * 0.5, n * 0.45)
      const edge = Math.min(13, n / 2)
      const y = r.y.map((v, i) => ((r.y[i - 1] ?? v) + v * 2 + (r.y[i + 1] ?? v)) / 4)
      const target = y.map((_, i) => {
        const t = clamp((Math.min(i, n - 1 - i) + 0.5) / edge, 0, 1)
        const wave = 1 + Math.sin((r.x + i) * 0.19 + r.y[0]) * 0.13
        return depth * Math.sin(t * Math.PI / 2) ** 0.75 * wave   // rounded, pillow-like ends
      })
      ledges.push({ x: r.x, y, target, h: new Float32Array(n) })
    }
    holes = [...holeMap.values()].filter(o => o.floor.length > 3).map(o => {
      const bottom = Math.max(...o.floor)
      return { ...o, bottom, full: (bottom - Math.min(...o.ceil)) * HOLE_FILL, fill: 0 }
    })
  }

  return {
    // Cheap when only the position changed; rebuilds when the heading's size did
    measure() {
      const r = el.getBoundingClientRect(), hr = hero.getBoundingClientRect()
      ox = r.left - hr.left
      oy = r.top - hr.top
      const key = `${r.width.toFixed(1)}x${r.height.toFixed(1)}`
      if (key !== size) { size = key; build() }
    },
    rebuild() { size = ''; this.measure() },

    step(dt) {
      const k = 1 - Math.exp(-0.0013 * dt)      // mostly covered after ~25 s
      for (const l of ledges) {
        const { h, target } = l
        for (let i = 0; i < h.length; i++) {
          const avg = ((h[i - 1] ?? h[i]) + (h[i + 1] ?? h[i])) / 2
          h[i] += (target[i] - h[i]) * k + (avg - h[i]) * Math.min(0.5, 0.06 * dt) * (target[i] > 1 ? 1 : 0)
        }
      }
      for (const o of holes) o.fill += (o.full - o.fill) * k
    },

    // A flake falling from y0 to y1; true when it landed on a letter
    catchFlake(x, y0, y1, r) {
      const lx = x - ox, a = y0 - oy, b = y1 - oy
      for (const l of ledges) {
        const i = Math.round(lx - l.x)
        if (i < 0 || i >= l.h.length) continue
        const top = l.y[i] - l.h[i]
        if (a > top || b < top || Math.random() < 0.45) continue
        for (let j = Math.max(0, i - 8); j <= Math.min(l.h.length - 1, i + 8); j++) {
          l.h[j] = Math.min(l.target[j] * 1.3, l.h[j] + r * 0.55 * Math.exp(-(((j - i) / 4) ** 2)))
        }
        return true
      }
      return false
    },

    // A snowball passing over the letters wipes their snow off; returns true if any fell
    brush(x, y, r) {
      const lx = x - ox, ly = y - oy
      let fell = false
      for (const l of ledges) {
        const from = Math.max(0, Math.floor(lx - r - l.x)), to = Math.min(l.h.length - 1, Math.ceil(lx + r - l.x))
        for (let i = from; i <= to; i++) {
          if (Math.hypot(l.x + i - lx, l.y[i] - ly) > r) continue
          if (l.h[i] > 1.5) fell = true
          l.h[i] *= 0.6
        }
      }
      for (const o of holes) {
        if (Math.hypot(o.x + o.floor.length / 2 - lx, o.bottom - o.fill / 2 - ly) < r) o.fill *= 0.8
      }
      return fell
    },

    draw(ctx, c) {
      ctx.save()
      ctx.translate(ox, oy)
      const shape = (x, n, topAt, bottomAt) => {
        ctx.beginPath()
        for (let i = 0; i < n; i++) ctx.lineTo(x + i, topAt(i))
        for (let i = n - 1; i >= 0; i--) ctx.lineTo(x + i, bottomAt(i))
        ctx.closePath()
        ctx.fill()
      }
      // Pale blue underside first, white snow over it
      for (const [color, lift] of [[c.under, 0], [c.snow, 1]]) {
        ctx.fillStyle = color
        for (const o of holes) {
          if (o.fill < 0.6) continue
          const top = i => Math.max(o.ceil[i], o.bottom - o.fill + Math.sin((o.x + i) * 0.3) * 0.6)
          shape(o.x, o.floor.length,
            i => Math.min(top(i), o.floor[i] + 0.6),
            i => Math.max(Math.min(top(i), o.floor[i] + 0.6), o.floor[i] + 0.6 - lift * 2.2))
        }
        for (const l of ledges) {
          const drop = i => Math.min(1.8, l.h[i] * 0.45)
          shape(l.x, l.h.length, i => l.y[i] - l.h[i], i => l.y[i] + drop(i) * (lift ? -0.1 : 1))
        }
      }
      ctx.restore()
    },
  }
}
