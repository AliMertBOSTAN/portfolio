import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useLanguage } from '../contexts/LanguageContext'
import { useTheme } from '../contexts/ThemeContext'
import { createLetterSnow } from './letterSnow'
import './WinterScene.css'

// ── Tuning (distances in px, speeds in px per 60 Hz frame) ──
const COL        = 6      // width of one snow-ground column
const GRAVITY    = 0.45
const START_R    = 7
const BREAK_V    = 14     // impacts faster than this shatter the ball
const MAX_THROW  = 30
const MAX_BALLS  = 6
const REST_LIFE  = 3600   // frames a resting ball waits before it melts (~60 s)
const STACK_V    = 22     // a ball landing on another ball survives a harder hit
const MAX_SNOWMEN = 2
const BUILD_TIME = 48     // frames the three balls take to slide into place
const DRAG_START = 6      // pointer travel before a press becomes a snowball

const COLORS = {
  dark: {
    flake: '232,242,255', debris: '244,249,255',
    snow: '#ffffff', under: '#a4c6f4',
    ground: ['#ffffff', '#dfebfc', '#a9c6ee'],
    ball: ['#ffffff', '#f6faff', '#dbe8fb', '#b4cdf1'],
    glow: 'rgba(170,205,255,0.35)', shadow: 'rgba(60,100,170,0.3)',
  },
  light: {
    flake: '255,255,255', debris: '255,255,255',
    snow: '#ffffff', under: '#b3cff2',
    ground: ['#ffffff', '#f0f6ff', '#d3e4fa'],
    ball: ['#ffffff', '#fbfdff', '#e6effc', '#bdd4f3'],
    glow: 'rgba(90,140,205,0.35)', shadow: 'rgba(80,125,190,0.25)',
  },
}

const rand  = (a, b) => a + Math.random() * (b - a)
const clamp = (v, a, b) => Math.min(b, Math.max(a, v))

// Resting shape of the snow on the ground: a few soft mounds
const moundAt = x => 22 + Math.sin(x * 0.0061 + 1) * 6 + Math.sin(x * 0.0173) * 3.5

// Smooth ball with a few glints that travel over it as it rolls
const makeBall = (x, y) => ({
  x, y, vx: 0, vy: 0, r: START_R, rot: Math.random() * 6, rest: 0, held: true,
  glints: Array.from({ length: 6 }, (_, i) => ({ a: i * 1.05 + rand(-0.3, 0.3), d: rand(0.3, 0.8), r: rand(0.022, 0.042) })),
})

