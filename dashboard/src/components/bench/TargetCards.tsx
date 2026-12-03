import { animate, motion } from 'framer-motion'
import { Gauge, MemoryStick, ShieldCheck, Timer } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { BENCH, CHECKS, LIMITS, THR_BENCH, THR_SETUP } from '../../lib/benchData'
import { Badge } from '../../ui/Badge'
import type { Group } from './charts'

function CountUp({ value, digits = 1 }: { value: number; digits?: number }) {
  const [shown, setShown] = useState(0)
  useEffect(() => {
    const controls = animate(0, value, { duration: 1.3, ease: 'easeOut', onUpdate: setShown })
    return () => controls.stop()
  }, [value])
  return <>{shown.toFixed(digits)}</>
}

interface Card {
  group: Group
  title: string
  question: string
  value: number
  unit: string
  limit: number
  limitLabel: string
  pass: boolean
  icon: LucideIcon
  note?: string
}

function cards(): Card[] {
  const c = CHECKS
  if (!c.memory_scaling && !c.throughput) return []
  const out: Card[] = []
  if (c.memory_scaling)
    out.push({ group: 'Memory', title: 'Memory stays flat', question: 'Server memory change as agents grow', value: c.memory_scaling.worst_abs_change_pct, unit: '%', limit: LIMITS.memoryPct, limitLabel: `±${LIMITS.memoryPct}% allowed`, pass: c.memory_scaling.pass, icon: MemoryStick, note: `Redis keys: ${c.memory_scaling.redis_keys_min_max.join(' to ')}` })
  if (c.join_latency)
    out.push({ group: 'Joining', title: 'Agents join quickly', question: 'Worst P95 time to join the task', value: c.join_latency.worst_p95_ms, unit: 'ms', limit: LIMITS.joinP95Ms, limitLabel: `${LIMITS.joinP95Ms} ms allowed`, pass: c.join_latency.pass, icon: Timer, note: `${c.join_latency.join_errors} join errors` })
  if (c.verification_overhead)
    out.push({ group: 'Verification', title: 'Checking is cheap', question: 'Share of a request spent verifying the token', value: c.verification_overhead.overhead_pct, unit: '%', limit: LIMITS.overheadPct, limitLabel: `${LIMITS.overheadPct}% allowed`, pass: c.verification_overhead.pass, icon: ShieldCheck, note: `${c.verification_overhead.mean_verification_ms.toFixed(2)} ms of ${c.verification_overhead.mean_join_round_trip_ms.toFixed(1)} ms` })
  if (c.throughput) {
    const one = BENCH.main.summary?.checks.throughput?.worst_drop_pct
    const note = THR_BENCH.variant === 'main' || one === undefined ? THR_SETUP.short : `${THR_SETUP.short} (1 worker: ${one.toFixed(1)}%)`
    out.push({ group: 'Throughput', title: 'Throughput under load', question: 'Drop in requests per second beyond 100 agents', value: c.throughput.worst_drop_pct, unit: '%', limit: LIMITS.throughputDropPct, limitLabel: `${LIMITS.throughputDropPct}% allowed`, pass: c.throughput.pass, icon: Gauge, note })
  }
  return out
}

export function TargetCards({ onPick }: { onPick: (g: Group) => void }) {
  const list = cards()
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {list.map((c, i) => {
        const color = c.pass ? '#34d399' : '#fb7185'
        const max = Math.max(c.limit * 1.6, c.value * 1.15)
        const Icon = c.icon
        return (
          <motion.button
            key={c.title}
            type="button"
            onClick={() => onPick(c.group)}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.08, duration: 0.35 }}
            whileHover={{ y: -3 }}
            className="rounded-2xl border bg-panel/80 p-4 text-left backdrop-blur transition-shadow hover:shadow-[0_0_30px_-10px_var(--c)]"
            style={{ borderColor: `${color}55`, ['--c' as string]: color }}
            aria-label={`${c.title}: ${c.pass ? 'target met' : 'target not met'}. Open its graphs.`}
          >
            <div className="mb-3 flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-bold">
                <Icon size={16} style={{ color }} />
                {c.title}
              </span>
              <Badge tone={c.pass ? 'ok' : 'bad'}>{c.pass ? 'Met' : 'Not met'}</Badge>
            </div>
            <p className="text-3xl font-extrabold tabular-nums" style={{ color }}>
              <CountUp value={c.value} digits={c.value >= 100 ? 0 : c.value < 1 ? 2 : 1} />
              <span className="ml-1 text-base font-bold">{c.unit}</span>
            </p>
            <p className="mb-3 text-xs text-dim">{c.question}</p>
            <div className="relative h-2.5 rounded-full bg-raised">
              <motion.div className="h-full rounded-full" style={{ background: color, boxShadow: `0 0 12px ${color}` }} initial={{ width: 0 }} animate={{ width: `${Math.min(100, (c.value / max) * 100)}%` }} transition={{ delay: 0.2 + i * 0.08, duration: 1.1, ease: 'easeOut' }} />
              <span className="absolute -top-1 h-4.5 w-0.5 bg-fg/80" style={{ left: `${(c.limit / max) * 100}%`, height: 18 }} />
            </div>
            <div className="mt-1.5 flex justify-between text-[11px] text-faint">
              <span>{c.limitLabel}</span>
              {c.note && <span>{c.note}</span>}
            </div>
          </motion.button>
        )
      })}
    </div>
  )
}
