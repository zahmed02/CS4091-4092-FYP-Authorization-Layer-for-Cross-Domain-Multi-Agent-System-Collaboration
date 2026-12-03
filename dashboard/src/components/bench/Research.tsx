import { BookOpen, ChevronDown, FlaskConical, Scale, Terminal } from 'lucide-react'
import { Fragment, useMemo, useState } from 'react'
import { BENCH, CHECKS, THR_SETUP } from '../../lib/benchData'
import { cn } from '../../lib/cn'
import { Badge } from '../../ui/Badge'
import { Panel } from '../../ui/Panel'

const raw = import.meta.glob('../../../../benchmarks/results/research/comparison.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

interface Cell {
  display: string
  value: number | null
  source: 'measured' | 'derived' | 'design' | 'simulated' | 'none'
  note?: string
}
interface Row {
  group: string
  id: string
  attribute: string
  formula: string
  unit: string
  better: 'low' | 'high' | 'none'
  values: Record<string, Cell>
}
interface Method {
  id: string
  label: string
  kind: 'measured' | 'simulated'
}
interface Validation {
  metric: string
  digits: number
  paper: Record<string, number>
  ours: Record<string, number>
}
interface Data {
  generated_utc: string
  params: Record<string, number>
  methods: Method[]
  rows: Row[]
  verifier_sensitivity: { judge_recall: number; sas: number; centralized: number; hybrid: number }[]
  validation: Validation[]
  validation_source: string
  validation_power_law: { paper: { a: number; b: number; r2: number }; ours: { a: number; b: number; r2: number } }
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

const SOURCE: Record<Cell['source'], { label: string; tone: 'ok' | 'accent' | 'warn' | 'neutral' }> = {
  measured: { label: 'measured', tone: 'ok' },
  derived: { label: 'derived from measured', tone: 'ok' },
  design: { label: 'by design', tone: 'neutral' },
  simulated: { label: 'run here', tone: 'accent' },
  none: { label: 'not applicable', tone: 'neutral' },
}

const ASSUMPTIONS: [string, string][] = [
  ['step_accuracy', 'Chance that one reasoning step is right'],
  ['steps_min', 'Fewest steps a task needs'],
  ['steps_max', 'Most steps a task needs'],
  ['judge_recall', 'Orchestrator spots a wrong answer'],
  ['judge_false_alarm', 'Orchestrator doubts a right answer'],
  ['persuade', 'A wrong agent adopts a right majority'],
  ['mislead', 'A right agent adopts a wrong majority'],
]
const FROM_PAPER: [string, string][] = [
  ['n', 'Agents (paper: 3)'],
  ['iters_per_round', 'Iterations per agent per round, k (paper: 3)'],
  ['sas_max_iters', 'Single agent iteration limit (paper: 10)'],
  ['orch_rounds', 'Orchestrator rounds, r (paper: at most 5)'],
  ['debate_rounds', 'Debate rounds, d (paper: 3)'],
  ['peer_rounds', 'Peer rounds, p (hybrid)'],
  ['tasks', 'Simulated tasks per architecture'],
]

const PAPERS: { ref: string; what: string; reported: string; relation: string }[] = [
  {
    ref: 'Kim et al., Towards a Science of Scaling Agent Systems (arXiv:2512.08296, Nature Machine Intelligence 2026)',
    what: 'Five architectures on six benchmarks, 260 configurations. Defines overhead, message density, redundancy, efficiency and error amplification.',
    reported: 'Overhead from 58% to 515% of a single agent. Independent agents amplify errors 17.2 times, central checking only 4.4 times. Picks the best architecture for 87% of held-out tasks.',
    relation: 'Our base paper. It measures the cost of splitting reasoning work. We measure the cost of authorizing that work, with the same overhead formula.',
  },
  {
    ref: 'Sander et al., Scaling LLM-Driven Multi-Agent Systems (arXiv:2607.27942)',
    what: 'Four design principles and a reference architecture, tested at four complexity levels on terminal engineering tasks with two models.',
    reported: 'Accuracy rises with roughly linear cost growth, but only above a minimum model capability, then falls at high complexity.',
    relation: 'Supports a design where cost grows in a straight line. Our request count grows linearly with agents.',
  },
  {
    ref: 'Venkatesh and Cui, Do Agent Societies Develop Intellectual Elites? (arXiv:2604.02674)',
    what: 'Over 1.5 million interactions. Coordination concentrates in a few agents and extreme events become more frequent as systems grow.',
    reported: 'An integration bottleneck: coordination expands with size, consolidation does not. Their DTI method adds integration where it is lacking.',
    relation: 'Shows that central points become bottlenecks. Our domains keep no per-agent record, so authorization has no such point.',
  },
  {
    ref: 'Li et al., RAPS: Reputation-Aware Publish-Subscribe (arXiv:2602.08009)',
    what: 'Agents exchange messages by declared intent, with a Bayesian reputation watchdog that isolates malicious peers. No central authority.',
    reported: 'Tested on five benchmarks for adaptivity, scalability and robustness.',
    relation: 'Closest on trust. Reputation is learned after a peer misbehaves. Our trust is a signature checked before the first action. The two could be combined.',
  },
  {
    ref: 'Wang et al., MetaGen (arXiv:2601.19290)',
    what: 'Rewrites agent roles and the collaboration graph while a task runs, aiming for lower inference cost.',
    reported: 'About 1.2 million tokens in total, against 8.5 million to 22 million for other topology methods (GPT-4).',
    relation: 'Cost is counted in tokens. Our checks use zero language model tokens.',
  },
]

/** The throughput sentence, worded from the result files so it never disagrees with the cards. */
function throughputLine(): { head: string; body: string } {
  const t = CHECKS.throughput
  const one = BENCH.main.summary?.checks.throughput?.worst_drop_pct
  if (!t) return { head: 'Throughput is not measured yet.', body: 'Run the benchmarks to fill it in.' }
  const oneWorker = one === undefined || THR_SETUP.id === 'main' ? '' : ` With one worker it falls ${one.toFixed(1)}%.`
  return t.pass
    ? { head: 'The throughput target is met.', body: `Worst drop beyond 100 agents is ${t.worst_drop_pct.toFixed(1)}%, against a limit of 20%, with ${THR_SETUP.short} of Domain B on one machine.${oneWorker} Kim et al. also see work grow faster than the number of agents, so a drop at a single worker is expected.` }
    : { head: 'One target is not met.', body: `Throughput falls ${t.worst_drop_pct.toFixed(1)}% beyond 100 agents, against a limit of 20%, with ${THR_SETUP.short} of Domain B on one machine. Kim et al. also see work grow faster than the number of agents, so a drop is expected. We report the miss and its limits.` }
}

function fmt(x: number, d: number) {
  return Number.isFinite(x) ? x.toFixed(d) : 'n/a'
}

export function Research() {
  const data = useMemo(() => load(), [])
  const [showParams, setShowParams] = useState(false)
  const [showCheck, setShowCheck] = useState(false)

  if (!data)
    return (
      <Panel title="Comparison with published architectures" icon={<Scale size={16} />}>
        <p className="mb-3 text-sm text-dim">No comparison file yet. Run this once from the backend folder, after the main benchmarks:</p>
        <code className="rounded-lg border border-line bg-raised px-3 py-2 font-mono text-sm">python -m app.benchmarks.research.compare</code>
      </Panel>
    )

  const groups = [...new Set(data.rows.map((r) => r.group))]
  const theirs = data.methods.filter((m) => m.id !== 'ours')

  return (
    <div className="space-y-6">
      <Panel title="Comparison with published architectures" icon={<Scale size={16} />}>
        <div className="space-y-3 text-sm leading-relaxed text-dim">
          <p>
            Each column is a design. The five on the right are the architectures of Kim et al. (2025). They are <b className="text-fg">run here as code</b>, and every value is counted from that run. The left column is
            this project, read from the real benchmark files. Nothing in the table is typed in.
          </p>
          <p>
            Read it carefully: Kim et al. measure what it costs to <b className="text-fg">split reasoning work</b> between agents. This project measures what it costs to <b className="text-fg">decide who may act</b>. The two share
            a formula for overhead, so those rows can sit side by side. They are not the same job, and the rows that only make sense for reasoning (success, redundancy, error amplification) say so.
          </p>
        </div>

        <div className="mt-5 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[980px] text-sm">
            <thead>
              <tr className="bg-raised text-left text-xs text-dim">
                <th className="sticky left-0 z-10 min-w-[220px] bg-raised px-4 py-3 font-semibold">Attribute</th>
                {data.methods.map((m) => (
                  <th key={m.id} className={cn('px-3 py-3 font-semibold', m.id === 'ours' && 'text-accent')}>
                    <span className="block">{m.label}</span>
                    <span className="mt-1 block text-[10px] font-normal text-faint">{m.kind === 'measured' ? 'measured on this machine' : 'architecture run here'}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <Fragment key={g}>
                  <tr className="border-t border-line bg-panel">
                    <td colSpan={data.methods.length + 1} className="sticky left-0 px-4 py-2 text-xs font-bold text-accent">
                      {g}
                    </td>
                  </tr>
                  {data.rows
                    .filter((r) => r.group === g)
                    .map((r) => {
                      const nums = Object.values(r.values)
                        .filter((c) => c.value !== null && c.source !== 'none')
                        .map((c) => c.value as number)
                      const best = r.better !== 'none' && nums.length > 1 ? (r.better === 'low' ? Math.min(...nums) : Math.max(...nums)) : null
                      return (
                        <tr key={r.id} className="border-t border-line align-top">
                          <td className="sticky left-0 z-10 bg-panel px-4 py-2.5">
                            <p className="font-semibold">
                              {r.attribute}
                              {r.unit && <span className="ml-1 text-xs font-normal text-faint">({r.unit})</span>}
                            </p>
                            {r.formula && <p className="mt-0.5 font-mono text-[10.5px] leading-snug text-faint">{r.formula}</p>}
                          </td>
                          {data.methods.map((m) => {
                            const c = r.values[m.id]
                            const isBest = best !== null && c.value === best && c.source !== 'none'
                            return (
                              <td key={m.id} className={cn('px-3 py-2.5', m.id === 'ours' && 'bg-accent/5')} title={c.note}>
                                <span className={cn('font-mono text-[13px] tabular-nums', c.source === 'none' ? 'text-faint' : 'text-fg', isBest && 'font-bold text-ok')}>{c.display}</span>
                                {c.source !== 'none' && c.source !== 'simulated' && (
                                  <span className="ml-1.5 align-middle">
                                    <Badge tone={SOURCE[c.source].tone} className="!px-1.5 !py-0 !text-[9.5px]">
                                      {SOURCE[c.source].label}
                                    </Badge>
                                  </span>
                                )}
                                {c.note && <span className="mt-1 block text-[10.5px] leading-snug text-faint">{c.note}</span>}
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-faint">
          Green marks the best value in a row across the columns that have a number. Generated {data.generated_utc.slice(0, 10)}. A value marked "by design" is a property counted from how the system works, not a timing.
        </p>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-2">
        <Panel title="Where our four targets came from" icon={<FlaskConical size={16} />}>
          <ul className="space-y-2.5 text-sm leading-relaxed text-dim">
            <li>
              <b className="text-fg">Chosen by the team, not taken from a paper.</b> Memory within 5%, join P95 under 100 ms, verification at most 15% and throughput drop under 20% are engineering limits we set in the proposal. No published formula gives them.
            </li>
            <li>
              <b className="text-fg">Measured against a baseline we built.</b> Memory is compared with a per-agent registry model (the design we avoid), measured with the Python memory tracer.
            </li>
            <li>
              <b className="text-fg">The published way to measure overhead is Kim et al.'s O%.</b> It is a ratio to a baseline without the feature. The overhead row above applies that same ratio to our checks, so our 15% rule is now checked against a published definition.
            </li>
            <li>
              <b className="text-fg">{throughputLine().head}</b> {throughputLine().body}
            </li>
          </ul>
        </Panel>

        <Panel title="Where ours differs from the published designs" icon={<BookOpen size={16} />}>
          <ul className="space-y-2.5 text-sm leading-relaxed text-dim">
            <li>
              <b className="text-fg">State travels with the agent.</b> In all five designs the coordinator stores each agent's history, so memory grows with agents and rounds. Here the signed token carries the facts and the domain stores nothing per agent.
            </li>
            <li>
              <b className="text-fg">No model call to decide trust.</b> Orchestrated designs spend language model calls to direct and check agents. The seven checks are plain code and use no tokens.
            </li>
            <li>
              <b className="text-fg">Security is a first-class property.</b> None of the five designs says who may act, how to cancel a permission early, or what to do if the checker is down. This layer does.
            </li>
            <li>
              <b className="text-fg">A published formula, applied to a new cost.</b> O% from Kim et al. is used on authorization time instead of reasoning turns.
            </li>
            <li>
              <b className="text-fg">Honest limit.</b> The five designs are run with a stand-in for the model, so success values are not the authors' results. Our timing values come from the real servers.
            </li>
          </ul>
        </Panel>
      </div>

      <Panel
        title="How the published designs are run here"
        icon={<Terminal size={16} />}
        aside={
          <button type="button" onClick={() => setShowParams((v) => !v)} className="flex items-center gap-1 text-xs text-dim hover:text-fg">
            {showParams ? 'Hide' : 'Show'} settings <ChevronDown size={14} className={cn('transition', showParams && 'rotate-180')} />
          </button>
        }
      >
        <p className="text-sm leading-relaxed text-dim">
          The code follows the protocols in Kim et al. (Section 3.1 and Appendix E.2). A task needs several reasoning steps. Each step is right with a fixed chance. Independent agents work alone and one answer is picked with no check. Decentralized agents debate for
          d rounds and vote. The centralized orchestrator reviews and sends back wrong work for up to r rounds. The hybrid adds peer exchange. All five see the same tasks. Calls, messages, depth, memory and tokens are counted while this happens, and the paper's formulas turn them into the metrics.
        </p>
        {showParams && (
          <div className="mt-4 grid gap-6 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-bold text-fg">Taken from the paper</p>
              <dl className="space-y-1 text-sm">
                {FROM_PAPER.map(([k, label]) => (
                  <div key={k} className="flex justify-between gap-3 border-b border-line/60 py-1">
                    <dt className="text-dim">{label}</dt>
                    <dd className="font-mono">{data.params[k]}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div>
              <p className="mb-2 text-xs font-bold text-fg">Our assumptions (a real model could differ)</p>
              <dl className="space-y-1 text-sm">
                {ASSUMPTIONS.map(([k, label]) => (
                  <div key={k} className="flex justify-between gap-3 border-b border-line/60 py-1">
                    <dt className="text-dim">{label}</dt>
                    <dd className="font-mono">{data.params[k]}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        )}
        <div className="mt-5">
          <p className="mb-2 text-xs font-bold text-fg">Success depends on how good the review is</p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-sm">
              <thead>
                <tr className="text-left text-xs text-dim">
                  <th className="pb-2 pr-4 font-semibold">Orchestrator spots a wrong answer</th>
                  <th className="pb-2 pr-4 font-semibold">Single agent</th>
                  <th className="pb-2 pr-4 font-semibold">Centralized</th>
                  <th className="pb-2 font-semibold">Hybrid</th>
                </tr>
              </thead>
              <tbody>
                {data.verifier_sensitivity.map((s) => (
                  <tr key={s.judge_recall} className="border-t border-line font-mono tabular-nums">
                    <td className="py-2 pr-4">{Math.round(s.judge_recall * 100)}% of the time</td>
                    <td className="py-2 pr-4">{fmt(s.sas, 3)}</td>
                    <td className={cn('py-2 pr-4', s.centralized < s.sas ? 'text-bad' : 'text-ok')}>{fmt(s.centralized, 3)}</td>
                    <td className={cn('py-2', s.hybrid < s.sas ? 'text-bad' : 'text-ok')}>{fmt(s.hybrid, 3)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-faint">With no useful review the orchestrated design does worse than one agent. This is the same effect Kim et al. describe: coordination only pays when it catches errors.</p>
        </div>
      </Panel>

      <Panel
        title="Check against the paper"
        icon={<Scale size={16} />}
        aside={
          <button type="button" onClick={() => setShowCheck((v) => !v)} className="flex items-center gap-1 text-xs text-dim hover:text-fg">
            {showCheck ? 'Hide' : 'Show'} <ChevronDown size={14} className={cn('transition', showCheck && 'rotate-180')} />
          </button>
        }
      >
        <p className="text-sm leading-relaxed text-dim">
          This is a check on our code, not part of the comparison. Published values (shown as the first number) are only used here, to see how close the re-implementation is. The second number is what our run produced.
        </p>
        {showCheck && (
          <div className="mt-4 space-y-5">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="text-left text-xs text-dim">
                    <th className="pb-2 pr-4 font-semibold">Metric</th>
                    {theirs.map((m) => (
                      <th key={m.id} className="pb-2 pr-4 font-semibold">
                        {m.label.replace(' MAS', '')}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.validation.map((v) => (
                    <tr key={v.metric} className="border-t border-line font-mono tabular-nums">
                      <td className="py-2 pr-4 font-sans font-semibold">{v.metric}</td>
                      {theirs.map((m) => (
                        <td key={m.id} className="py-2 pr-4">
                          <span className="text-dim">{fmt(v.paper[m.id], v.digits)}</span> <span className="text-faint">to</span> {fmt(v.ours[m.id], v.digits)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="space-y-1.5 text-sm text-dim">
              <li>
                <b className="text-fg">Close:</b> the order of cost is the same. More coordination means more calls, more messages and more overhead, with the hybrid the most expensive.
              </li>
              <li>
                <b className="text-fg">Different:</b> success and efficiency. The authors used real models whose context and budget limits hurt multi-agent runs. Our stand-in has no such limit, so orchestrated success is higher.
              </li>
              <li>
                <b className="text-fg">Different:</b> growth with agents. The paper fits work ∝ (n + 0.5)^{fmt(data.validation_power_law.paper.b, 3)}. Ours fits ^{fmt(data.validation_power_law.ours.b, 2)}, a straighter line, again because real models add context cost.
              </li>
            </ul>
            <p className="text-xs text-faint">Source of the published numbers: {data.validation_source}</p>
          </div>
        )}
      </Panel>

      <Panel title="Closest papers in the literature" icon={<BookOpen size={16} />}>
        <p className="mb-4 text-sm text-dim">Found by following the citation graph around Kim et al. The numbers in the third column are what each paper reports about itself.</p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="text-left text-xs text-dim">
                <th className="pb-2 pr-4 font-semibold">Paper</th>
                <th className="pb-2 pr-4 font-semibold">What it does</th>
                <th className="pb-2 pr-4 font-semibold">What it reports</th>
                <th className="pb-2 font-semibold">How ours relates</th>
              </tr>
            </thead>
            <tbody>
              {PAPERS.map((p) => (
                <tr key={p.ref} className="border-t border-line align-top leading-relaxed">
                  <td className="py-3 pr-4 font-semibold">{p.ref}</td>
                  <td className="py-3 pr-4 text-dim">{p.what}</td>
                  <td className="py-3 pr-4 text-dim">{p.reported}</td>
                  <td className="py-3 text-dim">{p.relation}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-4 text-xs text-faint">Regenerate the comparison after a new benchmark run: python -m app.benchmarks.research.compare</p>
      </Panel>
    </div>
  )
}
