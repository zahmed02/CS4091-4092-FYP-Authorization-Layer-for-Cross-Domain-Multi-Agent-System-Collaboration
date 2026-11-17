import { motion } from 'framer-motion'
import { ArrowLeftRight } from 'lucide-react'
import { DOMAIN_KEYS, DOMAINS, othersOf } from '../../api/client'
import type { DomainKey } from '../../api/client'
import { SAT } from './federation'
import type { DomainView, LinkView, Pulse } from './federation'

// ---- geometry ---------------------------------------------------------------

const N = DOMAIN_KEYS.length
const W = 1000
// A ring of three or more needs more height than two side by side.
const H = N === 2 ? 600 : 680
const CX = 500
const CY = H / 2
// Domains on a ring, first on the left. Two domains are simply left and right.
const RING = N === 2 ? 270 : N === 3 ? 225 : 240
const R = N === 2 ? 72 : N <= 4 ? 58 : 48
const SAT_RING = N === 2 ? 168 : 104
const SAT_R = N === 2 ? 26 : 18

type Pt = { x: number; y: number }
const ANGLE: Record<DomainKey, number> = Object.fromEntries(DOMAIN_KEYS.map((k, i) => [k, Math.PI + (2 * Math.PI * i) / N]))
const CENTER: Record<DomainKey, Pt> = Object.fromEntries(
  DOMAIN_KEYS.map((k) => [k, { x: CX + RING * Math.cos(ANGLE[k]), y: CY + (N === 2 ? 0 : RING * 0.92 * Math.sin(ANGLE[k])) }]),
)

/** One curved arrow per direction; the two directions of a pair bow to opposite sides. */
function linkPath(from: DomainKey, to: DomainKey): [Pt, Pt, Pt] {
  const a = CENTER[from]
  const b = CENTER[to]
  const dx = b.x - a.x
  const dy = b.y - a.y
  const dist = Math.hypot(dx, dy)
  const ux = dx / dist
  const uy = dy / dist
  // The sideways direction is taken from the pair in config order, so it is
  // the same for both directions; the side then separates them.
  const forward = DOMAIN_KEYS.indexOf(from) < DOMAIN_KEYS.indexOf(to)
  const nx = forward ? -uy : uy
  const ny = forward ? ux : -ux
  const side = forward ? -1 : 1
  const off = (R + 10) * 0.45
  const start = { x: a.x + ux * (R + 10) + nx * side * off, y: a.y + uy * (R + 10) + ny * side * off }
  const end = { x: b.x - ux * (R + 14) + nx * side * off, y: b.y - uy * (R + 14) + ny * side * off }
  const bow = dist * (N === 2 ? 0.36 : 0.16)
  const ctrl = { x: (start.x + end.x) / 2 + nx * side * bow, y: (start.y + end.y) / 2 + ny * side * bow }
  return [start, ctrl, end]
}

const PATHS: Record<string, [Pt, Pt, Pt]> = Object.fromEntries(
  DOMAIN_KEYS.flatMap((f) => othersOf(f).map((t) => [`${f}>${t}`, linkPath(f, t)])),
)
const pathD = ([s, c, e]: [Pt, Pt, Pt]) => `M ${s.x} ${s.y} Q ${c.x} ${c.y} ${e.x} ${e.y}`
const quad = ([s, c, e]: [Pt, Pt, Pt], t: number): Pt => {
  const u = 1 - t
  return { x: u * u * s.x + 2 * u * t * c.x + t * t * e.x, y: u * u * s.y + 2 * u * t * c.y + t * t * e.y }
}
const SAMPLES = Array.from({ length: 14 }, (_, i) => i / 13)

const statusColor = (ok: boolean | undefined) =>
  ok === undefined ? 'var(--color-faint)' : ok ? 'var(--color-ok)' : 'var(--color-bad)'

// ---- parts ------------------------------------------------------------------

