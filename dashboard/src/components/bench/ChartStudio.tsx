import { AnimatePresence, motion } from 'framer-motion'
import { BarChart3, Download, FileImage, FileText, Lightbulb, Pause, Play, RotateCcw, Route, Square } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '../../lib/cn'
import { Badge } from '../../ui/Badge'
import { Button } from '../../ui/Button'
import { Panel } from '../../ui/Panel'
import { BENCH } from '../../lib/benchData'
import { H, W, downloadCsv, downloadPng, downloadSvg, useReplay } from './chartCore'
import type { ChartSpec } from './charts'

const GROUP_COLOR: Record<string, string> = {
  Memory: '#34d399',
  Joining: '#38bdf8',
  Verification: '#a78bfa',
  Throughput: '#fb923c',
  Success: '#34d399',
  Cost: '#fbbf24',
  'Against the paper': '#a78bfa',
  Attacks: '#fb7185',
  Overhead: '#38bdf8',
  'Shared state': '#34d399',
  'Head to head': '#e879f9',
  'Against the five': '#38bdf8',
}
const SPEEDS = [0.5, 1, 2]
const TONE_COLOR = { ok: '#34d399', bad: '#fb7185', warn: '#fbbf24', neutral: '#94a3cc' }

function Stage({ spec, speed, onSpeed, onDone, autoNote, footerText }: { spec: ChartSpec; speed: number; onSpeed: (s: number) => void; onDone: () => void; autoNote: boolean; footerText?: string }) {
  const { p, playing, finished, run, toggle, restart, seek } = useReplay(spec.steps, spec.stepMs, speed, onDone)
  const [hidden, setHidden] = useState<Set<string>>(new Set())
  const svgRef = useRef<SVGSVGElement>(null)
  const when = BENCH.main.summary?.environment.timestamp_utc.slice(0, 10) ?? ''
  const footer = footerText ?? `Authorization layer benchmarks, run of ${when}. Source: benchmarks/results`
  const name = `benchmark-${spec.id}`
  const tone = TONE_COLOR[spec.verdict.tone]

  const flip = (label: string) =>
    setHidden((h) => {
      const next = new Set(h)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl">
          <motion.h3 key={`t-${run}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="text-xl font-extrabold leading-snug">
            {spec.title}
          </motion.h3>
          <p className="mt-1 text-sm text-dim">{spec.question}</p>
        </div>
        <Badge tone={spec.verdict.tone === 'neutral' ? 'neutral' : spec.verdict.tone}>{spec.verdict.text}</Badge>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button onClick={toggle} aria-label={playing ? 'Pause the graph' : finished ? 'Build the graph again' : 'Continue building the graph'}>
          {playing ? <Pause size={15} /> : finished ? <RotateCcw size={15} /> : <Play size={15} />}
          {playing ? 'Pause' : finished ? 'Replay' : 'Play'}
        </Button>
        <Button variant="ghost" onClick={restart}>
          <RotateCcw size={15} /> Restart
        </Button>
        <div className="flex items-center gap-1 rounded-full border border-line p-0.5" role="group" aria-label="Speed">
          {SPEEDS.map((s) => (
            <button key={s} type="button" onClick={() => onSpeed(s)} aria-pressed={s === speed} className={cn('rounded-full px-2.5 py-1 text-xs font-bold transition', s === speed ? 'bg-accent text-bg' : 'text-dim hover:text-fg')}>
              {s}x
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="ghost" onClick={() => svgRef.current && downloadPng(svgRef.current, name, spec.title, spec.question, footer)} aria-label="Download the graph as a PNG image">
            <FileImage size={15} /> PNG
          </Button>
          <Button variant="ghost" onClick={() => svgRef.current && downloadSvg(svgRef.current, name)} aria-label="Download the graph as an SVG image">
            <Download size={15} /> SVG
          </Button>
          <Button variant="ghost" onClick={() => downloadCsv(spec.csv, name)} aria-label="Download the data as a CSV file">
            <FileText size={15} /> CSV
          </Button>
        </div>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-line bg-[#0a1030]" style={{ boxShadow: `0 0 40px -18px ${tone}` }}>
        <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" role="img" aria-label={spec.title}>
          <g key={run}>{spec.render(p, hidden)}</g>
        </svg>
        <div className="pointer-events-none absolute right-4 top-3 flex items-center gap-2 text-[11px] font-semibold text-dim">
          <span className={cn('h-2 w-2 rounded-full', playing ? 'animate-pulse bg-ok' : finished ? 'bg-faint' : 'bg-warn')} />
          {playing ? 'Drawing live' : finished ? 'Complete' : 'Paused'}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-4">
        <input type="range" min={0} max={spec.steps} step={spec.steps / 400} value={Math.max(0, Math.min(p, spec.steps))} onChange={(e) => seek(Number(e.target.value))} className="h-1.5 min-w-48 flex-1 cursor-pointer accent-[var(--accent)]" aria-label="Scrub through the graph" />
        <ul className="flex flex-wrap gap-2">
          {spec.legend.map((l) => (
            <li key={l.name}>
              <button type="button" onClick={() => flip(l.name)} aria-pressed={!hidden.has(l.name)} className={cn('flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-semibold transition', hidden.has(l.name) ? 'border-line text-faint line-through' : 'border-line text-fg hover:border-accent/60')}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: l.color }} />
                {l.name}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <AnimatePresence mode="wait">
        {finished ? (
          <motion.div key="done" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 flex items-start gap-3 rounded-xl border px-4 py-3" style={{ borderColor: `${tone}66`, background: `${tone}12` }}>
            <Lightbulb size={18} className="mt-0.5 shrink-0" style={{ color: tone }} />
            <p className="text-sm leading-relaxed">{spec.takeaway}</p>
          </motion.div>
        ) : (
          <motion.p key="wait" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-4 px-1 text-sm text-faint">
            {autoNote ? 'The guided tour moves to the next graph when this one is complete.' : 'The result is written here when the graph is complete.'}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  )

}

export function ChartStudio({ charts, activeId, onActive, title = 'Graphs, drawn live from the measurements', footer }: { charts: ChartSpec[]; activeId: string; onActive: (id: string) => void; title?: string; footer?: string }) {
  const [speed, setSpeed] = useState(1)
  const [tour, setTour] = useState(false)
  const [round, setRound] = useState(0)
  const timer = useRef<number | undefined>(undefined)
  const index = Math.max(0, charts.findIndex((c) => c.id === activeId))
  const spec = charts[index]

  useEffect(() => () => window.clearTimeout(timer.current), [])

  const stopTour = () => {
    window.clearTimeout(timer.current)
    setTour(false)
  }
  const startTour = () => {
    window.clearTimeout(timer.current)
    onActive(charts[0].id)
    setRound((r) => r + 1)
    setTour(true)
  }
  const done = () => {
    if (!tour) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      if (index >= charts.length - 1) setTour(false)
      else onActive(charts[index + 1].id)
    }, 3200)
  }
  const pick = (id: string) => {
    stopTour()
    onActive(id)
  }
  const groups = useMemo(() => [...new Set(charts.map((c) => c.group))].map((g) => ({ g, items: charts.filter((c) => c.group === g) })), [charts])

  return (
    <Panel
      title={title}
      icon={<BarChart3 size={16} />}
      glow
      aside={
        tour ? (
          <Button variant="danger" className="!px-3 !py-1.5" onClick={stopTour}>
            <Square size={13} /> Stop the tour
          </Button>
        ) : (
          <Button className="!px-3 !py-1.5" onClick={startTour}>
            <Route size={14} /> Play all graphs
          </Button>
        )
      }
    >
      <div className="mb-5 flex flex-wrap gap-x-6 gap-y-3">
        {groups.map(({ g, items }) => (
          <div key={g} className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold" style={{ color: GROUP_COLOR[g] ?? '#94a3cc' }}>
              {g}
            </span>
            {items.map((c) => (
              <button key={c.id} type="button" onClick={() => pick(c.id)} aria-pressed={c.id === spec.id} className={cn('relative rounded-full border px-3 py-1 text-xs font-semibold transition', c.id === spec.id ? 'text-fg' : 'border-line text-dim hover:text-fg')} style={c.id === spec.id ? { borderColor: GROUP_COLOR[g] ?? '#94a3cc', background: `${GROUP_COLOR[g] ?? '#94a3cc'}1f` } : undefined}>
                {c.tab}
              </button>
            ))}
          </div>
        ))}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={`${spec.id}:${round}`} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.2 }}>
          <Stage spec={spec} speed={speed} onSpeed={setSpeed} onDone={done} autoNote={tour} footerText={footer} />
        </motion.div>
      </AnimatePresence>
    </Panel>
  )
}
