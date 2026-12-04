import { motion } from 'framer-motion'
import { Gauge } from 'lucide-react'
import { useMemo } from 'react'
import { AuthFlow } from '../components/flow/flows'
import { buildCharts } from '../components/bench/charts'
import { Formula } from '../components/formula/Formula'
import { HAS_DATA, LIMITS, THR_SETUP, CHECKS } from '../lib/benchData'
import { Figures } from './Figure'
import { NoData } from './PageHeader'

const KEEP = ['memory', 'join', 'overhead', 'throughput', 'compare']

export function Benchmarks() {
  const charts = useMemo(() => buildCharts().filter((c) => KEEP.includes(c.id)), [])
  if (!HAS_DATA) return <NoData what="benchmark results" command="python -m app.benchmarks.run" />
  const c = CHECKS
  const mem = c?.memory_scaling
  const join = c?.join_latency
  const ver = c?.verification_overhead
  const thr = c?.throughput
  const met = [mem, join, ver, thr].filter((x) => x?.pass).length
  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold">
            <Gauge className="text-accent" /> Benchmarks
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-dim">The four targets of the project proposal. Each card gives the formula, what every symbol means, the passing target and the value measured here. Every value is read from the result files.</p>
        </div>
        <p className="rounded-full border border-line px-4 py-1.5 text-sm font-semibold">{met} of 4 targets met</p>
      </motion.div>

      <AuthFlow />

      <div className="grid gap-4 xl:grid-cols-2">
        <Formula
          title="Target 1: memory as agents grow"
          tex={`\\max_n \\left|\\frac{M(n)-M(0)}{M(0)}\\right|\\times 100`}
          vars={[['n', 'number of agents joined'], ['M(n)', 'resident memory of the server with $n$ agents'], ['M(0)', 'resident memory of the idle server']]}
          target={{ rule: `at most ${LIMITS.memoryPct}% change`, measured: mem ? `${mem.worst_abs_change_pct.toFixed(2)}%` : null, pass: mem?.pass }}
        />
        <Formula
          title="Target 2: join time"
          tex={`P_{95}\\left(t_{\\mathrm{join}}\\right)`}
          vars={[['t_{\\mathrm{join}}', 'time for one agent to join, in ms'], ['P_{95}', '95th percentile: 95 of 100 joins are faster than this']]}
          target={{ rule: `below ${LIMITS.joinP95Ms} ms at every agent count`, measured: join ? `${join.worst_p95_ms.toFixed(1)} ms` : null, pass: join?.pass }}
        />
        <Formula
          title="Target 3: share of a request spent verifying"
          tex={`V\\% = \\frac{t_{\\mathrm{verify}}}{t_{\\mathrm{request}}}\\times 100`}
          vars={[['V\\%', 'verification share'], ['t_{\\mathrm{verify}}', 'time of the seven checks'], ['t_{\\mathrm{request}}', 'time of the whole protected request']]}
          target={{ rule: `below ${LIMITS.overheadPct}%`, measured: ver ? `${ver.overhead_pct.toFixed(1)}%` : null, pass: ver?.pass }}
        />
        <Formula
          title="Target 4: throughput drop beyond 100 agents"
          tex={`D = \\max_{n>100}\\ \\frac{\\rho_{100}-\\rho_n}{\\rho_{100}}\\times 100`}
          vars={[['\\rho_n', 'requests served per second with $n$ agents'], ['\\rho_{100}', 'the same at 100 agents, the reference'], ['D', 'worst relative drop']]}
          target={{ rule: `below ${LIMITS.throughputDropPct}%`, measured: thr ? `${thr.worst_drop_pct.toFixed(1)}% (${THR_SETUP.short})` : null, pass: thr?.pass }}
          note="With one server worker this target is not met. It is met with eight workers, so the claim is worded as met with eight server workers."
        />
      </div>

      <div id="bench-studio" className="scroll-mt-4">
        <Figures charts={charts} title="Graphs: the four targets" footer="Source: benchmarks/results" />
      </div>
    </div>
  )
}
