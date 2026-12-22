import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLanguage } from '../contexts/LanguageContext'
import { useTheme } from '../contexts/ThemeContext'
import './WinterScene.css'

// ── Tuning (distances in px, speeds in px per 60 Hz frame) ──
const COL        = 6      // width of one snow-ground column
const GRAVITY    = 0.45
const START_R    = 7
const BREAK_V    = 14     // impacts faster than this shatter the ball
const MAX_THROW  = 30
const MAX_BALLS  = 6
const REST_LIFE  = 1500   // frames a resting ball waits before it melts (~25 s)
const DRAG_START = 6      // pointer travel before a press becomes a snowball

const COLORS = {
  dark: {
    flake: '226,238,255', debris: '238,246,255',
    ground: ['rgba(238,246,255,0.95)', 'rgba(168,202,242,0.55)', 'rgba(90,140,205,0.12)'],
    crest: 'rgba(255,255,255,0.9)',
    ball: '#eaf3ff', dent: 'rgba(120,162,214,0.12)', bump: 'rgba(255,255,255,0.75)',
    shade: 'rgba(34,82,150,0.55)', outline: 'rgba(120,165,220,0.35)', shadow: 'rgba(0,20,60,0.28)',
  },
  light: {
    flake: '255,255,255', debris: '255,255,255',
    ground: ['rgba(255,255,255,0.98)', 'rgba(218,234,252,0.9)', 'rgba(190,216,246,0.35)'],
    crest: 'rgba(120,165,215,0.7)',
    ball: '#ffffff', dent: 'rgba(140,178,222,0.13)', bump: 'rgba(255,255,255,0.9)',
    shade: 'rgba(70,120,185,0.5)', outline: 'rgba(110,155,210,0.7)', shadow: 'rgba(40,80,140,0.18)',
  },
}

const rand  = (a, b) => a + Math.random() * (b - a)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

// Resting shape of the snow on the ground: a few soft mounds
const moundAt = x => 17 + Math.sin(x * 0.0061 + 1) * 6 + Math.sin(x * 0.0173) * 3.5 + Math.sin(x * 0.041 + 2) * 1.2

// Each ball gets its own lumpy outline and dents, drawn on a unit circle
const makeBall = (x, y) => ({
  x, y, vx: 0, vy: 0, r: START_R, rot: Math.random() * 6, rest: 0, held: true,
  rim: Array.from({ length: 16 }, () => rand(0.94, 1.04)),
  marks: Array.from({ length: 13 }, (_, i) => {
    const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * 0.74
    return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: rand(0.07, 0.2), dent: i % 2 === 0 }
  }),
})