function Domain({ view, ripples }: { view: DomainView; ripples: Pulse[] }) {
  const d = view.key
  const meta = DOMAINS[d]
  const c = CENTER[d]
  const h = view.health
  const outward = (ANGLE[d] * 180) / Math.PI
  const spread = N === 2 ? 50 : 38
  const fp = view.fingerprint
  return (
    <g>
      <circle cx={c.x} cy={c.y} r={SAT_RING} fill="none" stroke={meta.color} strokeOpacity={0.22} strokeDasharray="3 9" className="orbit" style={{ transformOrigin: `${c.x}px ${c.y}px` }} />
      {SAT.map((s, i) => {
        const a = ((outward + (i - 1.5) * spread) * Math.PI) / 180
        const x = c.x + SAT_RING * Math.cos(a)
        const y = c.y + SAT_RING * Math.sin(a)
        const ok = h ? h[s.key] : undefined
        const col = statusColor(ok)
        const icon = SAT_R * 0.85
        return (
          <g key={s.key}>
            <line x1={c.x} y1={c.y} x2={x} y2={y} stroke={col} strokeOpacity={0.35} strokeWidth={1.5} />
            <motion.circle
              cx={x}
              cy={y}
              r={SAT_R}
              fill="var(--color-panel)"
              stroke={col}
              strokeWidth={2}
              animate={ok === false ? { r: [SAT_R, SAT_R + 4, SAT_R] } : { r: SAT_R }}
              transition={{ repeat: ok === false ? Infinity : 0, duration: 1.2 }}
            >
              <title>{`${meta.label} ${s.label}: ${ok === undefined ? 'checking' : ok ? 'healthy' : 'down'}`}</title>
            </motion.circle>
            <s.icon x={x - icon / 2} y={y - icon / 2} size={icon} color={col} />
            <text x={x} y={y + SAT_R + 16} textAnchor="middle" fontSize={N === 2 ? 13 : 11} fontWeight={600} fill="var(--color-fg)">
              {s.label}
            </text>
            {N === 2 && (
              <text x={x} y={y + SAT_R + 32} textAnchor="middle" fontSize={11} fill={col}>
                {ok === undefined ? 'checking' : ok ? 'healthy' : 'down'}
              </text>
            )}
          </g>
        )
      })}

      <motion.circle
        cx={c.x}
        cy={c.y}
        r={R + 14}
        fill="none"
        stroke={meta.color}
        strokeOpacity={0.35}
        animate={{ r: [R + 12, R + 20, R + 12], strokeOpacity: [0.4, 0.1, 0.4] }}
        transition={{ repeat: Infinity, duration: 3.2, ease: 'easeInOut' }}
      />
      <circle cx={c.x} cy={c.y} r={R} fill={`color-mix(in srgb, ${meta.color} 14%, var(--color-panel))`} stroke={view.allUp === false ? 'var(--color-bad)' : meta.color} strokeWidth={3} />
      <text x={c.x} y={c.y - 4} textAnchor="middle" fontSize={N === 2 ? 22 : 17} fontWeight={800} fill={meta.color}>
        {meta.label}
      </text>
      <text x={c.x} y={c.y + 17} textAnchor="middle" fontSize={11} fill="var(--color-dim)">
        {view.name ?? 'reading identity'}
      </text>
      {fp && N === 2 && (
        <text x={c.x} y={c.y + R + 40} textAnchor="middle" fontSize={11} fill="var(--color-faint)" fontFamily="ui-monospace, monospace">
          {`${fp.slice(0, 21)}…`}
          <title>{fp}</title>
        </text>
      )}

      {ripples.map((p) => (
        <motion.circle
          key={p.id}
          cx={c.x}
          cy={c.y}
          fill="none"
          stroke={p.color}
          strokeWidth={3}
          initial={{ r: R, opacity: 0.9 }}
          animate={{ r: R + 70, opacity: 0 }}
          transition={{ duration: 1.3, ease: 'easeOut' }}
        />
      ))}
    </g>
  )
}