function startWinter({ hero, back, front, colorsRef, onFirstBall, onSnowman }) {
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
  const letters = createLetterSnow(hero.querySelector('.hero-name'), hero)
  const debris = []
  const balls  = []
  const snowmen = []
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
    snowmen.forEach(s => { s.x = clamp(s.x, s.R, W - s.R) })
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

  // ── Snowmen: three balls that end up touching become one ───
  const isSettled = b => !b.held && b.grounded && Math.hypot(b.vx, b.vy) < 1.5

  const findTrio = () => {
    const idle = balls.filter(isSettled)
    for (const start of idle) {
      const group = [start]
      for (const a of group) {
        for (const b of idle) {
          if (!group.includes(b) && Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 1.02) group.push(b)
        }
      }
      if (group.length >= 3) return group.slice(0, 3)
    }
    return null
  }

  const buildSnowman = (trio) => {
    trio.forEach(b => balls.splice(balls.indexOf(b), 1))
    trio.sort((a, b) => b.r - a.r)
    // Same amount of snow, redistributed into body, chest and head
    const volume = trio.reduce((sum, b) => sum + b.r ** 3, 0)
    const R = clamp(Math.cbrt(volume / 1.78), mobile ? 22 : 28, mobile ? 40 : 60)
    const x = clamp(trio.reduce((sum, b) => sum + b.x, 0) / 3, R * 1.9, W - R * 1.9)
    const sizes = [R, R * 0.79, R * 0.66]
    const ys    = [-R * 0.93, -R * 2.22, -R * 3.3]   // centers above the base
    snowmen.push({
      x, R, age: 0, tilt: 0, spin: 0, done: false,
      parts: trio.map((b, i) => ({ ...b, from: { x: b.x, y: b.y, r: b.r }, size: sizes[i], up: ys[i] })),
    })
    if (snowmen.length > MAX_SNOWMEN) {
      snowmen.shift().parts.forEach(p => spray(p.x, p.y, 28, 4))
    }
    onSnowman()
  }

  const baseOf = s => H - moundAt(s.x) * 0.7

  const stepSnowmen = (dt) => {
    const trio = findTrio()
    if (trio) buildSnowman(trio)
    for (const s of snowmen) {
      s.age += dt
      const k = clamp(s.age / BUILD_TIME, 0, 1)
      const e = k * k * (3 - 2 * k)
      s.parts.forEach((p, i) => {
        p.x = p.from.x + (s.x - p.from.x) * e
        p.y = p.from.y + (baseOf(s) + p.up - p.from.y) * e - Math.sin(k * Math.PI) * i * s.R * 0.5
        p.r = p.from.r + (p.size - p.from.r) * e
      })
      if (k === 1 && !s.done) {
        s.done = true
        spray(s.x, baseOf(s) - s.R * 1.7, 34, 4)
        s.spin = 0.012
      }
      // Springy wobble after being hit
      s.spin += -s.tilt * 0.035 * dt
      s.spin *= Math.pow(0.94, dt)
      s.tilt = clamp(s.tilt + s.spin * dt, -0.3, 0.3)
    }
  }

  // Returns true when the ball broke on a snowman
  const hitSnowman = (b) => {
    for (const s of snowmen) {
      if (!s.parts.some(p => Math.hypot(p.x - b.x, p.y - b.y) < (p.r + b.r) * 0.92)) continue
      const side = Math.sign(b.x - s.x) || 1
      if (Math.hypot(b.vx, b.vy) > 6) {
        s.spin += clamp(b.vx * b.r * 0.00012, -0.05, 0.05)
        shatter(b)
        return true
      }
      b.x += side * 2
      b.vx = side * Math.max(1.2, Math.abs(b.vx) * 0.4)
    }
    return false
  }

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
      // Another ball right underneath holds this one up
      const under = b.held ? null : balls.find(o =>
        o !== b && !o.held && o.grounded && py < o.y - o.r * 0.35 && Math.abs(o.x - b.x) < o.r * 0.8)
      const floor = () => {
        const g = H - heightAt(b.x) * 0.7 - b.r * 0.92
        return under ? Math.min(g, under.y - (under.r + b.r) * 0.88) : g
      }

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
        if (hitSnowman(b)) continue
      }

      const fy = floor()
      const grounded = b.y >= fy - 1.5
      b.grounded = grounded && !b.held
      const moved = Math.hypot(b.x - px, b.y - py)

      if (!b.held && grounded) {
        if (b.vy > (under ? STACK_V : BREAK_V)) { b.y = fy; shatter(b); continue }
        if (b.vy > 3) spray(b.x, b.y + b.r, 6, 1.8)
        b.y = fy
        b.vy = b.vy > 3 ? -b.vy * 0.22 : 0
        b.vx *= Math.pow(under ? 0.8 : 0.965, dt)
        if (under) b.x += (under.x - b.x) * 0.12 * dt   // settle on top
        if (Math.abs(b.vx) < 0.08) b.vx = 0
      }

      // Rolling picks up snow; through the ground snow it grows faster and leaves a groove
      if (moved > 0.3) {
        if (letters.brush(b.x, b.y, b.r + 2)) spray(b.x, b.y, 2, 1.6)
        grow(b, moved * (grounded && !under ? 0.045 : 0.018))
        if (grounded && !under) heap(b.x, b.r * 0.6 + 4, -moved * 0.03)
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
      const y0 = f.y
      f.y += (f.vy + f.fall) * dt
      if (letters.catchFlake(f.x, y0, f.y, f.r)) { resetFlake(f, false); continue }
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
      ground[i] += ((l + r) / 2 - ground[i]) * Math.min(0.5, 0.14 * dt) + (moundAt(i * COL) - ground[i]) * 0.0022 * dt
    }
  }

  // ── Drawing ────────────────────────────────────────────────
  const drawGround = (c) => {
    bg.beginPath()
    bg.moveTo(-COL, H)
    bg.lineTo(-COL, H - ground[0])
    for (let i = 0; i < ground.length - 1; i++) {
      bg.quadraticCurveTo(i * COL, H - ground[i], (i + 0.5) * COL, H - (ground[i] + ground[i + 1]) / 2)
    }
    bg.lineTo(W + COL, H)
    bg.closePath()
    const g = bg.createLinearGradient(0, H - 30, 0, H)
    c.ground.forEach((stop, i) => g.addColorStop(i / 2, stop))
    bg.fillStyle = g
    bg.shadowColor = c.glow
    bg.shadowBlur = 14
    bg.fill()
    bg.shadowBlur = 0
  }

  const drawDots = (ctx, list, rgb, alphaOf) => {
    for (const p of list) {
      ctx.fillStyle = `rgba(${rgb},${alphaOf(p).toFixed(2)})`
      ctx.beginPath()
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
      ctx.fill()
    }
  }

  const drawBall = (b, c, shadow = true) => {
    // Contact shadow, stronger as the ball nears the ground
    const gy = H - heightAt(b.x) * 0.7
    const near = clamp(1 - (gy - b.y - b.r) / 160, 0, 1)
    if (shadow && near > 0) {
      fg.globalAlpha = near
      fg.fillStyle = c.shadow
      fg.beginPath()
      fg.ellipse(b.x, gy, b.r * (1.25 - near * 0.3), b.r * 0.16, 0, 0, Math.PI * 2)
      fg.fill()
      fg.globalAlpha = 1
    }

    const g = fg.createRadialGradient(b.x - b.r * 0.34, b.y - b.r * 0.4, b.r * 0.1, b.x, b.y, b.r)
    ;[0, 0.45, 0.8, 1].forEach((stop, i) => g.addColorStop(stop, c.ball[i]))
    fg.fillStyle = g
    fg.shadowColor = c.glow
    fg.shadowBlur = b.r * 0.35
    fg.beginPath()
    fg.arc(b.x, b.y, b.r, 0, Math.PI * 2)
    fg.fill()
    fg.shadowBlur = 0

    fg.fillStyle = 'rgba(255,255,255,0.95)'
    for (const p of b.glints) {
      fg.beginPath()
      fg.arc(b.x + Math.cos(p.a + b.rot) * p.d * b.r, b.y + Math.sin(p.a + b.rot) * p.d * b.r, p.r * b.r, 0, Math.PI * 2)
      fg.fill()
    }
  }

  const dot = (x, y, r, fill) => {
    fg.fillStyle = fill
    fg.beginPath()
    fg.arc(x, y, r, 0, Math.PI * 2)
    fg.fill()
  }

  const drawSnowman = (s, c) => {
    const { R } = s
    const [body, chest, head] = s.parts
    const by = baseOf(s)
    // Accessories pop in one after another once the balls are stacked
    const pop = (delay) => {
      const k = clamp((s.age - BUILD_TIME - delay) / 14, 0, 1)
      return k === 0 ? 0 : 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2
    }
    const at = (x, y, scale, draw) => {
      if (scale <= 0) return
      fg.save()
      fg.translate(x, y)
      fg.scale(scale, scale)
      draw()
      fg.restore()
    }

    fg.save()
    fg.translate(s.x, by)
    fg.rotate(s.tilt)
    fg.translate(-s.x, -by)
    fg.lineCap = fg.lineJoin = 'round'

    drawBall(body, c)

    // Stick arms, behind the chest
    for (const side of [-1, 1]) {
      at(chest.x + side * chest.r * 0.86, chest.y - chest.r * 0.1, pop(4), () => {
        fg.strokeStyle = '#8a6246'
        fg.lineWidth = Math.max(2, R * 0.075)
        fg.beginPath()
        fg.moveTo(0, 0)
        fg.quadraticCurveTo(side * R * 0.3, -R * 0.02, side * R * 0.5, -R * 0.3)
        fg.stroke()
        // Mitten
        dot(side * R * 0.55, -R * 0.42, R * 0.17, '#e4525f')
        dot(side * R * 0.4, -R * 0.46, R * 0.075, '#e4525f')
      })
    }

    drawBall(chest, c, false)
    ;[0.05, 0.42].forEach((k, i) =>
      at(chest.x, chest.y + chest.r * k, pop(8 + i * 4), () => dot(0, 0, R * 0.065, '#33415c')))
    drawBall(head, c, false)

    // Scarf
    at(head.x, head.y + head.r * 0.86, pop(12), () => {
      fg.strokeStyle = '#e4525f'
      fg.lineWidth = R * 0.2
      fg.beginPath()
      fg.moveTo(-head.r * 0.74, -R * 0.05)
      fg.quadraticCurveTo(0, R * 0.2, head.r * 0.74, -R * 0.05)
      fg.moveTo(head.r * 0.4, R * 0.08)
      fg.lineTo(head.r * 0.58, R * 0.6)
      fg.stroke()
    })

    // Face
    const f = head.r
    at(head.x, head.y, pop(18), () => {
      for (const side of [-1, 1]) {
        dot(side * f * 0.36, -f * 0.04, f * 0.115, '#33415c')
        dot(side * f * 0.36 - f * 0.035, -f * 0.085, f * 0.04, '#ffffff')
        dot(side * f * 0.58, f * 0.26, f * 0.14, 'rgba(255,140,160,0.4)')
      }
      fg.strokeStyle = '#33415c'
      fg.lineWidth = f * 0.065
      fg.beginPath()
      fg.arc(0, f * 0.26, f * 0.24, Math.PI * 0.2, Math.PI * 0.8)
      fg.stroke()
      // Stubby carrot with a rounded tip
      fg.fillStyle = fg.strokeStyle = '#ff9a4d'
      fg.lineWidth = f * 0.08
      fg.beginPath()
      fg.moveTo(-f * 0.04, f * 0.06)
      fg.lineTo(f * 0.3, f * 0.18)
      fg.lineTo(-f * 0.04, f * 0.22)
      fg.closePath()
      fg.fill()
      fg.stroke()
    })

    // New Year hat
    at(head.x, head.y - f * 0.62, pop(26), () => {
      fg.fillStyle = '#e4525f'
      fg.beginPath()
      fg.moveTo(-f * 0.76, 0)
      fg.quadraticCurveTo(-f * 0.5, -f * 1.15, f * 0.2, -f * 1.2)
      fg.quadraticCurveTo(f * 0.85, -f * 1.15, f * 1.08, -f * 0.5)
      fg.quadraticCurveTo(f * 0.72, -f * 0.75, f * 0.52, -f * 0.62)
      fg.quadraticCurveTo(f * 0.76, -f * 0.3, f * 0.76, 0)
      fg.closePath()
      fg.fill()
      fg.strokeStyle = '#f7fbff'
      fg.lineWidth = f * 0.3
      fg.beginPath()
      fg.moveTo(-f * 0.74, 0)
      fg.quadraticCurveTo(0, -f * 0.16, f * 0.74, 0)
      fg.stroke()
      dot(f * 1.08, -f * 0.42, f * 0.2, '#f7fbff')
    })
    fg.restore()
  }

  // ── Loop: runs only while the hero is on screen ────────────
  let raf = 0, last = 0
  const frame = (now) => {
    const dt = clamp((now - last) / 16.67, 0.1, 3)
    last = now
    stepBalls(dt)
    stepSnowmen(dt)
    stepFlakes(dt, now)
    stepDebris(dt)
    stepGround(dt)
    letters.step(dt)

    const c = colorsRef.current
    bg.clearRect(0, 0, W, H)
    fg.clearRect(0, 0, W, H)
    drawDots(bg, flakes, c.flake, f => f.a)
    drawGround(c)
    letters.draw(fg, c)
    snowmen.forEach(s => drawSnowman(s, c))
    balls.forEach(b => drawBall(b, c))
    drawDots(fg, debris, c.debris, d => Math.min(1, d.life * 1.6))
    raf = requestAnimationFrame(frame)
  }

  resize()
  const ro = new ResizeObserver(() => { resize(); letters.measure() })
  ro.observe(hero)
  ro.observe(hero.querySelector('.hero-text'))
  // The heading slides in on load and its web font can arrive late
  let alive = true
  const settle = setTimeout(() => letters.measure(), 1000)
  document.fonts?.ready.then(() => alive && letters.rebuild())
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
    alive = false
    clearTimeout(settle)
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
  // 0: how to make a snowball, 1: how to make a snowman, 2: no more hints
  const [step, setStep] = useState(0)

  useEffect(() => startWinter({
    hero: backRef.current.closest('.hero'),
    back: backRef.current,
    front: frontRef.current,
    colorsRef,
    onFirstBall: () => setStep(s => Math.max(s, 1)),
    onSnowman: () => setStep(2),
  }), [])

  return (
    <>
      <canvas ref={backRef}  className="winter-canvas winter-back"  aria-hidden="true" />
      <canvas ref={frontRef} className="winter-canvas winter-front" aria-hidden="true" />
      <StringLights />
      <p className={`winter-hint${step === 2 ? ' done' : ''}`}>{t(step === 0 ? 'snowHint' : 'snowmanHint')}</p>
    </>
  )
}

export default WinterScene
