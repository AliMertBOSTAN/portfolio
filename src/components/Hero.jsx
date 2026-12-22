import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react'
import { FaFileAlt } from 'react-icons/fa'
import { useLanguage } from '../contexts/LanguageContext'
import { useTheme } from '../contexts/ThemeContext'
import WinterScene from './WinterScene'
import './Hero.css'

const HeroChain3D = lazy(() => import('./HeroChain3D'))

const supportsWebGL = () => {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') || c.getContext('webgl'))
  } catch {
    return false
  }
}

function Hero() {
  const { t, language } = useLanguage()
  const { theme, winter } = useTheme()
  const canvasRef = useRef(null)
  const heroRef  = useRef(null)
  const [can3D]  = useState(supportsWebGL)

  // ── Typewriter effect ──────────────────────────────────────
  // Each finished title is handed to the 3D chain as a new block ("minted").
  // When the chain isn't available, the title is deleted instead.
  const [displayTitle, setDisplayTitle] = useState('')
  const [minting, setMinting] = useState(false)
  const typedRef = useRef(null)
  const mintRef  = useRef(null)

  const titles = useMemo(() => (
    language === 'tr'
      ? [
          'Full Stack Developer',
          'Blockchain Developer',
          'Frontend Engineer',
          'Akıllı Sözleşme Uzmanı',
          'Web3 Geliştirici',
        ]
      : [
          'Full Stack Developer',
          'Blockchain Developer',
          'Frontend Engineer',
          'Smart Contract Expert',
          'Web3 Developer',
        ]
  ), [language])

  useEffect(() => {
    let titleIdx  = 0
    let charIdx   = 0
    let deleting  = false
    let cancelled = false
    let timeoutId

    const next = () => {
      titleIdx = (titleIdx + 1) % titles.length
      timeoutId = setTimeout(tick, 380)
    }

    const tick = () => {
      const current = titles[titleIdx]

      if (!deleting) {
        charIdx++
        setDisplayTitle(current.slice(0, charIdx))

        if (charIdx === current.length) {
          // Pause at full word, then mint it into a block (or delete it)
          timeoutId = setTimeout(() => {
            const mint   = mintRef.current
            const landed = mint && typedRef.current
              ? mint(typedRef.current.getBoundingClientRect(), titleIdx)
              : null

            if (landed) {
              setMinting(true)
              landed.then(() => {
                if (cancelled) return
                setDisplayTitle('')
                setMinting(false)
                charIdx = 0
                next()
              })
            } else {
              deleting = true
              tick()
            }
          }, 1400)
        } else {
          timeoutId = setTimeout(tick, 72 + Math.random() * 28)
        }
      } else {
        charIdx--
        setDisplayTitle(current.slice(0, charIdx))

        if (charIdx === 0) {
          deleting = false
          next()
        } else {
          timeoutId = setTimeout(tick, 38)
        }
      }
    }

    timeoutId = setTimeout(tick, 400)
    return () => {
      cancelled = true
      clearTimeout(timeoutId)
      setMinting(false)
    }
  }, [titles])

  // ── Spotlight follows the cursor ───────────────────────────
  useEffect(() => {
    const hero = heroRef.current
    if (!hero) return
    const onMove = (e) => {
      const r = hero.getBoundingClientRect()
      hero.style.setProperty('--mx', `${e.clientX - r.left}px`)
      hero.style.setProperty('--my', `${e.clientY - r.top}px`)
      hero.classList.add('spotlit')
    }
    const onLeave = () => hero.classList.remove('spotlit')
    hero.addEventListener('mousemove', onMove)
    hero.addEventListener('mouseleave', onLeave)
    return () => {
      hero.removeEventListener('mousemove', onMove)
      hero.removeEventListener('mouseleave', onLeave)
    }
  }, [])

  // ── Particle network (winter mode replaces it with WinterScene) ──
  useEffect(() => {
    const canvas = canvasRef.current
    const hero   = heroRef.current
    if (!canvas || !hero) return

    const ctx     = canvas.getContext('2d')
    const mobile  = window.innerWidth < 768
    const COUNT   = mobile ? 40 : 80
    const REPEL_R = mobile ? 80 : 115   // repulsion radius px
    const CONN_D  = mobile ? 90 : 130   // connection draw distance

    // ── Resize ──────────────────────────────────────────────
    const resize = () => {
      canvas.width  = hero.offsetWidth
      canvas.height = hero.offsetHeight
    }
    resize()

    // ── Persistent particles ─────────────────────────────────
    const pts = Array.from({ length: COUNT }, () => {
      const bvx = (Math.random() - 0.5) * 0.45
      const bvy = (Math.random() - 0.5) * 0.45
      return {
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        vx: bvx, vy: bvy,
        bvx, bvy,                         // base (resting) velocity
        r: Math.random() * 1.6 + 0.4,
        a: Math.random() * 0.5 + 0.18,
      }
    })

    // ── Mouse position (canvas-relative) ────────────────────
    const mouse = { x: -9999, y: -9999 }

    // ── Event handlers ───────────────────────────────────────
    const onMove = (e) => {
      const r = hero.getBoundingClientRect()
      mouse.x = e.clientX - r.left
      mouse.y = e.clientY - r.top
    }

    const onLeave = () => {
      mouse.x = -9999
      mouse.y = -9999
    }

    const onClick = (e) => {
      const r  = hero.getBoundingClientRect()
      const cx = e.clientX - r.left
      const cy = e.clientY - r.top
      const N  = mobile ? 4 : 6
      for (let i = 0; i < N; i++) {
        const bvx = (Math.random() - 0.5) * 0.45
        const bvy = (Math.random() - 0.5) * 0.45
        pts.push({
          x: cx + (Math.random() - 0.5) * 14,
          y: cy + (Math.random() - 0.5) * 14,
          vx: bvx, vy: bvy,
          bvx, bvy,
          r: Math.random() * 1.6 + 0.4,
          a: Math.random() * 0.5 + 0.18,
        })
      }
    }

    hero.addEventListener('mousemove', onMove)
    hero.addEventListener('mouseleave', onLeave)
    hero.addEventListener('click', onClick)

    // ── Animation loop ────────────────────────────────────────
    let animId

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height)

      const dark = document.body.classList.contains('dark-theme')
      const c    = dark ? '0,119,255' : '0,86,179'

      // — Connections between persistent particles —
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const dx = pts[i].x - pts[j].x
          const dy = pts[i].y - pts[j].y
          const d  = Math.sqrt(dx * dx + dy * dy)
          if (d < CONN_D) {
            ctx.strokeStyle = `rgba(${c},${(0.22 * (1 - d / CONN_D)).toFixed(3)})`
            ctx.lineWidth   = 0.55
            ctx.beginPath()
            ctx.moveTo(pts[i].x, pts[i].y)
            ctx.lineTo(pts[j].x, pts[j].y)
            ctx.stroke()
          }
        }
      }

      // — Persistent particles (with mouse repulsion) —
      pts.forEach(p => {
        const dx = p.x - mouse.x
        const dy = p.y - mouse.y
        const d2 = dx * dx + dy * dy

        if (d2 < REPEL_R * REPEL_R && d2 > 0) {
          const d = Math.sqrt(d2)
          const f = ((REPEL_R - d) / REPEL_R) * 0.55
          p.vx += (dx / d) * f
          p.vy += (dy / d) * f
        }

        // Gradually drift back to base velocity
        p.vx = p.vx * 0.94 + p.bvx * 0.06
        p.vy = p.vy * 0.94 + p.bvy * 0.06

        p.x += p.vx
        p.y += p.vy

        // Bounce walls; also flip base velocity so particle doesn't get stuck
        if (p.x < 0 || p.x > canvas.width)  { p.vx  *= -1; p.bvx *= -1 }
        if (p.y < 0 || p.y > canvas.height) { p.vy  *= -1; p.bvy *= -1 }

        ctx.beginPath()
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(${c},${p.a})`
        ctx.fill()
      })

      animId = requestAnimationFrame(draw)
    }

    draw()

    window.addEventListener('resize', resize)

    return () => {
      cancelAnimationFrame(animId)
      window.removeEventListener('resize', resize)
      hero.removeEventListener('mousemove', onMove)
      hero.removeEventListener('mouseleave', onLeave)
      hero.removeEventListener('click', onClick)
    }
  }, [theme, winter])

  return (
    <section id="home" className={`hero${winter ? ' winter' : ''}`} ref={heroRef}>
      {winter
        ? <WinterScene />
        : <canvas ref={canvasRef} className="particles-canvas" aria-hidden="true" />}
      {can3D && (
        <Suspense fallback={null}>
          <HeroChain3D mintRef={mintRef} titles={titles} />
        </Suspense>
      )}
      <div className="hero-spotlight"         aria-hidden="true" />
      <div className="hero-spotlight-text"    aria-hidden="true" />
      <div className="hero-content">
        <div className="hero-text">
          <span className="hero-greeting">{t('greeting')}</span>
          <h1 className="hero-name">Ali Mert BOSTAN</h1>
          <p className="hero-title">
            <span className={`typed-text${minting ? ' minting' : ''}`} ref={typedRef}>{displayTitle}</span>
            <span className="type-cursor" aria-hidden="true">|</span>
          </p>
          <p className="hero-description">{t('description')}</p>
          <div className="hero-buttons">
            <a href="#projects" className="btn btn-primary">{t('viewProjects')}</a>
            <a href="#contact"  className="btn btn-secondary">{t('contactMe')}</a>
            <a href="/AliMertBOSTAN_Resume.pdf" target="_blank" rel="noopener noreferrer" className="btn btn-resume">
              <FaFileAlt /> {t('downloadCV')}
            </a>
          </div>
        </div>
        <div className="hero-visual">
          <div className="glowing-circle" />
          {!can3D && <div className="glowing-ring" />}
        </div>
      </div>
    </section>
  )
}

export default Hero
