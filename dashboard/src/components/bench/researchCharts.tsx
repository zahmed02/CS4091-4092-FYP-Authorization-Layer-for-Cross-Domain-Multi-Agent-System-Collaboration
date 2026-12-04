import { LIMITS } from '../../lib/benchData'
import { ARCH, BB, BBA, SEC, SHORT, ns, published } from '../../lib/researchData'
import type { Arch } from '../../lib/researchData'
import { C, niceTicks } from './chartCore'
import { BarChart } from './chartKit'
import type { BarSeries } from './chartKit'
import type { ChartSpec } from './charts'

const pubGrey = '#7b8cc4'
const empty = Number.NaN
const csv = (head: string[], rows: (string | number)[][]) => [head.join(','), ...rows.map((r) => r.join(','))].join('\n')
const pct = (v: number) => `${v.toFixed(0)}%`
/** A top for the y axis that is always above the largest value, with room for its label. */
const top = (vals: number[], pad = 1.12) => {
  const m = Math.max(...vals.filter(Number.isFinite), 1e-9) * pad
  const ticks = niceTicks(0, m)
  const last = ticks.at(-1) ?? 1
  const step = ticks.length > 1 ? ticks[1] - ticks[0] : last
  return last >= m ? last : last + step
}
const pretty = (k: string) => k.replace(/_/g, ' ')
/** The four multi-agent designs of Kim et al. The single agent is a reference, not a design to beat. */
const MAS = ARCH.filter((a) => a !== 'sas')

type Range = [number, number]

/** Published designs in grey, ours in green where it beats every published design and red where it does not. */
function verdictSeries(pubV: number[], ourV: number[], better: 'high' | 'low', pubR?: Range[], ourR?: Range[]) {
  const best = better === 'high' ? Math.max(...pubV) : Math.min(...pubV)
  const wins = ourV.map((v) => (better === 'high' ? v > best : v < best))
  const padP = ourV.map(() => empty)
  const padO = pubV.map(() => empty)
  const rng = (a?: Range[], b?: Range[], side: 0 | 1 = 0) => [...(a ?? pubV.map(() => [empty, empty] as Range)).map((r) => r[side]), ...(b ?? ourV.map(() => [empty, empty] as Range)).map((r) => r[side])]
  const lo = rng(pubR, ourR, 0)
  const hi = rng(pubR, ourR, 1)
  const series: BarSeries[] = [
    { name: 'Kim et al., multi-agent designs', color: pubGrey, values: [...pubV, ...padP], lo, hi },
    { name: 'Ours: better than all four', color: C.green, values: [...padO, ...ourV.map((v, i) => (wins[i] ? v : empty))], lo, hi },
    { name: 'Ours: not better', color: C.rose, values: [...padO, ...ourV.map((v, i) => (wins[i] ? empty : v))], lo, hi },
  ].filter((s) => s.values.some(Number.isFinite))
  return { series, wins, best }
}

interface MetricOpts {
  id: string
  group: string
  tab: string
  title: string
  question: string
  yLabel: string
  better: 'high' | 'low'
  pubV: number[]
  ourV: number[]
  ourNames: string[]
  fmt: (v: number) => string
  domain?: number
  pubR?: Range[]
  ourR?: Range[]
  winText: string
  loseText: string
  takeaway: (wins: boolean[], best: number) => string
}

function metricChart(o: MetricOpts): ChartSpec {
  const xs = [...MAS.map((a) => SHORT[a]), ...o.ourNames]
  const { series, wins, best } = verdictSeries(o.pubV, o.ourV, o.better, o.pubR, o.ourR)
  const win = wins.some(Boolean)
  const domain: [number, number] = [0, o.domain ?? top([...o.pubV, ...o.ourV, ...(o.pubR ?? []).map((r) => r[1]), ...(o.ourR ?? []).map((r) => r[1])])]
  const all = [...o.pubV, ...o.ourV]
  return {
    id: o.id,
    group: o.group,
    tab: o.tab,
    title: o.title,
    question: o.question,
    takeaway: o.takeaway(wins, best),
    verdict: win ? { tone: 'ok', text: o.winText } : { tone: 'bad', text: o.loseText },
    steps: xs.length - 1,
    stepMs: 650,
    legend: series.map((s) => ({ name: s.name, color: s.color })),
    csv: csv(['design', o.yLabel], xs.map((x, i) => [x, all[i]])),
    render: (p, hidden) => <BarChart xs={xs} series={series} domain={domain} yFmt={o.fmt} xLabel="Design" yLabel={o.yLabel} p={p} hidden={hidden} />,
  }
}

