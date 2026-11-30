import { Bot, Terminal, TriangleAlert } from 'lucide-react'
import { useMemo } from 'react'
import { cn } from '../../lib/cn'
import { Badge } from '../../ui/Badge'
import { Panel } from '../../ui/Panel'

const raw = import.meta.glob('../../../../benchmarks/results/research/llm_runs.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

const ARCH = ['sas', 'independent', 'decentralized', 'centralized', 'hybrid'] as const
type Arch = (typeof ARCH)[number]

interface Sum {
  tasks: number
  success: number
  successes: number
  success_wilson_lo: number
  success_wilson_hi: number
  turns: number
  overhead_pct: number
  messages: number
  message_density: number
  redundancy: number
  efficiency: number
  error_amp_task: number
  error_amp_trace: number
  tokens: number
  success_per_million_tokens: number
  depth_critical_path: number
  memory_bytes: number
}
interface Data {
  generated_utc: string
  complete: boolean
  tasks_done: number
  tasks_requested: number
  mock: boolean
  model: string
  seed: number
  steps_min: number
  steps_max: number
  task_kind: string
  stopped_because?: string
  labels: Record<Arch, string>
  params: Record<string, number>
  spent: { fresh_calls: number; replayed_calls: number; tokens_this_session: number; wall_seconds: number }
  summary?: Record<Arch, Sum>
  per_task?: Record<string, unknown>[]
  simulated?: Record<Arch, Sum>
  simulated_tasks?: number
  paper: { turns: Record<Arch, number>; overhead_pct: Record<Arch, number>; success: Record<Arch, number>; efficiency: Record<Arch, number> }
  paper_source: string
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

export function RealRun() {
  const data = useMemo(() => load(), [])

  if (!data || !data.summary)
    return (
      <Panel title="Real LLM run of the five designs" icon={<Bot size={16} />}>
        <p className="mb-3 text-sm text-dim">
          The table above runs the five designs with a stand-in model. This panel shows the same five designs run with a real model (Groq, the same one the FYP agents use). No real run has been saved yet. From the backend folder:
        </p>
        <code className="block rounded-lg border border-line bg-raised px-3 py-2 font-mono text-sm">python -m app.benchmarks.research.run_llm --tasks 30</code>
        <p className="mt-3 flex items-center gap-2 text-xs text-faint">
          <Terminal size={13} /> Add <span className="font-mono">--mock</span> for a free dry run with no key. A stopped run continues from its call log when you run the same command again.
        </p>
      </Panel>
    )

  const S = data.summary
  const sim = data.simulated
  const rows: { label: string; hint: string; get: (a: Arch) => string; low?: boolean }[] = [
    { label: 'Success rate', hint: 'tasks with the exact right answer, with the 95% range (Wilson)', get: (a) => `${f(S[a].success * 100, 0)}%  (${f(S[a].success_wilson_lo * 100, 0)}-${f(S[a].success_wilson_hi * 100, 0)})` },
    {
      label: 'Against the single agent',
      hint: 'tasks it solved that SAS did not / tasks SAS solved that it did not',
      get: (a) => {
        if (a === 'sas' || !data.per_task) return 'n/a'
        const ok = (t: Record<string, unknown>, k: Arch) => (t[k] as { correct: boolean }).correct
        const better = data.per_task.filter((t) => ok(t, a) && !ok(t, 'sas')).length
        const worse = data.per_task.filter((t) => !ok(t, a) && ok(t, 'sas')).length
        return `${better} better, ${worse} worse`
      },
    },
    { label: 'LLM calls per task', hint: 'real model calls', get: (a) => f(S[a].turns), low: true },
    { label: 'Overhead O%', hint: '(calls - calls of SAS) / calls of SAS x 100', get: (a) => f(S[a].overhead_pct, 0), low: true },
    { label: 'Messages per call', hint: 'agent to agent transfers / calls', get: (a) => f(S[a].message_density, 2) },
    { label: 'Redundancy', hint: 'similarity of the workers’ replies', get: (a) => f(S[a].redundancy, 2) },
    { label: 'Efficiency Ec', hint: 'success / (calls relative to SAS)', get: (a) => f(S[a].efficiency, 2) },
    { label: 'Error amplification (task)', hint: '(1 - S of design) / (1 - S of SAS)', get: (a) => f(S[a].error_amp_task, 2), low: true },
    { label: 'Tokens per task', hint: 'prompt + reply tokens reported by the API', get: (a) => f(S[a].tokens, 0), low: true },
    { label: 'Success per million tokens', hint: 'success / tokens x 1e6', get: (a) => f(S[a].success_per_million_tokens, 0) },
    { label: 'Critical path', hint: 'calls that must happen one after another', get: (a) => f(S[a].depth_critical_path), low: true },
  ]

  return (
    <div className="space-y-6">
      <Panel
        title="Real LLM run of the five designs"
        icon={<Bot size={16} />}
        aside={data.mock ? <Badge tone="warn">dry run, not a real model</Badge> : <Badge tone="ok">{data.model}</Badge>}
      >
        {data.mock && (
          <p className="mb-4 flex items-start gap-2 rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-sm text-warn">
            <TriangleAlert size={15} className="mt-0.5 shrink-0" />
            These numbers come from a fake model used to check the code. Do not use them in the report. Run without <span className="font-mono">--mock</span> for real values.
          </p>
        )}
        <div className="space-y-3 text-sm leading-relaxed text-dim">
          <p>
            Same five designs, same protocols, but every reasoning turn is now a <b className="text-fg">real model call</b>, and a task counts as solved only when the final answer matches the known answer. Calls, tokens and messages are
            counted while it runs. All five designs get the same {data.tasks_done} tasks.
          </p>
          <p className="text-xs text-faint">
            Tasks: {data.task_kind} ({data.steps_min} to {data.steps_max} steps). Settings: {data.params.n} agents, {data.params.k} calls per agent per round, {data.params.orch_rounds} orchestrator rounds, {data.params.debate_rounds} debate rounds.
            {' '}
            {data.complete ? 'Finished' : `Partial: ${data.tasks_done} of ${data.tasks_requested} tasks`}. This session used {data.spent.fresh_calls} new calls ({data.spent.tokens_this_session.toLocaleString()} tokens), replayed {data.spent.replayed_calls} from the call log, in {data.spent.wall_seconds} s.
          </p>
          {data.stopped_because && <p className="text-xs text-warn">Stopped early: {data.stopped_because}. Run the same command again to continue.</p>}
        </div>

        <div className="mt-5 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="bg-raised text-left text-xs text-dim">
                <th className="sticky left-0 z-10 min-w-[220px] bg-raised px-4 py-3 font-semibold">Attribute</th>
                {ARCH.map((a) => (
                  <th key={a} className="px-3 py-3 font-semibold">
                    {data.labels[a]}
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
                  {ARCH.map((a) => (
                    <td key={a} className="px-3 py-2.5 font-mono text-[13px] tabular-nums">
                      {r.get(a)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-faint">
          With {data.tasks_done} tasks the success range is wide: two designs whose ranges overlap are not shown to differ. Raise <span className="font-mono">--tasks</span> to tighten it.
        </p>
      </Panel>

      {sim && (
        <Panel title="Real model, stand-in model and the paper" icon={<Bot size={16} />}>
          <p className="mb-4 text-sm leading-relaxed text-dim">
            This is the check the supervisor asked for. For each design, the value from the real run is placed next to the stand-in run and the published value. Where the real run lands closer to the paper than the stand-in did, the stand-in was the
            weak part.
          </p>
          {(
            [
              ['Success rate (%)', (a: Arch) => S[a].success * 100, (a: Arch) => sim[a].success * 100, (a: Arch) => data.paper.success[a] * 100, 0],
              ['LLM calls per task', (a: Arch) => S[a].turns, (a: Arch) => sim[a].turns, (a: Arch) => data.paper.turns[a], 1],
              ['Overhead O% (%)', (a: Arch) => S[a].overhead_pct, (a: Arch) => sim[a].overhead_pct, (a: Arch) => data.paper.overhead_pct[a], 0],
            ] as [string, (a: Arch) => number, (a: Arch) => number, (a: Arch) => number, number][]
          ).map(([title, real, stand, paper, d]) => (
            <div key={title} className="mb-5 overflow-x-auto rounded-xl border border-line last:mb-0">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="bg-raised text-left text-xs text-dim">
                    <th className="px-4 py-2.5 font-semibold">{title}</th>
                    {ARCH.map((a) => (
                      <th key={a} className="px-3 py-2.5 font-semibold">
                        {data.labels[a]}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      ['Real model (this run)', real, true],
                      [`Stand-in model (${sim.sas.tasks} tasks)`, stand, false],
                      ['Paper (Kim et al.)', paper, false],
                    ] as [string, (a: Arch) => number, boolean][]
                  ).map(([name, get, strong]) => (
                    <tr key={name} className="border-t border-line">
                      <td className={cn('px-4 py-2', strong && 'font-semibold')}>{name}</td>
                      {ARCH.map((a) => (
                        <td key={a} className={cn('px-3 py-2 font-mono text-[13px] tabular-nums', strong ? 'text-fg' : 'text-dim')}>
                          {f(get(a), d)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
          <p className="text-xs leading-relaxed text-faint">{data.paper_source}</p>
        </Panel>
      )}
    </div>
  )
}
