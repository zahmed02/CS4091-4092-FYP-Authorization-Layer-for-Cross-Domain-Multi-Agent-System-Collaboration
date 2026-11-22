import { useCallback, useEffect, useRef, useState } from 'react'

/* Chart colours are literal on purpose: an exported SVG or PNG has no CSS variables. */
export const C = {
  bg: '#0a1030',
  grid: '#1f2c58',
  axis: '#5f6e9a',
  text: '#94a3cc',
  fg: '#e9eeff',
  sky: '#38bdf8',
  green: '#34d399',
  violet: '#a78bfa',
  amber: '#fbbf24',
  rose: '#fb7185',
  fuchsia: '#e879f9',
  orange: '#fb923c',
}
export const FONT = 'Inter, system-ui, Segoe UI, sans-serif'

export const W = 960
export const H = 440
export const M = { l: 78, r: 32, t: 28, b: 66 }
export const PW = W - M.l - M.r
export const PH = H - M.t - M.b

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/* ---------- scales and ticks ---------- */

function niceStep(raw: number): number {
  const pow = 10 ** Math.floor(Math.log10(raw))
  const f = raw / pow
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow
}

export function niceTicks(min: number, max: number, count = 5): number[] {
  const step = niceStep((max - min) / count)
  const out: number[] = []
  for (let t = Math.ceil(min / step - 1e-9) * step; t <= max + 1e-9; t += step) out.push(Math.round(t / step) * step)
  return out
}

export function logTicks(min: number, max: number): number[] {
  const out: number[] = []
  for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) {
    for (const m of [1, 2, 5]) {
      const v = m * 10 ** e
      if (v >= min && v <= max) out.push(v)
    }
  }
  return out
}

export function yScale(domain: [number, number], log: boolean) {
  const [a, b] = domain
  return (v: number) => {
    const t = log ? (Math.log10(Math.max(v, a)) - Math.log10(a)) / (Math.log10(b) - Math.log10(a)) : (v - a) / (b - a)
    return M.t + PH - clamp(t, -0.05, 1.05) * PH
  }
}

export const compact = (v: number): string => {
  const a = Math.abs(v)
  if (a >= 1000) return `${+(v / 1000).toFixed(a >= 10000 ? 0 : 1)}k`
  if (a >= 100) return `${Math.round(v)}`
  if (a >= 10) return `${+v.toFixed(1)}`
  return `${+v.toFixed(2)}`
}

/* ---------- replay clock ---------- */

/**
 * Drives how much of a chart is drawn. `p` runs from just below 0 (the axes build
 * first) up to `steps`. Starts playing on mount; the page can pause, scrub or restart.
 */
export function useReplay(steps: number, stepMs: number, speed: number, onDone?: () => void) {
  const lead = 1100 / stepMs
  const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  const [p, setP] = useState(reduced ? steps : -lead)
  const [playing, setPlaying] = useState(!reduced)
  const [run, setRun] = useState(0)
  const pRef = useRef(p)
  const doneRef = useRef(onDone)

  useEffect(() => {
    doneRef.current = onDone
  }, [onDone])

  useEffect(() => {
    if (!playing) return
    let raf = 0
    let last = performance.now()
    const tick = (t: number) => {
      const dt = Math.min(t - last, 80)
      last = t
      const next = pRef.current + (dt / stepMs) * speed
      if (next >= steps) {
        pRef.current = steps
        setP(steps)
        setPlaying(false)
        doneRef.current?.()
        return
      }
      pRef.current = next
      setP(next)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, steps, stepMs, speed])

  const restart = useCallback(() => {
    pRef.current = -lead
    setP(-lead)
    setRun((r) => r + 1)
    setPlaying(true)
  }, [lead])

  const toggle = useCallback(() => {
    if (pRef.current >= steps) restart()
    else setPlaying((v) => !v)
  }, [restart, steps])

  const seek = useCallback(
    (to: number) => {
      pRef.current = clamp(to, 0, steps)
      setP(pRef.current)
      setPlaying(false)
    },
    [steps],
  )

  return { p, playing, finished: p >= steps, run, toggle, restart, seek }
}


/* ---------- downloads ---------- */

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function svgText(svg: SVGSVGElement): string {
  const clone = svg.cloneNode(true) as SVGSVGElement
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  clone.setAttribute('width', String(W))
  clone.setAttribute('height', String(H))
  const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect')
  bg.setAttribute('width', String(W))
  bg.setAttribute('height', String(H))
  bg.setAttribute('fill', C.bg)
  clone.insertBefore(bg, clone.firstChild)
  return new XMLSerializer().serializeToString(clone)
}

export function downloadSvg(svg: SVGSVGElement, name: string) {
  save(new Blob([svgText(svg)], { type: 'image/svg+xml' }), `${name}.svg`)
}

export function downloadCsv(text: string, name: string) {
  save(new Blob([text], { type: 'text/csv' }), `${name}.csv`)
}

/** PNG with the heading and a footer drawn around the chart, so it stands alone in a report. */
export function downloadPng(svg: SVGSVGElement, name: string, title: string, subtitle: string, footer: string) {
  const scale = 2
  const head = 92
  const foot = 40
  const canvas = document.createElement('canvas')
  canvas.width = W * scale
  canvas.height = (H + head + foot) * scale
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.scale(scale, scale)
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, W, H + head + foot)
  ctx.fillStyle = C.fg
  ctx.font = `700 24px ${FONT}`
  ctx.fillText(title, 32, 44)
  ctx.fillStyle = C.text
  ctx.font = `400 14px ${FONT}`
  ctx.fillText(subtitle, 32, 70)
  const img = new Image()
  img.onload = () => {
    ctx.drawImage(img, 0, head, W, H)
    ctx.fillStyle = C.axis
    ctx.font = `400 12px ${FONT}`
    ctx.fillText(footer, 32, H + head + 26)
    canvas.toBlob((b) => b && save(b, `${name}.png`), 'image/png')
  }
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText(svg))}`
}

