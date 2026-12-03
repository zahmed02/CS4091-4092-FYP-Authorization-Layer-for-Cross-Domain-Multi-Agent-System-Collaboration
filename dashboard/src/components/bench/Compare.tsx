import { motion } from 'framer-motion'
import { Check, Copy, FlaskConical, Layers } from 'lucide-react'
import { useState } from 'react'
import { BENCH, VARIANTS } from '../../lib/benchData'
import type { Variant } from '../../lib/benchData'
import { cn } from '../../lib/cn'
import { Panel } from '../../ui/Panel'

type Pick = (v: Variant) => number | undefined

interface RowDef {
  label: string
  hint: string
  unit: string
  better: 'low' | 'high'
  digits: number
  pick: Pick
}

const sweep = (rate: string): Pick => (v) => {
  const s = BENCH[v].summary
  return s?.checks.join_latency?.sweep_p95_ms_by_rate?.[rate] ?? s?.join_sweep_p95_ms_by_rate?.[rate]
}
const thr = (v: Variant) => BENCH[v].summary?.checks.throughput

const ROWS: RowDef[] = [
  { label: 'Worst join P95', hint: 'worst across agent counts', unit: 'ms', better: 'low', digits: 1, pick: (v) => BENCH[v].summary?.checks.join_latency?.worst_p95_ms },
  { label: 'Join P95 at 50 joins/s', hint: 'arrival rate sweep', unit: 'ms', better: 'low', digits: 1, pick: sweep('50') },
  { label: 'Join P95 at 100 joins/s', hint: 'arrival rate sweep', unit: 'ms', better: 'low', digits: 1, pick: sweep('100') },
  { label: 'Join P95 at 200 joins/s', hint: 'arrival rate sweep', unit: 'ms', better: 'low', digits: 0, pick: sweep('200') },
  { label: 'Verification share of a request', hint: 'mean over 300 join requests', unit: '%', better: 'low', digits: 1, pick: (v) => BENCH[v].summary?.checks.verification_overhead?.overhead_pct },
  { label: 'Requests/s at 500 agents', hint: 'median of the repeats', unit: 'req/s', better: 'high', digits: 0, pick: (v) => thr(v)?.median_rps_by_agents['500'] },
  { label: 'Worst throughput drop', hint: 'beyond 100 agents, target under 20%', unit: '%', better: 'low', digits: 1, pick: (v) => thr(v)?.worst_drop_pct },
  { label: 'Request errors', hint: 'connection failures during throughput runs', unit: '', better: 'low', digits: 0, pick: (v) => thr(v)?.errors },
]