function startWinter({ hero, back, front, colorsRef, onFirstBall }) {
  const bg = back.getContext('2d')
  const fg = front.getContext('2d')
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const mobile  = window.innerWidth < 768
  const MAX_R   = mobile ? 46 : 72
  const COUNT   = reduced ? 40 : mobile ? 80 : 170
  const FALL    = reduced ? 0.35 : 1

  let W = 0, H = 0
  let ground = []
  const flakes = []
  const debris = []
  const balls  = []
  let held  = null
  let press = null                      // pointer is down but hasn't travelled far enough yet
  const ptr = { x: -9999, y: -9999, vx: 0, vy: 0, t: 0 }

  // ── Snow on the ground ─────────────────────────────────────
  const heightAt = x => ground[clamp(Math.round(x / COL), 0, ground.length - 1)] ?? 0
  const heap = (x, width, amount) => {
    const from = Math.max(0, Math.floor((x - width * 2) / COL))
    const to   = Math.min(ground.length - 1, Math.ceil((x + width * 2) / COL))
    for (let i = from; i <= to; i++) {
      const d = (i * COL - x) / width
      ground[i] = clamp(ground[i] + amount * Math.exp(-d * d), 2, 90)
    }
  }

  // ── Flakes ─────────────────────────────────────────────────
  const resetFlake = (f, anywhere) => {
    f.z  = Math.random()                // depth: near flakes are bigger, faster, brighter
    f.r  = 0.8 + f.z * f.z * 2.6
    f.x  = Math.random() * (W + 80) - 40
    f.y  = anywhere ? Math.random() * H : -8
    f.vx = 0
    f.vy = 0
    f.fall  = (0.45 + f.z * 1.15) * FALL
    f.a     = 0.35 + f.z * 0.55
    f.phase = Math.random() * Math.PI * 2
    return f
  }

  const resize = () => {
    const w = hero.clientWidth, h = hero.clientHeight
    if (!w || !h || (w === W && h === H)) return
    const oldH = H
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    W = w; H = h
    for (const [c, ctx] of [[back, bg], [front, fg]]) {
      c.width = Math.round(W * dpr)
      c.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    ground = Array.from({ length: Math.ceil(W / COL) + 2 }, (_, i) => ground[i] ?? moundAt(i * COL))
    balls.forEach(b => { b.x = clamp(b.x, b.r, W - b.r); if (oldH) b.y += H - oldH })
    if (!flakes.length) for (let i = 0; i < COUNT; i++) flakes.push(resetFlake({}, true))
  }

  const spray = (x, y, n, speed, vx = 0, vy = 0) => {
    for (let i = 0; i < n && debris.length < 260; i++) {
      const a = Math.random() * Math.PI * 2, s = Math.random() * speed
      debris.push({
        x, y, vx: Math.cos(a) * s + vx, vy: Math.sin(a) * s + vy - speed * 0.25,
        r: rand(0.8, 3.4), life: 1,
      })
    }
  }

  const shatter = (b) => {
    spray(b.x, b.y, Math.round(16 + b.r * 1.1), 3 + b.r * 0.07, b.vx * 0.22, -Math.abs(b.vy) * 0.15)
    heap(b.x, b.r * 1.3 + 8, H - b.y < b.r * 2.5 ? b.r * 0.28 : 0)
    balls.splice(balls.indexOf(b), 1)
  }

  const grow = (b, amount) => { b.r += amount * Math.max(0, 1 - b.r / MAX_R) }

  // ── Pointer ────────────────────────────────────────────────
  const isControl = el => el instanceof Element && el.closest('a, button, input, textarea, select')
  const toLocal = (e) => {
    const r = hero.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const grab = (b) => {
    held = b
    b.held = true
    b.rest = 0
    hero.classList.add('rolling')
  }

  const onDown = (e) => {
    if (e.button !== 0 || !e.isPrimary || isControl(e.target)) return
    const p = toLocal(e)
    Object.assign(ptr, p, { vx: 0, vy: 0, t: e.timeStamp })
    press = { ...p, id: e.pointerId }
    const hit = balls.find(b => Math.hypot(b.x - p.x, b.y - p.y) < b.r + 10)
    if (hit) grab(hit)
  }

  const onMove = (e) => {
    if (press && e.pointerId !== press.id) return
    const p  = toLocal(e)
    const dt = Math.max(1, e.timeStamp - ptr.t) / 16.67
    if (press) {
      ptr.vx = ptr.vx * 0.6 + ((p.x - ptr.x) / dt) * 0.4
      ptr.vy = ptr.vy * 0.6 + ((p.y - ptr.y) / dt) * 0.4
    }
    ptr.x = p.x; ptr.y = p.y; ptr.t = e.timeStamp
    if (press && !held && Math.hypot(p.x - press.x, p.y - press.y) > DRAG_START) {
      if (balls.length >= MAX_BALLS) shatter(balls[0])
      const b = makeBall(p.x, p.y)
      balls.push(b)
      grab(b)
      onFirstBall()
    }
  }

  const release = (e) => {
    if (!press || (e.pointerId !== undefined && e.pointerId !== press.id)) return
    if (held) {
      // A pointer that stopped before letting go drops the ball instead of throwing it
      const moving = e.type === 'pointerup' && e.timeStamp - ptr.t < 90
      const speed  = Math.hypot(ptr.vx, ptr.vy)
      const k      = moving && speed > 0 ? Math.min(1, MAX_THROW / speed) : 0
      held.vx = ptr.vx * k
      held.vy = ptr.vy * k
      held.held = false
      held = null
      hero.classList.remove('rolling')
    } else if (e.type === 'pointerup') {
      spray(press.x, press.y, 12, 2.6)  // a plain click puffs a little snow
    }
    press = null
  }

  const onLeave = () => { if (!press) { ptr.x = -9999; ptr.y = -9999 } }
  // Keep the drag from selecting text
  const onMouseDown = (e) => { if (e.button === 0 && !isControl(e.target)) e.preventDefault() }

  // ── Simulation ─────────────────────────────────────────────
  const stepBalls = (dt) => {
    for (const b of [...balls]) {
      const px = b.x, py = b.y
      const floor = () => H - heightAt(b.x) * 0.7 - b.r * 0.92

      if (b.held) {
        const k = 1 - Math.pow(0.62, dt)
        b.x = clamp(b.x + (ptr.x - b.x) * k, b.r * 0.5, W - b.r * 0.5)
        b.y = Math.min(b.y + (ptr.y - b.y) * k, floor())
      } else {
        b.vy += GRAVITY * dt
        b.x += b.vx * dt
        b.y += b.vy * dt
        if (b.x < b.r || b.x > W - b.r) {
          if (Math.abs(b.vx) > BREAK_V) { b.x = clamp(b.x, b.r, W - b.r); shatter(b); continue }
          b.x = clamp(b.x, b.r, W - b.r)
          b.vx *= -0.4
        }
      }

      const fy = floor()
      const grounded = b.y >= fy - 1.5
      const moved = Math.hypot(b.x - px, b.y - py)

      if (!b.held && grounded) {
        if (b.vy > BREAK_V) { b.y = fy; shatter(b); continue }
        if (b.vy > 3) spray(b.x, b.y + b.r, 6, 1.8)
        b.y = fy
        b.vy = b.vy > 3 ? -b.vy * 0.22 : 0
        b.vx *= Math.pow(0.965, dt)
        if (Math.abs(b.vx) < 0.08) b.vx = 0
      }

      // Rolling picks up snow; through the ground snow it grows faster and leaves a groove
      if (moved > 0.3) {
        grow(b, moved * (grounded ? 0.045 : 0.018))
        if (grounded) heap(b.x, b.r * 0.6 + 4, -moved * 0.03)
        if (b.held && Math.random() < moved * 0.012) spray(b.x, b.y + b.r * 0.6, 1, 0.8)
      }
      b.rot += ((b.x - px) + (b.held ? (b.y - py) * 0.4 : 0)) / Math.max(b.r, 10)

      if (!b.held && moved < 0.3 && grounded) {
        b.rest += dt
        if (b.rest > REST_LIFE) {
          b.r -= 0.06 * dt
          if (b.r < 4) { heap(b.x, 22, 5); balls.splice(balls.indexOf(b), 1) }
        }
      }
    }
  }

  const stepFlakes = (dt, time) => {
    const wind = Math.sin(time * 0.00023) * 0.35 + 0.12
    for (const f of flakes) {
      // Loose snow is drawn to the ball in your hand and sticks to it
      if (held) {
        const dx = held.x - f.x, dy = held.y - f.y
        const d = Math.hypot(dx, dy) || 1
        const reach = held.r + 95
        if (d < held.r + 3) { grow(held, f.r * 0.22); resetFlake(f, false); continue }
        if (d < reach) {
          const pull = (1 - d / reach) * 0.9 * dt
          f.vx += (dx / d) * pull
          f.vy += (dy / d) * pull
        }
      } else {
        const dx = f.x - ptr.x, dy = f.y - ptr.y
        const d = Math.hypot(dx, dy)
        if (d < 90 && d > 0) {
          const push = (1 - d / 90) * 0.35 * dt
          f.vx += (dx / d) * push
          f.vy += (dy / d) * push
        }
      }
      const drag = Math.pow(0.93, dt)
      f.vx *= drag
      f.vy *= drag
      f.x += (f.vx + (wind + Math.sin(time * 0.0011 + f.phase) * 0.4) * (0.4 + f.z) * FALL) * dt
      f.y += (f.vy + f.fall) * dt
      if (f.x < -45) f.x = W + 40
      else if (f.x > W + 45) f.x = -40
      if (f.y > H - heightAt(f.x)) {
        heap(f.x, 9, f.r * 0.22)
        resetFlake(f, false)
      }
    }
  }

  const stepDebris = (dt) => {
    for (let i = debris.length - 1; i >= 0; i--) {
      const d = debris[i]
      d.vy += GRAVITY * 0.6 * dt
      d.vx *= Math.pow(0.985, dt)
      d.x += d.vx * dt
      d.y += d.vy * dt
      d.life -= 0.009 * dt
      const landed = d.y > H - heightAt(d.x)
      if (landed) heap(d.x, 8, d.r * 0.3)
      if (landed || d.life <= 0) debris.splice(i, 1)
    }
  }

  // Bumps and grooves soften, and the ground slowly returns to its resting depth
  const stepGround = (dt) => {
    for (let i = 0; i < ground.length; i++) {
      const l = ground[i - 1] ?? ground[i], r = ground[i + 1] ?? ground[i]
      ground[i] += ((l + r) / 2 - ground[i]) * 0.04 * dt + (moundAt(i * COL) - ground[i]) * 0.0022 * dt
    }
  }

  // ── Drawing ────────────────────────────────────────────────
  const drawGround = (c) => {
    const trace = () => ground.forEach((h, i) => bg.lineTo(i * COL, H - h))
    bg.beginPath()
    bg.moveTo(0, H)
    trace()
    bg.lineTo(W, H)
    bg.closePath()
    const g = bg.createLinearGradient(0, H - 34, 0, H)
    c.ground.forEach((stop, i) => g.addColorStop(i / 2, stop))
    bg.fillStyle = g
    bg.fill()
    bg.beginPath()
    trace()
    bg.strokeStyle = c.crest
    bg.lineWidth = 1.2
    bg.stroke()
  }

  const drawDots = (ctx, list, rgb, alphaOf) => {
    for (const p of list) {
      ctx.fillStyle = `rgba(${rgb},${alphaOf(p).toFixed(2)})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const drawBall = (b, c) => {
    // Contact shadow, stronger as the ball nears the ground
    const gy = H - heightAt(b.x) * 0.7
    const near = clamp(1 - (gy - b.y - b.r) / 160, 0, 1)
    if (near > 0) {
      fg.globalAlpha = near
      fg.fillStyle = c.shadow
      fg.beginPath()
      fg.ellipse(b.x, gy, b.r * (1.25 - near * 0.3), b.r * 0.16, 0, 0, Math.PI * 2)
      fg.fill()
      fg.globalAlpha = 1
    }

    fg.save()
    fg.translate(b.x, b.y)
    fg.rotate(b.rot)
    fg.beginPath()
    const n = b.rim.length
    const pt = (i) => {
      const a = (i / n) * Math.PI * 2, r = b.r * b.rim[i % n]
      return [Math.cos(a) * r, Math.sin(a) * r]
    }
    const mid = (i) => { const p = pt(i), q = pt(i + 1); return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] }
    fg.moveTo(...mid(0))
    for (let i = 1; i <= n; i++) fg.quadraticCurveTo(...pt(i), ...mid(i))
    fg.closePath()
    fg.fillStyle = c.ball
    fg.fill()
    fg.clip()
    for (const m of b.marks) {
      fg.fillStyle = m.dent ? c.dent : c.bump
      fg.beginPath()
      fg.ellipse(m.x * b.r, m.y * b.r, m.r * b.r, m.r * b.r * 0.7, m.x * 3, 0, Math.PI * 2)
      fg.fill()
    }
    // Light stays top-left while the surface turns underneath it
    fg.rotate(-b.rot)
    const g = fg.createRadialGradient(-b.r * 0.35, -b.r * 0.4, b.r * 0.15, 0, 0, b.r * 1.08)
    g.addColorStop(0, 'rgba(255,255,255,0.55)')
    g.addColorStop(0.45, 'rgba(255,255,255,0)')
    g.addColorStop(1, c.shade)
    fg.fillStyle = g
    fg.fillRect(-b.r * 1.1, -b.r * 1.1, b.r * 2.2, b.r * 2.2)
    fg.restore()

    fg.strokeStyle = c.outline
    fg.lineWidth = 1
    fg.beginPath()
    fg.arc(b.x, b.y, b.r * 0.98, 0, Math.PI * 2)
    fg.stroke()
  }

  // ── Loop: runs only while the hero is on screen ────────────
  let raf = 0, last = 0
  const frame = (now) => {
    const dt = clamp((now - last) / 16.67, 0.1, 3)
    last = now
    stepBalls(dt)
    stepFlakes(dt, now)
    stepDebris(dt)
    stepGround(dt)

    const c = colorsRef.current
    bg.clearRect(0, 0, W, H)
    fg.clearRect(0, 0, W, H)
    drawDots(bg, flakes, c.flake, f => f.a)
    drawGround(c)
    balls.forEach(b => drawBall(b, c))
    drawDots(fg, debris, c.debris, d => Math.min(1, d.life * 1.6))
    raf = requestAnimationFrame(frame)
  }

  resize()
  const ro = new ResizeObserver(resize)
  ro.observe(hero)
  const io = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(raf)
    if (entry.isIntersecting) {
      last = performance.now()
      raf = requestAnimationFrame(frame)
    }
  })
  io.observe(hero)

  hero.addEventListener('pointerdown', onDown)
  hero.addEventListener('mousedown', onMouseDown)
  hero.addEventListener('pointerleave', onLeave)
  window.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('pointerup', release)
  window.addEventListener('pointercancel', release)
  window.addEventListener('blur', release)

  return () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    io.disconnect()
    hero.classList.remove('rolling')
    hero.removeEventListener('pointerdown', onDown)
    hero.removeEventListener('mousedown', onMouseDown)
    hero.removeEventListener('pointerleave', onLeave)
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', release)
    window.removeEventListener('pointercancel', release)
    window.removeEventListener('blur', release)
  }
}

// ── New Year string lights along the top of the hero ─────────
const BULBS = ['#ffcf5c', '#ff5d5d', '#4fd08a', '#5aa9ff']

function StringLights() {
  const [width, setWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const { wire, bulbs } = useMemo(() => {
    const n = Math.max(2, Math.round(width / 210))
    const w = width / n
    let wire = 'M 0 4'
    const bulbs = []
    for (let i = 0; i < n; i++) {
      const sag = 30 + (i % 2) * 10
      wire += ` Q ${(i + 0.5) * w} ${4 + sag * 2} ${(i + 1) * w} 4`
      for (let k = 1; k <= 5; k++) {
        const u = k / 6
        bulbs.push({ x: (i + u) * w, y: 4 + 4 * u * (1 - u) * sag })
      }
    }
    return { wire, bulbs }
  }, [width])

  return (
    <svg className="winter-lights" width={width} height="64" aria-hidden="true">
      <path d={wire} />
      {bulbs.map((b, i) => (
        <g key={i} style={{ color: BULBS[i % BULBS.length], animationDelay: `${-(i * 0.73) % 3.2}s` }}>
          <circle cx={b.x} cy={b.y + 6} r="11" opacity="0.2" />
          <rect x={b.x - 2} y={b.y - 1} width="4" height="4" rx="1" className="winter-cap" />
          <ellipse cx={b.x} cy={b.y + 7} rx="3.6" ry="4.8" />
        </g>
      ))}
    </svg>
  )
}

function WinterScene() {
  const { t } = useLanguage()
  const { theme } = useTheme()
  const backRef  = useRef(null)
  const frontRef = useRef(null)
  const colorsRef = useRef(COLORS.dark)
  colorsRef.current = COLORS[theme === 'light' ? 'light' : 'dark']
  const [played, setPlayed] = useState(false)

  useEffect(() => startWinter({
    hero: backRef.current.closest('.hero'),
    back: backRef.current,
    front: frontRef.current,
    colorsRef,
    onFirstBall: () => setPlayed(true),
  }), [])

  return (
    <>
      <canvas ref={backRef}  className="winter-canvas winter-back"  aria-hidden="true" />
      <canvas ref={frontRef} className="winter-canvas winter-front" aria-hidden="true" />
      <StringLights />
      <p className={`winter-hint${played ? ' done' : ''}`}>{t('snowHint')}</p>
    </>
  )
}

export default WinterScene
