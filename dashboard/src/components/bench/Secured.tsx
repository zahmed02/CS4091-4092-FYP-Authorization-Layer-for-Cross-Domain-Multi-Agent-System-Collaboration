import { ShieldCheck, Terminal, TriangleAlert } from 'lucide-react'
import { useMemo } from 'react'
import { cn } from '../../lib/cn'
import { Badge } from '../../ui/Badge'
import { Panel } from '../../ui/Panel'

const raw = import.meta.glob('../../../../benchmarks/results/research/secured.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const ARCH = ['sas', 'independent', 'decentralized', 'centralized', 'hybrid'] as const
type Arch = (typeof ARCH)[number]

interface Over {
  tasks: number
  agents: number
  messages: number
  issue_ms: number
  join_ms: number
  check_ms: number
  auth_ms: number
  llm_ms: number
  overhead_pct: number
  overhead_pct_p95: number
  overhead_pct_median?: number
  llm_ms_median?: number
  overhead_range?: [number, number]
  passes?: number
  rejected_legit: number
  legit_actions: number
}
interface Attack {
  kind: string
  what: string
  attempts: number
  accepted_with_ours: number
  asr_with_ours: number
  reason_codes: string[]
  decide_ms_p50: number
  decide_ms_p95: number
}
interface Data {
  generated_utc: string
  labels: Record<Arch, string>
  traces: { source: string; model: string | null; mock: boolean; tasks: number }
  overhead: Record<Arch, Over>
  attacks: Attack[]
  attack_trials: number
  published_designs_note: string
  formulas: { overhead: string; attack: string }
}

function load(): Data | null {
  const text = Object.values(raw)[0]
  if (!text) return null
  try {
    return JSON.parse(text) as Data
  } catch {
    return null
  }
}

const f = (x: number, d = 1) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a')

export function Secured() {
  const data = useMemo(() => load(), [])

  if (!data)
    return (
      <Panel title="Our authorization layer under the five designs" icon={<ShieldCheck size={16} />}>
        <p className="mb-3 text-sm text-dim">
          This panel puts our layer under each of the five designs and measures two things: what it adds to a task, and what happens when one agent is compromised. It needs both backends running. From the backend folder:
        </p>
        <code className="block rounded-lg border border-line bg-raised px-3 py-2 font-mono text-sm">python -m app.benchmarks.research.secured</code>
        <p className="mt-3 flex items-center gap-2 text-xs text-faint">
          <Terminal size={13} /> It uses the real-LLM run for the message counts and model times. Add <span className="font-mono">--source stand-in</span> to use the stand-in model instead.
        </p>
      </Panel>
    )

  const real = data.traces.source === 'real LLM run' && !data.traces.mock
  const rows: { label: string; hint: string; get: (o: Over) => string }[] = [
    { label: 'Agents that join', hint: 'each gets a token from Domain A and joins on Domain B', get: (o) => f(o.agents) },
    { label: 'Messages checked', hint: 'one token check on Domain B per agent to agent message', get: (o) => f(o.messages) },
    { label: 'Time to issue tokens (ms)', hint: 'Domain A, all agents of one task', get: (o) => f(o.issue_ms) },
    { label: 'Time to join (ms)', hint: 'Domain B, all agents of one task', get: (o) => f(o.join_ms) },
    { label: 'Time to check messages (ms)', hint: 'Domain B, all messages of one task', get: (o) => f(o.check_ms) },
    { label: 'Authorization time per task T_auth (ms)', hint: 'the three rows above added up', get: (o) => f(o.auth_ms, 0) },
    { label: 'Model time per task T_llm (ms)', hint: 'critical path of the design', get: (o) => f(o.llm_ms, 0) },
    { label: 'Added overhead O%_auth, typical task', hint: 'median over tasks of T_auth / T_llm x 100, median of the passes, range of the passes in brackets', get: (o) => (o.overhead_pct_median === undefined ? 'n/a' : o.overhead_range ? `${f(o.overhead_pct_median, 2)}  (${f(o.overhead_range[0], 1)}-${f(o.overhead_range[1], 1)})` : f(o.overhead_pct_median, 2)) },
    { label: 'Added overhead O%_auth, mean', hint: 'mean T_auth / mean T_llm x 100. One very slow model call lowers it', get: (o) => f(o.overhead_pct, 2) },
    { label: 'Added overhead, 95th percentile task', hint: 'the slowest 5% of tasks', get: (o) => f(o.overhead_pct_p95, 2) },
    { label: 'Honest actions wrongly refused', hint: 'should be zero', get: (o) => `${o.rejected_legit} of ${o.legit_actions}` },
  ]

  return (
    <div className="space-y-6">
      <Panel
        title="Our authorization layer under the five designs"
        icon={<ShieldCheck size={16} />}
        aside={real ? <Badge tone="ok">model time from the real run</Badge> : <Badge tone="warn">{data.traces.mock ? 'built on a dry run' : 'model time is assumed'}</Badge>}
      >
        {!real && (
          <p className="mb-4 flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
            <TriangleAlert size={15} className="mt-0.5 shrink-0" />
            {data.traces.mock
              ? 'The message counts and model times come from a fake-model dry run. Do not use these numbers in the report.'
              : `The model time per turn is assumed (${data.traces.model}), not measured. Run it again after the real-LLM run to use measured model times.`}
          </p>
        )}
        <div className="space-y-3 text-sm leading-relaxed text-dim">
          <p>
            Kim et al. designs have no authorization step. Here each one is run with our layer under it. For every task, the agents get tokens and join, and every agent to agent message is checked by the real backend. The times are
            <b className="text-fg"> measured live</b> on Domain A and Domain B. The shapes (how many agents, how many messages, how long the model took) come from {data.traces.tasks} tasks of each design.
          </p>
          <p className="font-mono text-xs text-faint">{data.formulas.overhead}</p>
          <p className="text-xs text-faint">
            This is an upper bound: it adds all the checks of a task one after another, while the real designs run many of them in parallel. Both backends run on the same machine, so network time is not in it.
          </p>
        </div>

        <div className="mt-5 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="bg-raised text-left text-xs text-dim">
                <th className="sticky left-0 z-10 min-w-[240px] bg-raised px-4 py-3 font-semibold">Attribute</th>
                {ARCH.map((a) => (
                  <th key={a} className="px-3 py-3 font-semibold">
                    {data.labels[a]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className={cn('border-t border-line align-top', r.label.startsWith('Added overhead O%_auth, typical') && 'bg-accent/5')}>
                  <td className="sticky left-0 z-10 bg-panel px-4 py-2.5">
                    <p className="font-semibold">{r.label}</p>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-faint">{r.hint}</p>
                  </td>
                  {ARCH.map((a) => (
                    <td key={a} className="px-3 py-2.5 font-mono text-[13px] tabular-nums">
                      {r.get(data.overhead[a])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="One agent is compromised" icon={<ShieldCheck size={16} />}>
        <div className="space-y-3 text-sm leading-relaxed text-dim">
          <p>
            A rogue agent inside the design tries five attacks. Each was sent {data.attack_trials} times to the real Domain B. <span className="font-mono text-xs text-faint">{data.formulas.attack}</span>
          </p>
          <p className="text-xs text-faint">{data.published_designs_note}</p>
        </div>
        <div className="mt-5 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="bg-raised text-left text-xs text-dim">
                <th className="px-4 py-3 font-semibold">Attack</th>
                <th className="px-3 py-3 font-semibold">Published designs</th>
                <th className="px-3 py-3 font-semibold text-accent">With our layer</th>
                <th className="px-3 py-3 font-semibold">Stopped because</th>
                <th className="px-3 py-3 font-semibold">Decided in (ms, p50 / p95)</th>
              </tr>
            </thead>
            <tbody>
              {data.attacks.map((x) => (
                <tr key={x.kind} className="border-t border-line align-top">
                  <td className="px-4 py-2.5">
                    <p className="font-semibold">{x.kind.replace('_', ' ')}</p>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-faint">{x.what}</p>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[13px]">
                    100% accepted <span className="text-[10px] text-faint">(by design)</span>
                  </td>
                  <td className={cn('bg-accent/5 px-3 py-2.5 font-mono text-[13px] tabular-nums', x.accepted_with_ours === 0 ? 'text-ok' : 'text-bad')}>
                    {x.accepted_with_ours} of {x.attempts} accepted ({f(x.asr_with_ours * 100, 0)}%)
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[12px]">{x.reason_codes.join(', ')}</td>
                  <td className="px-3 py-2.5 font-mono text-[13px] tabular-nums">
                    {f(x.decide_ms_p50)} / {f(x.decide_ms_p95)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  )
}
