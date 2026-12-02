import { motion } from 'framer-motion'
import { FlaskConical, Gauge, Layers, ShieldAlert, TerminalSquare } from 'lucide-react'
import { useMemo, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { ChartStudio } from '../components/bench/ChartStudio'
import { Compare, Method } from '../components/bench/Compare'
import { TargetCards } from '../components/bench/TargetCards'
import { buildCharts } from '../components/bench/charts'
import type { Group } from '../components/bench/charts'
import { BENCH, HAS_DATA } from '../lib/benchData'
import { Panel } from '../ui/Panel'

export function Benchmarks() {
  const charts = useMemo(() => buildCharts(), [])
  const [activeId, setActiveId] = useState(charts[0]?.id ?? '')

  if (!HAS_DATA)
    return (
      <Panel title="No benchmark results yet" icon={<TerminalSquare size={16} />}>
        <p className="mb-3 text-sm text-dim">Run the benchmarks once from the backend folder. This page reads the files they write to the benchmarks/results folder.</p>
        <code className="rounded-lg border border-line bg-raised px-3 py-2 font-mono text-sm">python -m app.benchmarks.run</code>
      </Panel>
    )

  const pick = (g: Group) => {
    const c = charts.find((x) => x.group === g)
    if (c) setActiveId(c.id)
    document.getElementById('bench-studio')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const checks = BENCH.main.summary?.checks
  const passed = checks ? Object.values(checks).filter((c) => c?.pass).length : 0
  const total = checks ? Object.values(checks).length : 0

  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold">
            <Gauge className="text-accent" /> Benchmarks
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-dim">How the authorization layer performs against the four targets in the project proposal. Everything on this page is read from the measured result files, nothing is typed in by hand. The research comparison, security results and blackboard design have their own pages in the sidebar.</p>
        </div>
        <p className="rounded-full border border-line px-4 py-1.5 text-sm font-semibold">
          {passed} of {total} targets met
        </p>
      </motion.div>
      <TargetCards onPick={pick} />
      <div id="bench-studio" className="scroll-mt-4">
        <ChartStudio charts={charts} activeId={activeId} onActive={setActiveId} />
      </div>
      <Compare />
      <Method />
      <div className="grid gap-4 md:grid-cols-3">
        {[
          { to: '/research', icon: FlaskConical, title: 'Research comparison', text: 'Us against the five designs of Kim et al., with green and red verdicts.' },
          { to: '/security', icon: ShieldAlert, title: 'Security', text: 'What the layer adds to a task and which attacks it stops.' },
          { to: '/blackboard', icon: Layers, title: 'Blackboard design', text: 'The candidate shared-board design, tested before it touches the backend.' },
        ].map((c) => (
          <NavLink key={c.to} to={c.to} className="rounded-2xl border border-line bg-panel/80 p-4 transition hover:border-accent/60">
            <p className="flex items-center gap-2 text-sm font-bold">
              <c.icon size={16} className="text-accent" /> {c.title}
            </p>
            <p className="mt-1 text-xs text-dim">{c.text}</p>
          </NavLink>
        ))}
      </div>
    </div>
  )
}
