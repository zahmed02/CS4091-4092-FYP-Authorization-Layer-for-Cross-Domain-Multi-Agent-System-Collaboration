import { Pause, Play } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useId, useMemo, useState } from 'react'
import { cn } from '../../lib/cn'
import { Panel } from '../../ui/Panel'

export interface FlowNode {
  id: string
  x: number
  y: number
  w: number
  h: number
  title: string
  sub: string
  icon: LucideIcon
  color: string
  /** Plain code or storage, drawn with a dashed outline. */
  dashed?: boolean
  /** What this box does, shown when it is clicked. */
  info: string
}
export interface FlowEdge {
  id: string
  /** Corner points of a line made of straight pieces. The arrow is at the last point. */
  points: [number, number][]
  color: string
  dashed?: boolean
  label?: { text: string; x: number; y: number; anchor?: 'start' | 'middle' | 'end' }
}
export interface FlowGroup {
  x: number
  y: number
  w: number
  h: number
  label: string
  color: string
}
export interface FlowStep {
  title: string
  nodes: string[]
  edges: string[]
  text: string
}

/**
 * A pipeline drawn as boxes and moving dashed arrows. One step is lit at a time; the box, the step list and the
 * Pause button all work. Click a box or a step to read what it does.
 */
export function FlowDiagram({
  title,
  subtitle,
  icon,
  size,
  nodes,
  edges,
  groups = [],
  steps,
  color,
}: {
  title: string
  subtitle: string
  icon: React.ReactNode
  size: [number, number]
  nodes: FlowNode[]
  edges: FlowEdge[]
  groups?: FlowGroup[]
  steps: FlowStep[]
  color?: string
}) {
  const uid = useId().replace(/:/g, '')
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [picked, setPicked] = useState<string | null>(null)

  useEffect(() => {
    if (!playing) return
    const t = setInterval(() => setStep((s) => (s + 1) % steps.length), 2600)
    return () => clearInterval(t)
  }, [playing, steps.length])

  const cur = steps[step]
  const nodeSet = useMemo(() => new Set(cur.nodes), [cur])
  const edgeSet = useMemo(() => new Set(cur.edges), [cur])
  const colors = useMemo(() => [...new Set(edges.map((e) => e.color))], [edges])
  const pickedNode = nodes.find((n) => n.id === picked)
  const byId = (id: string) => nodes.find((n) => n.id === id)

  return (
    <Panel title={title} icon={icon} color={color} aside={<p className="max-w-xl text-xs text-dim">{subtitle}</p>}>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className="flex items-center gap-1.5 rounded-lg border border-line bg-raised px-3 py-1.5 text-sm font-semibold transition hover:border-accent/60"
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
          {playing ? 'Pause' : 'Play'}
        </button>
        <p className="text-sm text-dim">
          Step {step + 1} of {steps.length}. Click any box or step to read what it does.
        </p>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-line bg-bg/60 p-3">
        <svg viewBox={`0 0 ${size[0]} ${size[1]}`} className="mx-auto w-full min-w-[760px]" role="img" aria-label={title}>
          <defs>
            {colors.map((c, i) => (
              <marker key={c} id={`${uid}a${i}`} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
                <path d="M0 0 L10 5 L0 10 z" fill={c} />
              </marker>
            ))}
          </defs>

          {groups.map((g) => (
            <g key={g.label}>
              <rect x={g.x} y={g.y} width={g.w} height={g.h} rx={16} fill={`color-mix(in srgb, ${g.color} 6%, transparent)`} stroke={g.color} strokeOpacity={0.55} strokeDasharray="5 5" />
              <text x={g.x + g.w / 2} y={g.y + 16} textAnchor="middle" fontSize={11} fill={g.color}>
                {g.label}
              </text>
            </g>
          ))}

          {edges.map((e) => {
            const on = edgeSet.has(e.id)
            const d = e.points.map((p, i) => `${i ? 'L' : 'M'}${p[0]} ${p[1]}`).join(' ')
            return (
              <g key={e.id} opacity={on ? 1 : 0.38}>
                <path d={d} fill="none" stroke={e.color} strokeWidth={on ? 2.2 : 1.4} className="flow-line" strokeDasharray={e.dashed ? '2 5' : undefined} markerEnd={`url(#${uid}a${colors.indexOf(e.color)})`} />
                {e.label && (
                  <text x={e.label.x} y={e.label.y} textAnchor={e.label.anchor ?? 'middle'} fontSize={11.5} fill={e.color}>
                    {e.label.text}
                  </text>
                )}
              </g>
            )
          })}

          {nodes.map((n) => {
            const on = nodeSet.has(n.id) || picked === n.id
            const Icon = n.icon
            return (
              <g
                key={n.id}
                role="button"
                tabIndex={0}
                aria-label={`${n.title}: ${n.sub}`}
                onClick={() => {
                  setPicked(n.id)
                  setPlaying(false)
                }}
                onKeyDown={(ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    setPicked(n.id)
                    setPlaying(false)
                  }
                }}
                className="cursor-pointer outline-none"
                opacity={on ? 1 : 0.55}
                style={{ transition: 'opacity .35s' }}
              >
                <rect
                  x={n.x}
                  y={n.y}
                  width={n.w}
                  height={n.h}
                  rx={12}
                  fill={`color-mix(in srgb, ${n.color} ${on ? 20 : 9}%, #07102a)`}
                  stroke={n.color}
                  strokeWidth={on ? 2.4 : 1.2}
                  strokeOpacity={on ? 1 : 0.6}
                  strokeDasharray={n.dashed ? '5 4' : undefined}
                  style={on ? { filter: `drop-shadow(0 0 9px ${n.color})` } : undefined}
                />
                <Icon x={n.x + 12} y={n.y + n.h / 2 - 9} width={18} height={18} color={n.color} />
                <text x={n.x + 40} y={n.y + n.h / 2 - 3} fontSize={13.5} fontWeight={700} fill="#e9eeff">
                  {n.title}
                </text>
                <text x={n.x + 40} y={n.y + n.h / 2 + 14} fontSize={11} fill="#94a3cc">
                  {n.sub}
                </text>
              </g>
            )
          })}
        </svg>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.3fr]">
        <ol className="space-y-1.5">
          {steps.map((s, i) => (
            <li key={s.title}>
              <button
                type="button"
                onClick={() => {
                  setStep(i)
                  setPicked(null)
                  setPlaying(false)
                }}
                className={cn('flex w-full items-start gap-2.5 rounded-lg border px-3 py-1.5 text-left text-sm transition', i === step ? 'border-accent/60 bg-accent/10 text-fg' : 'border-transparent text-dim hover:border-line')}
              >
                <span className={cn('mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold', i === step ? 'bg-accent text-bg' : 'bg-raised')}>{i + 1}</span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>
        <div className="rounded-xl border border-line bg-raised/50 p-4 text-sm leading-relaxed">
          {pickedNode ? (
            <>
              <p className="mb-1 font-bold" style={{ color: pickedNode.color }}>
                {pickedNode.title}
              </p>
              <p className="text-dim">{pickedNode.info}</p>
            </>
          ) : (
            <>
              <p className="mb-1 font-bold text-accent">
                Step {step + 1}: {cur.title}
              </p>
              <p className="text-dim">{cur.text}</p>
              <p className="mt-2 text-xs text-faint">Lit: {cur.nodes.map((id) => byId(id)?.title).join(', ')}</p>
            </>
          )}
        </div>
      </div>
    </Panel>
  )
}