function Direction({ link }: { link: LinkView }) {
  const path = PATHS[`${link.from}>${link.to}`]
  const col = statusColor(link.ready)
  const marker = link.ready === undefined ? 'url(#arrow-dim)' : link.ready ? 'url(#arrow-ok)' : 'url(#arrow-bad)'
  const p = link.peer
  const state = p ? `${p.key_registered ? 'key registered' : 'key missing'}, ${p.reachable ? 'reachable' : 'unreachable'}` : 'reading peers'
  const at = path[1]
  const above = at.y < CY
  return (
    <g>
      <path d={pathD(path)} fill="none" stroke={col} strokeWidth={2.4} strokeOpacity={0.85} markerEnd={marker} className={link.ready ? 'flow-line' : undefined}>
        <title>{`${DOMAINS[link.from].label} trusts ${DOMAINS[link.to].label}: ${state}`}</title>
      </path>
      {N === 2 && (
        <>
          <text x={at.x} y={at.y + (above ? -14 : 24)} textAnchor="middle" fontSize={13} fontWeight={700} fill="var(--color-fg)">
            <tspan fill={DOMAINS[link.from].color}>{DOMAINS[link.from].label}</tspan> trusts{' '}
            <tspan fill={DOMAINS[link.to].color}>{DOMAINS[link.to].label}</tspan>
          </text>
          <text x={at.x} y={at.y + (above ? 3 : 41)} textAnchor="middle" fontSize={11} fill={col}>
            {state}
          </text>
        </>
      )}
    </g>
  )
}

// ---- map --------------------------------------------------------------------

export interface FlatMapProps {
  domains: Record<DomainKey, DomainView>
  links: LinkView[]
  cross: { accepted: number; refused: number; synced: number }
  pulses: Pulse[]
}

/** The flat (2D) map, kept for projectors without WebGL and as a toggle. */
export function FederationMap({ domains, links, cross, pulses }: FlatMapProps) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Map of ${N} trust domains, their services and the trust links between them`}>
      <defs>
        {[
          ['ok', 'var(--color-ok)'],
          ['bad', 'var(--color-bad)'],
          ['dim', 'var(--color-faint)'],
        ].map(([id, col]) => (
          <marker key={id} id={`arrow-${id}`} viewBox="0 0 10 10" refX={8} refY={5} markerWidth={7} markerHeight={7} orient="auto-start-reverse">
            <path d="M 0 0 L 10 5 L 0 10 z" fill={col} />
          </marker>
        ))}
      </defs>

      {links.map((l) => (
        <Direction key={`${l.from}>${l.to}`} link={l} />
      ))}

      <circle cx={CX} cy={CY} r={34} fill="var(--color-panel)" stroke="var(--color-overview)" strokeOpacity={0.6} strokeWidth={2} />
      <ArrowLeftRight x={CX - 12} y={CY - 12} size={24} color="var(--color-overview)" />
      <text x={CX} y={CY + 54} textAnchor="middle" fontSize={12} fontWeight={700} fill="var(--color-fg)">
        Across the links
      </text>
      <text x={CX} y={CY + 71} textAnchor="middle" fontSize={11}>
        <tspan fill="var(--color-ok)">{cross.accepted} accepted</tspan>
        <tspan fill="var(--color-faint)">, </tspan>
        <tspan fill="var(--color-bad)">{cross.refused} refused</tspan>
      </text>
      <text x={CX} y={CY + 87} textAnchor="middle" fontSize={11} fill="var(--color-tokens)">
        {cross.synced} revocations synced
      </text>

      {DOMAIN_KEYS.map((k) => (
        <Domain key={k} view={domains[k]} ripples={pulses.filter((p) => p.kind === 'local' && p.to === k)} />
      ))}

      {/* packets travelling between domains */}
      {pulses
        .filter((p) => p.kind === 'cross')
        .map((p) => {
          const path = PATHS[`${p.from}>${p.to}`]
          if (!path) return null
          const pts = SAMPLES.map((t) => quad(path, t))
          return (
            <motion.circle
              key={p.id}
              r={8}
              fill={p.color}
              initial={{ cx: pts[0].x, cy: pts[0].y, opacity: 1 }}
              animate={{ cx: pts.map((q) => q.x), cy: pts.map((q) => q.y), opacity: [1, 1, 1, 0] }}
              transition={{ duration: 1.5, ease: 'easeInOut' }}
            />
          )
        })}
    </svg>
  )
}