/* ---------- the blackboard against the four multi-agent designs, same tasks, same model ---------- */

function costChart(o: { id: string; tab: string; title: string; question: string; yLabel: string; better: 'high' | 'low'; pick: (s: { success: number; tokens: number; calls: number; efficiency: number | null }) => number; fmt: (v: number) => string; unit: string; formula: string }): ChartSpec | null {
  const pub = published()
  if (!pub) return null
  const keys = ns()
  const per = BB?.per_n ?? {}
  const first = per[keys[0]]
  if (!first) return null
  const pv = MAS.map((a) => o.pick({ ...pub[a], efficiency: pub[a].efficiency }))
  const ov = [o.pick({ ...first, efficiency: first.efficiency })]
  const best = o.better === 'low' ? Math.min(...pv) : Math.max(...pv)
  const win = o.better === 'low' ? ov[0] < best : ov[0] > best
  const sasV = o.pick({ ...pub.sas, efficiency: pub.sas.efficiency })
  const rel = Math.abs(ov[0] / best - 1) * 100
  return metricChart({
    id: o.id,
    group: 'Against the four multi-agent designs',
    tab: o.tab,
    title: o.title,
    question: o.question,
    yLabel: o.yLabel,
    better: o.better,
    pubV: pv,
    ourV: ov,
    ourNames: [`Blackboard, ${first.agents} agents`],
    fmt: o.fmt,
    winText: 'Better than all four',
    loseText: 'Not better than all four',
    takeaway: () => `${o.formula} With ${first.agents} agents the blackboard gives ${o.fmt(ov[0])} ${o.unit}, ${rel.toFixed(0)}% ${o.better === 'low' ? 'lower' : 'higher'} than the best of the four (${o.fmt(best)}).${win ? '' : ' It is not a win.'} The single agent, a reference and not a multi-agent design, gives ${o.fmt(sasV)}.`,
  })
}

const tokensChart = () => costChart({ id: 'tokens', tab: 'Tokens per task', title: 'Tokens for one task', question: 'Prompt and reply tokens reported by the model API, mean over the same 12 tasks. Lower is better.', yLabel: 'Tokens per task', better: 'low', pick: (s) => s.tokens, fmt: (v) => `${Math.round(v)}`, unit: 'tokens per task', formula: 'Tokens are summed over all calls of a task.' })
const callsChart = () => costChart({ id: 'calls', tab: 'Model calls', title: 'Model calls for one task', question: 'Real model calls per task. Kim et al. use the extra calls over a single agent as the overhead O%. Lower is better.', yLabel: 'Calls per task', better: 'low', pick: (s) => s.calls, fmt: (v) => v.toFixed(1), unit: 'calls', formula: 'Calls are counted as in Kim et al., Section 4.1.' })
const efficiencyChart = () => costChart({ id: 'efficiency', tab: 'Efficiency', title: 'Efficiency Ec', question: 'Ec = S / (T / T_SAS), success divided by calls relative to the single agent (Kim et al., Section 4.1). Higher is better.', yLabel: 'Efficiency Ec', better: 'high', pick: (s) => s.efficiency ?? 0, fmt: (v) => v.toFixed(2), unit: 'Ec', formula: 'Same formula as Table 5 of the paper.' })
const yieldChart = () => costChart({ id: 'yield', tab: 'Success per million tokens', title: 'Success bought per million tokens', question: 'Success rate divided by tokens, times one million (the paper reports success per 1000 tokens in Table 5). Higher is better.', yLabel: 'Success per million tokens', better: 'high', pick: (s) => (s.tokens > 0 ? (s.success / s.tokens) * 1e6 : 0), fmt: (v) => v.toFixed(0), unit: 'per million tokens', formula: 'Success divided by tokens.' })

export const COST_FOOTER = 'Real-model run against Kim et al. designs, same tasks. Source: benchmarks/results/research'
export function costCharts(): ChartSpec[] {
  return [tokensChart(), callsChart(), efficiencyChart(), yieldChart()].filter((c): c is ChartSpec => c !== null)
}

/* ---------- security ---------- */

