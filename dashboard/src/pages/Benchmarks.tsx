import { motion } from 'framer-motion'
import { Gauge, TerminalSquare } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ChartStudio } from '../components/bench/ChartStudio'
import { Compare, Method } from '../components/bench/Compare'
import { RealRun } from '../components/bench/RealRun'
import { Blackboard } from '../components/bench/Blackboard'
import { Secured } from '../components/bench/Secured'
import { Research } from '../components/bench/Research'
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
          <p className="mt-1 max-w-2xl text-sm text-dim">How the authorization layer performs against the four targets in the project proposal. Everything on this page is read from the measured result files, nothing is typed in by hand.</p>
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
      <Research />
      <RealRun />
      <Secured />
      <Blackboard />
      <Method />
    </div>
  )
}
