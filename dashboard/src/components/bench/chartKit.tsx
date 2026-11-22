import { motion } from 'framer-motion'
import { useState } from 'react'
import { C, FONT, H, M, PH, PW, W, clamp, compact, logTicks, niceTicks, yScale } from './chartCore'

/* ---------- shared chart parts ---------- */

export function Axes({
  xs,
  ticks,
  y,
  yFmt,
  xLabel,
  yLabel,
}: {
  xs: string[]
  ticks: number[]
  y: (v: number) => number
  yFmt: (v: number) => string
  xLabel: string
  yLabel: string
}) {
  const n = xs.length
  return (
    <g fontFamily={FONT}>
      {ticks.map((t, i) => (
        <g key={t}>
          <motion.line
            x1={M.l}
            x2={W - M.r}
            y1={y(t)}
            y2={y(t)}
            stroke={C.grid}
            strokeWidth={1}
            initial={{ pathLength: 0, opacity: 0 }}
            animate={{ pathLength: 1, opacity: 1 }}
            transition={{ delay: i * 0.07, duration: 0.5 }}
          />
          <motion.text x={M.l - 10} y={y(t) + 4} textAnchor="end" fontSize={11} fill={C.text} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.2 + i * 0.07 }}>
            {yFmt(t)}
          </motion.text>
        </g>
      ))}
      {xs.map((label, i) => (
        <motion.text key={label} x={M.l + (PW * (i + 0.5)) / n} y={H - M.b + 22} textAnchor="middle" fontSize={11} fill={C.text} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 + i * 0.06 }}>
          {label}
        </motion.text>
      ))}
      <motion.text x={M.l + PW / 2} y={H - 14} textAnchor="middle" fontSize={12} fontWeight={600} fill={C.fg} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>
        {xLabel}
      </motion.text>
      <motion.text transform={`translate(18 ${M.t + PH / 2}) rotate(-90)`} textAnchor="middle" fontSize={12} fontWeight={600} fill={C.fg} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}>
        {yLabel}
      </motion.text>
      <motion.line x1={M.l} x2={M.l} y1={M.t} y2={M.t + PH} stroke={C.axis} initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.6 }} />
    </g>
  )
}

export interface Series {
  name: string
  color: string
  values: number[]
  dash?: string
  lo?: number[]
  hi?: number[]
}
export interface Threshold {
  y: number
  label: string
  color: string
}
export interface Band {
  y0: number
  y1: number
  label: string
  color: string
}