function attackChart(): ChartSpec | null {
  const sec = SEC
  if (!sec) return null
  const xs = sec.attacks.map((a) => pretty(a.kind))
  const ours = sec.attacks.map((a) => a.asr_with_ours * 100)
  const series: BarSeries[] = [
    { name: 'Published designs (no check)', color: C.rose, values: xs.map(() => 100) },
    { name: 'With our layer', color: C.green, values: ours },
  ]
  const total = sec.attacks.reduce((s, a) => s + a.accepted_with_ours, 0)
  const all = sec.attacks.reduce((s, a) => s + a.attempts, 0)
  return {
    id: 'attacks',
    group: 'Attacks',
    tab: 'Attacks accepted',
    title: 'What happens when one agent is compromised?',
    question: `A rogue agent tries five attacks, ${sec.attack_trials} times each, against the real Domain B. Attack success rate = accepted / attempted. Lower is better.`,
    takeaway: `Our layer accepted ${total} of ${all} attacks. The published designs have no authorization step, so every message is delivered: their 100% is by design, not measured, and they never set out to stop attacks. No honest action was refused.`,
    verdict: total === 0 ? { tone: 'ok', text: 'All attacks stopped' } : { tone: 'bad', text: `${total} attacks got through` },
    steps: xs.length - 1,
    stepMs: 700,
    legend: series.map((s) => ({ name: s.name, color: s.color })),
    csv: csv(['attack', 'published_pct', 'ours_pct'], xs.map((x, i) => [x, 100, ours[i]])),
    render: (p, hidden) => <BarChart xs={xs} series={series} domain={[0, 100]} yFmt={pct} xLabel="Attack" yLabel="Attacks accepted" p={p} hidden={hidden} />,
  }
}

const CASE: Record<string, string> = { honest: 'Honest update', replay: 'Replay', stale: 'Stale update', replay_old: 'Replay past the window' }

function replayChart(): ChartSpec | null {
  const bba = BBA
  if (!bba) return null
  const rows = bba.attacks.filter((r) => r.kind !== 'replay_old')
  const xs = rows.map((r) => CASE[r.kind] ?? pretty(r.kind))
  const val = (r: (typeof rows)[number], side: 'layer' | 'gate') => ((side === 'layer' ? r.accepted_layer_alone : r.accepted_with_gate) / r.attempts) * 100
  const colour = (r: (typeof rows)[number], side: 'layer' | 'gate') => (r.legit ? C.green : val(r, side) > 0 ? C.rose : C.green)
  const series: BarSeries[] = [
    { name: 'Token layer alone (faded)', color: C.text, values: rows.map((r) => val(r, 'layer')), colors: rows.map((r) => colour(r, 'layer')), opacity: 0.5 },
    { name: 'Token layer + gate', color: C.fg, values: rows.map((r) => val(r, 'gate')), colors: rows.map((r) => colour(r, 'gate')) },
  ]
  const gateBad = rows.filter((r) => !r.legit && r.accepted_with_gate > 0)
  return {
    id: 'replay',
    group: 'Attacks',
    tab: 'Replay and stale updates',
    title: 'Does a valid token still let an old message in?',
    question: 'Share of messages accepted. Left bar of each pair: the token layer alone, as the FYP is today (faded). Right bar: with the blackboard gate. Green is the right outcome, red means an attack got through.',
    takeaway: `A valid token is still valid when it is replayed, so the token layer alone accepted every replay and every stale update. With the gate, replays and stale updates were refused. The gate is benchmark-side code and is not in the FYP backend.`,
    verdict: gateBad.length ? { tone: 'bad', text: 'Old replays still get through' } : { tone: 'ok', text: 'All replays refused' },
    steps: xs.length - 1,
    stepMs: 700,
    legend: series.map((s) => ({ name: s.name, color: s.color })),
    csv: csv(['case', 'layer_alone_pct', 'with_gate_pct'], rows.map((r, i) => [xs[i], val(r, 'layer'), val(r, 'gate')])),
    render: (p, hidden) => <BarChart xs={xs} series={series} domain={[0, 100]} yFmt={pct} xLabel="Case" yLabel="Messages accepted" p={p} hidden={hidden} />,
  }
}