export function Compare() {
  const present = VARIANTS.filter((v) => BENCH[v.id].summary)
  return (
    <Panel title="Set-ups of Domain B, side by side" icon={<Layers size={16} />}>
      <p className="mb-4 text-sm text-dim">
        The same tests were run with audit logging on (main run), with per-verification audit records off, and with four and eight server workers. Each cell is one run, so small differences can be run-to-run noise. The best value in each row is lit.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left text-xs text-dim">
              <th className="pb-3 pr-4 font-semibold">Measure</th>
              {present.map((v) => (
                <th key={v.id} className="pb-3 pr-4 font-semibold">
                  <span className="inline-flex items-center gap-2">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: v.color }} />
                    {v.label}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r, i) => {
              const vals = present.map((v) => r.pick(v.id))
              const real = vals.filter((x): x is number => typeof x === 'number')
              const best = real.length > 1 ? (r.better === 'low' ? Math.min(...real) : Math.max(...real)) : null
              return (
                <motion.tr key={r.label} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }} className="border-t border-line">
                  <td className="py-2.5 pr-4">
                    <p className="font-semibold">{r.label}</p>
                    <p className="text-[11px] text-faint">{r.hint}</p>
                  </td>
                  {vals.map((v, j) => (
                    <td key={present[j].id} className={cn('py-2.5 pr-4 font-mono tabular-nums', v === best && 'font-bold text-ok')}>
                      {typeof v === 'number' ? `${v.toFixed(r.digits)}${r.unit ? ` ${r.unit}` : ''}` : <span className="text-faint">not measured</span>}
                    </td>
                  ))}
                </motion.tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

const COMMANDS = [
  ['Full run (about 10 minutes)', 'python -m app.benchmarks.run'],
  ['Quick dry run', 'python -m app.benchmarks.run --quick'],
  ['Run with audit records off (start Domain B with audit_verifications off first)', 'python -m app.benchmarks.run --tag audit-off'],
  ['Four server workers', 'python -m app.benchmarks.multiworker --workers 4 --join-sweep'],
  ['Eight server workers (start Domain B with --workers 8 first)', 'python -m app.benchmarks.multiworker --workers 8 --repeats 5'],
  ['Redraw the PNG charts', 'python -m app.benchmarks.run --charts-only'],
]

function Copy_({ text }: { text: string }) {
  const [ok, setOk] = useState(false)
  return (
    <button
      type="button"
      aria-label="Copy the command"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setOk(true)
          window.setTimeout(() => setOk(false), 1400)
        })
      }}
      className="shrink-0 rounded-md border border-line p-1.5 text-dim transition hover:border-accent/60 hover:text-fg"
    >
      {ok ? <Check size={13} className="text-ok" /> : <Copy size={13} />}
    </button>
  )
}

export function Method() {
  const s = BENCH.main.summary
  const env = s?.environment
  const facts: [string, string][] = env
    ? [
        ['Run date', env.timestamp_utc.slice(0, 10)],
        ['Machine', `${env.cpu_count} CPU cores, ${env.platform.split('-').slice(0, 2).join(' ')}`],
        ['Python', env.python],
        ['Run time', s?.total_run_seconds ? `${(s.total_run_seconds / 60).toFixed(1)} min` : 'n/a'],
        ['Token size', s?.token_size_bytes ? `${s.token_size_bytes} bytes` : 'n/a'],
        ['Time to issue a token', s?.token_issue_ms_mean ? `${s.token_issue_ms_mean.toFixed(1)} ms` : 'n/a'],
        ['Language model tokens used', String(env.llm_tokens_used ?? 0)],
      ]
    : []
  return (
    <Panel title="How these numbers were measured" icon={<FlaskConical size={16} />}>
      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <ul className="space-y-2.5 text-sm leading-relaxed text-dim">
            <li>
              <b className="text-fg">An agent is a token holder.</b> Each simulated agent presents a capability token issued by Domain A to Domain B, using one of {env?.team_count ?? 5} team tokens.
            </li>
            <li>
              <b className="text-fg">Domain B keeps no per-agent state.</b> That is why memory is flat, and why the benchmarks can test hundreds of agents on one machine.
            </li>
            <li>
              <b className="text-fg">No language model is involved.</b> Every number measures the authorization layer alone.
            </li>
            <li>
              <b className="text-fg">The load generator and the server share one machine.</b> They compete for the same {env?.cpu_count ?? 8} cores, so the throughput limits here are conservative for a deployment with separate hosts.
            </li>
          </ul>
          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            {facts.map(([k, v]) => (
              <div key={k} className="rounded-lg border border-line bg-raised/50 px-3 py-2">
                <dt className="text-faint">{k}</dt>
                <dd className="font-mono font-semibold text-fg">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <p className="mb-2 text-xs font-bold text-dim">Run it again from the backend folder</p>
          <ul className="space-y-2">
            {COMMANDS.map(([label, cmd]) => (
              <li key={cmd} className="rounded-lg border border-line bg-raised/50 px-3 py-2">
                <p className="mb-1 text-[11px] text-dim">{label}</p>
                <div className="flex items-center justify-between gap-2">
                  <code className="overflow-x-auto whitespace-nowrap font-mono text-xs text-fg">{cmd}</code>
                  <Copy_ text={cmd} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Panel>
  )
}
