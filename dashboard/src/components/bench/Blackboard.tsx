import { Layers, ShieldCheck, Terminal, TriangleAlert } from 'lucide-react'
import { useMemo } from 'react'
import { cn } from '../../lib/cn'
import { Badge } from '../../ui/Badge'
import { Panel } from '../../ui/Panel'

const rawRuns = import.meta.glob('../../../../benchmarks/results/research/blackboard_runs.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>
const rawAtt = import.meta.glob('../../../../benchmarks/results/research/blackboard_attacks.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const ARCH = ['sas', 'independent', 'decentralized', 'centralized', 'hybrid'] as const
type Arch = (typeof ARCH)[number]

interface Five {
  tasks: number
  successes: number
  success: number
  calls: number
  overhead_pct: number
  tokens: number
  message_density: number
  efficiency: number
}
interface PerN {
  agents: number
  tasks: number
  successes: number
  success: number
  success_wilson_lo: number
  success_wilson_hi: number
  calls: number
  overhead_pct: number | null
  tokens: number
  message_density: number
  efficiency: number | null
  memory_bytes: number
  retained_mean: number
  retained_max: number
  bound_bytes: number
  checker_rate: number
  vs: Record<string, { better: number; worse: number }>
}
interface Pred {
  id: string
  claim: string
  expected: string
  observed: string
  verdict: string
}
interface Runs {
  complete: boolean
  mock: boolean
  model: string
  tasks_paired: number
  tasks_requested: number
  stopped_because?: string
  labels: Record<Arch, string>
  params: { keep: number; sample_chars: number; window: number }
  per_n: Record<string, PerN>
  five: Record<Arch, Five> | null
  predictions?: Pred[]
}
interface AttRow {
  kind: string
  what: string
  legit: boolean
  attempts: number
  accepted_layer_alone: number
  accepted_with_gate: number
  reasons: string[]
}
interface Att {
  trials: number
  window: number
  attacks: AttRow[]
  note: string
  formula: string
}

function parse<T>(raw: Record<string, string>): T | null {
  const text = Object.values(raw)[0]
  if (!text) return null
  try {
    return JSON.parse(text) as T
  } catch {
    return null
  }
}

const f = (x: number | null | undefined, d = 1) => (x === null || x === undefined || !Number.isFinite(x) ? 'n/a' : x.toFixed(d))
const pct = (x: number) => `${f(x * 100, 0)}%`

export function Blackboard() {
  const runs = useMemo(() => parse<Runs>(rawRuns), [])
  const att = useMemo(() => parse<Att>(rawAtt), [])

  if (!runs || Object.keys(runs.per_n).length === 0)
    return (
      <Panel title="Blackboard + capability (candidate design)" icon={<Layers size={16} />}>
        <p className="mb-3 text-sm text-dim">
          This panel tests a candidate design from a team member's notes next to the five published designs, before anything in the FYP changes. Run it after the real-LLM run, from the backend folder:
        </p>
        <code className="block rounded-lg border border-line bg-raised px-3 py-2 font-mono text-sm">
          python -m app.benchmarks.research.run_blackboard --tasks 12 --difficulty 1 --steps-min 14 --steps-max 22 --agents 3 8 --budget-tokens 150000
        </code>
        <p className="mt-3 flex items-center gap-2 text-xs text-faint">
          <Terminal size={13} /> Add <span className="font-mono">--mock</span> for a free dry run.
        </p>
      </Panel>
    )

  const ns = Object.keys(runs.per_n).sort((a, b) => Number(a) - Number(b))
  type Col = { key: string; head: string; mine: boolean; five?: Five; bb?: PerN }
  const cols: Col[] = [
    ...(runs.five ? ARCH.map((a) => ({ key: a, head: runs.labels[a], mine: false, five: runs.five![a] })) : []),
    ...ns.map((n) => ({ key: `bb${n}`, head: `Blackboard + capability, ${n} agents`, mine: true, bb: runs.per_n[n] })),
  ]
  const rows: { label: string; hint: string; get: (c: Col) => string }[] = [
    {
      label: 'Success rate',
      hint: 'tasks with the exact right answer (95% range for the blackboard)',
      get: (c) => (c.bb ? `${pct(c.bb.success)}  (${pct(c.bb.success_wilson_lo)}-${pct(c.bb.success_wilson_hi)})` : c.five ? pct(c.five.success) : 'n/a'),
    },
    {
      label: 'Against the single agent',
      hint: 'tasks it solved that SAS did not / tasks SAS solved that it did not',
      get: (c) => (c.bb ? `${c.bb.vs.sas?.better ?? 'n/a'} better, ${c.bb.vs.sas?.worse ?? 'n/a'} worse` : 'n/a'),
    },
    { label: 'LLM calls per task', hint: 'real model calls', get: (c) => f(c.bb?.calls ?? c.five?.calls) },
    { label: 'Overhead O%', hint: '(calls - calls of SAS) / calls of SAS x 100', get: (c) => f(c.bb ? c.bb.overhead_pct : c.five?.overhead_pct, 0) },
    { label: 'Messages per call', hint: 'transfers / calls (a post to the board counts as one)', get: (c) => f(c.bb?.message_density ?? c.five?.message_density, 2) },
    { label: 'Efficiency Ec', hint: 'success / (calls relative to SAS)', get: (c) => f(c.bb ? c.bb.efficiency : c.five?.efficiency, 2) },
    { label: 'Tokens per task', hint: 'prompt + reply tokens reported by the API', get: (c) => f(c.bb?.tokens ?? c.five?.tokens, 0) },
    { label: 'Tasks that needed the checker', hint: 'the agents disagreed, so one more call settled it', get: (c) => (c.bb ? pct(c.bb.checker_rate) : 'n/a') },
    { label: 'Shared state kept at the end (bytes)', hint: 'mean / largest task. The five designs keep every agent’s full history, not measured per task', get: (c) => (c.bb ? `${f(c.bb.retained_mean, 0)} / ${f(c.bb.retained_max, 0)}` : 'n/a') },
    { label: 'Computed bound (bytes)', hint: 'worst case from the size limits alone, whatever the number of agents', get: (c) => (c.bb ? String(c.bb.bound_bytes) : 'n/a') },
  ]

  return (
    <div className="space-y-6">
      <Panel
        title="Blackboard + capability (candidate design)"
        icon={<Layers size={16} />}
        aside={runs.mock ? <Badge tone="warn">dry run, not a real model</Badge> : <Badge tone="ok">{runs.model}</Badge>}
      >
        {runs.mock && (
          <p className="mb-4 flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
            <TriangleAlert size={15} className="mt-0.5 shrink-0" />
            These numbers come from a fake model used to check the code. Do not use them in the report.
          </p>
        )}
        <div className="space-y-3 text-sm leading-relaxed text-dim">
          <p>
            A sixth design, from a team member’s architecture notes. It is not in Kim et al. Agents do not talk to each other. They post to one shared board that has a size limit, a fixed merge rule, and a gate that refuses repeated or out-of-date updates.
            If every agent posts the same answer the task is done. If not, one checker reads the board and settles it.
          </p>
          <p className="text-xs text-faint">
            Our choices where the notes leave it open: the board keeps {runs.params.keep} different answers, {runs.params.sample_chars} characters of working for each, and remembers the last {runs.params.window} update ids. Same {runs.tasks_paired} tasks
            as the five designs. {runs.complete ? 'Finished.' : `Partial: ${runs.tasks_paired} of ${runs.tasks_requested} tasks.`}
          </p>
          {runs.stopped_because && <p className="text-xs text-warn">Stopped early: {runs.stopped_because}. Run the same command again to continue.</p>}
        </div>
        <div className="mt-5 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[1000px] text-sm">
            <thead>
              <tr className="bg-raised text-left text-xs text-dim">
                <th className="sticky left-0 z-10 min-w-[230px] bg-raised px-4 py-3 font-semibold">Attribute</th>
                {cols.map((c) => (
                  <th key={c.key} className={cn('px-3 py-3 font-semibold', c.mine && 'text-accent')}>
                    {c.head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-t border-line align-top">
                  <td className="sticky left-0 z-10 bg-panel px-4 py-2.5">
                    <p className="font-semibold">{r.label}</p>
                    <p className="mt-0.5 text-[10.5px] leading-snug text-faint">{r.hint}</p>
                  </td>
                  {cols.map((c) => (
                    <td key={c.key} className={cn('px-3 py-2.5 font-mono text-[13px] tabular-nums', c.mine && 'bg-accent/5')}>
                      {r.get(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-faint">
          With {runs.tasks_paired} tasks the success ranges are wide. Two designs whose ranges overlap are not shown to differ. The notes assume the shared state stays the same size for any number of agents. Here it is bounded by the limits, and it still grows a little
          with more agents because more of them disagree, up to that bound.
        </p>
      </Panel>

      {runs.predictions && (
        <Panel title="Predictions written before the run" icon={<ShieldCheck size={16} />}>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="bg-raised text-left text-xs text-dim">
                  <th className="px-4 py-3 font-semibold">Prediction</th>
                  <th className="px-3 py-3 font-semibold">What was measured</th>
                  <th className="px-3 py-3 font-semibold">Result</th>
                </tr>
              </thead>
              <tbody>
                {runs.predictions.map((p) => (
                  <tr key={p.id} className="border-t border-line align-top">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold">
                        {p.id}. {p.claim}
                      </p>
                      <p className="mt-0.5 text-[10.5px] text-faint">{p.expected}</p>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[12px]">{p.observed}</td>
                    <td className={cn('px-3 py-2.5 font-mono text-[13px]', p.verdict === 'held' ? 'text-ok' : p.verdict === 'did not hold' ? 'text-bad' : 'text-warn')}>{p.verdict}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {att ? (
        <Panel title="Replay and stale updates" icon={<ShieldCheck size={16} />}>
          <div className="space-y-3 text-sm leading-relaxed text-dim">
            <p>
              A valid token is not enough to stop an agent that sends an old message again, or a message made for an earlier state. Each attack was sent {att.trials} times. <span className="font-mono text-xs text-faint">{att.formula}</span>
            </p>
            <p className="text-xs text-faint">{att.note}</p>
          </div>
          <div className="mt-5 overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="bg-raised text-left text-xs text-dim">
                  <th className="px-4 py-3 font-semibold">Case</th>
                  <th className="px-3 py-3 font-semibold">Token layer alone (real Domain B)</th>
                  <th className="px-3 py-3 font-semibold text-accent">Token layer + gate</th>
                  <th className="px-3 py-3 font-semibold">Gate reason</th>
                </tr>
              </thead>
              <tbody>
                {att.attacks.map((x) => (
                  <tr key={x.kind} className="border-t border-line align-top">
                    <td className="px-4 py-2.5">
                      <p className="font-semibold">{x.kind.replace('_', ' ')}</p>
                      <p className="mt-0.5 text-[10.5px] leading-snug text-faint">{x.what}</p>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[13px] tabular-nums">
                      {x.accepted_layer_alone} of {x.attempts} accepted
                    </td>
                    <td className="bg-accent/5 px-3 py-2.5 font-mono text-[13px] tabular-nums">
                      {x.accepted_with_gate} of {x.attempts} accepted
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[12px]">{x.reasons.join(', ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      ) : (
        <Panel title="Replay and stale updates" icon={<ShieldCheck size={16} />}>
          <p className="mb-3 text-sm text-dim">Needs both backends running. From the backend folder:</p>
          <code className="block rounded-lg border border-line bg-raised px-3 py-2 font-mono text-sm">python -m app.benchmarks.research.blackboard_attacks</code>
        </Panel>
      )}
    </div>
  )
}