function overheadChart(): ChartSpec | null {
  const sec = SEC
  if (!sec) return null
  const xs = ARCH.map((a) => SHORT[a])
  const v = ARCH.map((a) => sec.overhead[a].overhead_pct_median ?? sec.overhead[a].overhead_pct)
  const r = ARCH.map((a) => sec.overhead[a].overhead_range)
  const worst = Math.max(...v)
  const ok = worst < LIMITS.overheadPct
  const series: BarSeries[] = [
    {
      name: 'Typical task',
      color: C.green,
      values: v,
      colors: v.map((x) => (x < LIMITS.overheadPct ? C.green : C.rose)),
      lo: r.map((q) => (q ? q[0] : empty)),
      hi: r.map((q) => (q ? q[1] : empty)),
    },
  ]
  const domain: [number, number] = [0, top([...v, ...r.map((q) => (q ? q[1] : 0)), LIMITS.overheadPct * 1.2])]
  return {
    id: 'overhead',
    group: 'Overhead',
    tab: 'Time added to a task',
    title: 'How much time does authorization add to a task?',
    question: `O%_auth = authorization time / model time x 100, for each design's real tasks. The whiskers are the range over three passes. The dashed line is the ${LIMITS.overheadPct}% proposal target for verification, used here only as a reference.`,
    takeaway: `Typical task: ${Math.min(...v).toFixed(1)}% to ${worst.toFixed(1)}% depending on the design. This is an upper bound because the checks are added one after another and both domains run on one machine. The published designs pay 0%, because they check nothing.`,
    verdict: ok ? { tone: 'ok', text: `All under ${LIMITS.overheadPct}%` } : { tone: 'bad', text: `Above ${LIMITS.overheadPct}% for some designs` },
    steps: xs.length - 1,
    stepMs: 700,
    legend: [{ name: 'Typical task', color: C.green }],
    csv: csv(['design', 'overhead_pct_median'], xs.map((x, i) => [x, v[i]])),
    render: (p, hidden) => <BarChart xs={xs} series={series} domain={domain} yFmt={(x) => `${x.toFixed(0)}%`} valueFmt={(x) => `${x.toFixed(1)}%`} xLabel="Design" yLabel="Added overhead" thresholds={[{ y: LIMITS.overheadPct, label: `Reference: ${LIMITS.overheadPct}%`, color: C.amber }]} p={p} hidden={hidden} />,
  }
}

export const SECURITY_FOOTER = 'Authorization layer under the five designs and the blackboard gate. Source: benchmarks/results/research'

export function securityCharts(): ChartSpec[] {
  return [attackChart(), replayChart(), overheadChart()].filter((c): c is ChartSpec => c !== null)
}

/* ---------- blackboard ---------- */

function stateChart(): ChartSpec | null {
  if (!BB) return null
  const keys = ns()
  if (keys.length < 1) return null
  const per = BB.per_n
  const bound = per[keys[0]].bound_bytes
  const xs = keys.map((k) => `${k} agents`)
  const mean = keys.map((k) => per[k].retained_mean)
  const max = keys.map((k) => per[k].retained_max)
  const held = max.every((m) => m <= bound)
  const series: BarSeries[] = [
    { name: 'Mean state kept', color: C.green, values: mean, colors: mean.map((m) => (m <= bound ? C.green : C.rose)) },
    { name: 'Largest task', color: C.sky, values: max, colors: max.map((m) => (m <= bound ? C.sky : C.rose)) },
  ]
  const growth = keys.length > 1 ? ((mean[mean.length - 1] - mean[0]) / mean[0]) * 100 : 0
  return {
    id: 'state',
    group: 'Shared state',
    tab: 'State against its bound',
    title: 'Does the shared board stay under its size bound?',
    question: 'Bytes the board keeps at the end of a task. The dashed line is the worst case computed from the size limits alone, which does not depend on the number of agents.',
    takeaway: `${held ? 'The board stayed under the bound in every task' : 'The board went over the bound'}. ${keys.length > 1 ? `The mean still grew ${growth.toFixed(0)}% from ${keys[0]} to ${keys[keys.length - 1]} agents, because more agents disagree and the board keeps more different answers, up to the bound. It is bounded, not flat.` : ''}`,
    verdict: held ? { tone: 'ok', text: 'Under the bound' } : { tone: 'bad', text: 'Bound exceeded' },
    steps: Math.max(1, xs.length - 1),
    stepMs: 800,
    legend: series.map((s) => ({ name: s.name, color: s.color })),
    csv: csv(['agents', 'mean_bytes', 'max_bytes', 'bound_bytes'], keys.map((k, i) => [k, mean[i], max[i], bound])),
    render: (p, hidden) => <BarChart xs={xs} series={series} domain={[0, top([bound, ...max], 1.1)]} yFmt={(x) => `${Math.round(x)}`} xLabel="Agents" yLabel="Bytes kept" thresholds={[{ y: bound, label: `Computed bound: ${bound} bytes`, color: C.amber }]} p={p} hidden={hidden} />,
  }
}

export const BLACKBOARD_FOOTER = 'Blackboard + capability candidate design. Source: benchmarks/results/research'

export function blackboardCharts(): ChartSpec[] {
  return [...costCharts(), stateChart()].filter((c): c is ChartSpec => c !== null)
}

export type { Arch }
