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
            const w = Math.max(190, 70 + Math.max(0, ...shown.map((s) => s.name.length)) * 6.4)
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

/* ---------- bars ---------- */

export interface BarSeries {
  name: string
  color: string
  /** One value per category. NaN leaves the slot empty, so a category can hold different series. */
  values: number[]
  /** Optional colour for single bars, same length as values. Used to paint a bar green or red. */
  colors?: string[]
  /** Optional range whiskers, same length as values. */
  lo?: number[]
  hi?: number[]
  opacity?: number
}

const ease = (t: number) => 1 - (1 - t) ** 3

/** Grouped bars. Category i grows in as `p` reaches i, so the chart is drawn bar by bar. */
export function BarChart({
  xs,
  series,
  domain,
  yFmt = compact,
  valueFmt,
  xLabel,
  yLabel,
  thresholds = [],
  p,
  hidden,
}: {
  xs: string[]
  series: BarSeries[]
  domain: [number, number]
  yFmt?: (v: number) => string
  valueFmt?: (v: number) => string
  xLabel: string
  yLabel: string
  thresholds?: Threshold[]
  p: number
  hidden: Set<string>
}) {
  const n = xs.length
  const y = yScale(domain, false)
  const ticks = niceTicks(domain[0], domain[1])
  const shown = series.filter((s) => !hidden.has(s.name))
  const cw = PW / n
  const label = valueFmt ?? yFmt
  return (
    <g fontFamily={FONT}>
      <Axes xs={xs} ticks={ticks} y={y} yFmt={yFmt} xLabel={xLabel} yLabel={yLabel} />
      {thresholds.map((t) => (
        <motion.g key={t.label} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 }}>
          <line x1={M.l} x2={W - M.r} y1={y(t.y)} y2={y(t.y)} stroke={t.color} strokeWidth={1.6} strokeDasharray="7 5" />
          <text x={W - M.r - 8} y={y(t.y) - 7} textAnchor="end" fontSize={11} fontWeight={600} fill={t.color}>
            {t.label}
          </text>
        </motion.g>
      ))}
      {xs.map((cat, i) => {
        const here = shown.filter((s) => Number.isFinite(s.values[i]))
        if (here.length === 0) return null
        const bw = Math.min(64, (cw * 0.76) / here.length)
        const x0 = M.l + cw * i + (cw - bw * here.length) / 2
        const grow = ease(clamp(p - i + 1, 0, 1))
        return (
          <g key={cat}>
            {here.map((s, j) => {
              const v = s.values[i]
              const color = s.colors?.[i] ?? s.color
              const top = y(domain[0] + (v - domain[0]) * grow)
              const base = y(domain[0])
              const bx = x0 + j * bw + bw * 0.08
              const w = bw * 0.84
              const hi = s.hi?.[i]
              const lo = s.lo?.[i]
              const whisker = hi !== undefined && lo !== undefined && Number.isFinite(hi) && Number.isFinite(lo) && grow >= 0.99
              return (
                <g key={s.name}>
                  <title>{`${cat}: ${s.name} ${label(v)}`}</title>
                  <rect x={bx} y={Math.min(top, base)} width={w} height={Math.max(1.5, Math.abs(base - top))} rx={4} fill={color} opacity={s.opacity ?? 0.92} />
                  {whisker && (
                    <g stroke={C.fg} strokeWidth={1.6} opacity={0.75}>
                      <line x1={bx + w / 2} x2={bx + w / 2} y1={y(lo as number)} y2={y(hi as number)} />
                      <line x1={bx + w / 2 - 5} x2={bx + w / 2 + 5} y1={y(hi as number)} y2={y(hi as number)} />
                      <line x1={bx + w / 2 - 5} x2={bx + w / 2 + 5} y1={y(lo as number)} y2={y(lo as number)} />
                    </g>
                  )}
                  {grow >= 0.98 && (
                    <text x={bx + w / 2} y={(whisker ? y(hi as number) : top) - 7} textAnchor="middle" fontSize={11} fontWeight={700} fill={C.fg}>
                      {label(v)}
                    </text>
                  )}
                </g>
              )
            })}
          </g>
        )
      })}
    </g>
  )
}