/** A line chart on evenly spaced categories that is drawn point by point as `p` grows. */
export function LineChart({
  xs,
  series,
  domain,
  log = false,
  yFmt = compact,
  xLabel,
  yLabel,
  thresholds = [],
  bands = [],
  zone,
  p,
  hidden,
}: {
  xs: string[]
  series: Series[]
  domain: [number, number]
  log?: boolean
  yFmt?: (v: number) => string
  xLabel: string
  yLabel: string
  thresholds?: Threshold[]
  bands?: Band[]
  zone?: { from: number; label: string; color: string }
  p: number
  hidden: Set<string>
}) {
  const n = xs.length
  const y = yScale(domain, log)
  const x = (i: number) => M.l + (PW * (i + 0.5)) / n
  const ticks = log ? logTicks(domain[0], domain[1]) : niceTicks(domain[0], domain[1])
  const r = clamp(p, 0, n - 1)
  const k = Math.floor(r)
  const frac = r - k
  const [hover, setHover] = useState<number | null>(null)
  const shown = series.filter((s) => !hidden.has(s.name))

  const pathOf = (s: Series): string => {
    const pts: [number, number][] = []
    for (let i = 0; i <= k; i++) pts.push([x(i), y(s.values[i])])
    if (k < n - 1 && frac > 0) pts.push([x(k) + (x(k + 1) - x(k)) * frac, y(s.values[k]) + (y(s.values[k + 1]) - y(s.values[k])) * frac])
    return pts.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join(' ')
  }

  const idx = hover === null ? null : Math.min(hover, k)
  return (
    <g fontFamily={FONT}>
      <Axes xs={xs} ticks={ticks} y={y} yFmt={yFmt} xLabel={xLabel} yLabel={yLabel} />

      {zone && (
        <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.6 }}>
          <rect x={x(zone.from) - PW / n / 2} y={M.t} width={W - M.r - (x(zone.from) - PW / n / 2)} height={PH} fill={zone.color} opacity={0.07} />
          <text x={W - M.r - 8} y={M.t + 16} textAnchor="end" fontSize={11} fill={zone.color} fontWeight={600}>
            {zone.label}
          </text>
        </motion.g>
      )}
      {bands.map((b) => (
        <motion.g key={b.label} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.7 }}>
          <rect x={M.l} y={y(b.y1)} width={PW} height={y(b.y0) - y(b.y1)} fill={b.color} opacity={0.12} />
          <text x={W - M.r - 8} y={y(b.y1) + 15} textAnchor="end" fontSize={11} fill={b.color} fontWeight={600}>
            {b.label}
          </text>
        </motion.g>
      ))}
      {thresholds.map((t) => (
        <motion.g key={t.label} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 }}>
          <line x1={M.l} x2={W - M.r} y1={y(t.y)} y2={y(t.y)} stroke={t.color} strokeWidth={1.6} strokeDasharray="7 5" />
          <text x={M.l + 8} y={y(t.y) - 7} fontSize={11} fontWeight={600} fill={t.color}>
            {t.label}
          </text>
        </motion.g>
      ))}

      {shown.map((s) => (
        <g key={s.name}>
          {s.lo &&
            s.hi &&
            s.values.slice(0, k + 1).map((_, i) => (
              <line key={i} x1={x(i)} x2={x(i)} y1={y(s.lo![i])} y2={y(s.hi![i])} stroke={s.color} strokeWidth={2} opacity={0.55} strokeLinecap="round" />
            ))}
          <path d={pathOf(s)} fill="none" stroke={s.color} strokeWidth={9} opacity={0.12} strokeLinejoin="round" strokeLinecap="round" />
          <path d={pathOf(s)} fill="none" stroke={s.color} strokeWidth={2.6} strokeDasharray={s.dash} strokeLinejoin="round" strokeLinecap="round" />
          {s.values.slice(0, k + 1).map((v, i) => (
            <motion.circle key={i} cx={x(i)} cy={y(v)} r={4.6} fill={C.bg} stroke={s.color} strokeWidth={2.2} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 18 }} style={{ transformBox: 'fill-box', transformOrigin: 'center' }} />
          ))}
          {k < n - 1 && p >= 0 && (
            <circle cx={x(k) + (x(k + 1) - x(k)) * frac} cy={y(s.values[k]) + (y(s.values[k + 1]) - y(s.values[k])) * frac} r={6} fill={s.color} opacity={0.9}>
              <animate attributeName="r" values="5;9;5" dur="0.9s" repeatCount="indefinite" />
            </circle>
          )}
        </g>
      ))}

      <rect
        x={M.l}
        y={M.t}
        width={PW}
        height={PH}
        fill="transparent"
        onMouseMove={(e) => {
          const box = e.currentTarget.ownerSVGElement?.getBoundingClientRect()
          if (!box) return
          const px = ((e.clientX - box.left) * W) / box.width
          setHover(clamp(Math.round(((px - M.l) / PW) * n - 0.5), 0, n - 1))
        }}
        onMouseLeave={() => setHover(null)}
      />
      {idx !== null && p >= 0 && (
        <g pointerEvents="none">
          <line x1={x(idx)} x2={x(idx)} y1={M.t} y2={M.t + PH} stroke={C.fg} opacity={0.35} strokeDasharray="3 4" />
          {(() => {
            const w = 190
            const h = 30 + shown.length * 18
            const left = x(idx) + 14 + w > W - M.r ? x(idx) - 14 - w : x(idx) + 14
            return (
              <g transform={`translate(${left} ${M.t + 8})`}>
                <rect width={w} height={h} rx={10} fill="#050816" stroke={C.grid} opacity={0.96} />
                <text x={12} y={20} fontSize={12} fontWeight={700} fill={C.fg}>
                  {xs[idx]}
                </text>
                {shown.map((s, j) => (
                  <g key={s.name} transform={`translate(12 ${38 + j * 18})`}>
                    <circle r={4} fill={s.color} />
                    <text x={11} y={4} fontSize={11} fill={C.text}>
                      {s.name}
                    </text>
                    <text x={w - 24} y={4} fontSize={11} fontWeight={700} textAnchor="end" fill={C.fg}>
                      {yFmt(s.values[idx])}
                    </text>
                  </g>
                ))}
              </g>
            )
          })()}
        </g>
      )}
    </g>
  )
}
