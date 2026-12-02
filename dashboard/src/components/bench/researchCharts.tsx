import { LIMITS } from '../../lib/benchData'
import { ARCH, BB, BBA, RUN, SEC, SHORT, ns, published, wilson } from '../../lib/researchData'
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
    { name: 'Published designs', color: pubGrey, values: [...pubV, ...padP], lo, hi },
    { name: 'Ours: better than every published design', color: C.green, values: [...padO, ...ourV.map((v, i) => (wins[i] ? v : empty))], lo, hi },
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
  const xs = [...ARCH.map((a) => SHORT[a]), ...o.ourNames]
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

/* ---------- the five published designs and ours, on the same tasks ---------- */

function successChart(group: string): ChartSpec | null {
  const pub = published()
  if (!pub) return null
  const keys = ns()
  const per = BB?.per_n ?? {}
  const topArch = [...ARCH].sort((a, b) => pub[b].success - pub[a].success)[0]
  return metricChart({
    id: 'success',
    group,
    tab: 'Tasks solved',
    title: 'Does it solve more tasks than the published designs?',
    question: 'Share of tasks with the exactly right answer, same tasks for every design. The whiskers are the 95% range (Wilson).',
    yLabel: 'Tasks solved',
    better: 'high',
    pubV: ARCH.map((a) => pub[a].success * 100),
    ourV: keys.map((k) => per[k].success * 100),
    ourNames: keys.map((k) => `Blackboard ${k}`),
    pubR: ARCH.map((a) => wilson(pub[a].successes, pub[a].tasks).map((x) => x * 100) as Range),
    ourR: keys.map((k) => [per[k].success_wilson_lo * 100, per[k].success_wilson_hi * 100] as Range),
    fmt: pct,
    domain: 100,
    winText: 'Higher than every published design',
    loseText: 'Not higher than the best published design',
    takeaway: (w, best) => `The best published design solved ${best.toFixed(0)}% (${SHORT[topArch]}). ${keys.map((k) => `Blackboard with ${k} agents solved ${(per[k].success * 100).toFixed(0)}%`).join(', ')}. With ${pub.sas.tasks} tasks the ranges overlap, so no ranking is proven${w.some(Boolean) ? '.' : ', but it is not a win.'}`,
  })
}

function tokensChart(group: string): ChartSpec | null {
  const pub = published()
  if (!pub) return null
  const keys = ns()
  const per = BB?.per_n ?? {}
  const first = per[keys[0]]
  const orch = Math.min(pub.centralized.tokens, pub.hybrid.tokens)
  const cheap = [...ARCH].sort((a, b) => pub[a].tokens - pub[b].tokens)[0]
  return metricChart({
    id: 'tokens',
    group,
    tab: 'Tokens per task',
    title: 'How many tokens does one task cost?',
    question: 'Prompt and reply tokens reported by the model API, averaged over the same tasks. Lower is better.',
    yLabel: 'Tokens per task',
    better: 'low',
    pubV: ARCH.map((a) => pub[a].tokens),
    ourV: keys.map((k) => per[k].tokens),
    ourNames: keys.map((k) => `Blackboard ${k}`),
    fmt: (v) => `${Math.round(v)}`,
    winText: 'Cheapest of all',
    loseText: 'Not the cheapest',
    takeaway: (w) => !first ? '' : `${w.some(Boolean) ? 'Cheapest of all.' : `Red because ${SHORT[cheap].toLowerCase()} is cheaper still (${pub[cheap].tokens.toFixed(0)}).`} ${first.tokens < orch ? `Against the orchestrated designs it is a clear win: ${first.tokens.toFixed(0)} tokens with ${first.agents} agents against ${orch.toFixed(0)} for the cheaper of Centralized and Hybrid.` : `It is not cheaper than the orchestrated designs either (${first.tokens.toFixed(0)} against ${orch.toFixed(0)}).`}`,
  })
}

function callsChart(group: string): ChartSpec | null {
  const pub = published()
  if (!pub) return null
  const keys = ns()
  const per = BB?.per_n ?? {}
  return metricChart({
    id: 'calls',
    group,
    tab: 'Model calls',
    title: 'How many model calls does one task need?',
    question: 'Real model calls per task. This is the cost the paper calls overhead: more calls than a single agent means more time and money.',
    yLabel: 'Calls per task',
    better: 'low',
    pubV: ARCH.map((a) => pub[a].calls),
    ourV: keys.map((k) => per[k].calls),
    ourNames: keys.map((k) => `Blackboard ${k}`),
    fmt: (v) => v.toFixed(1),
    winText: 'Fewest calls',
    loseText: 'More calls than the single agent',
    takeaway: () => `Blackboard needs ${keys.map((k) => `${per[k].calls.toFixed(1)} calls with ${k} agents`).join(' and ')}, against ${pub.sas.calls.toFixed(1)} for the single agent. ${per[keys[0]].calls < Math.min(pub.centralized.calls, pub.hybrid.calls) ? `With ${keys[0]} agents it needs fewer calls than Centralized and Hybrid` : `With ${keys[0]} agents it does not need fewer calls than Centralized and Hybrid`}, and the single agent stays the cheapest.`,
  })
}

function efficiencyChart(group: string): ChartSpec | null {
  const pub = published()
  if (!pub) return null
  const keys = ns()
  const per = BB?.per_n ?? {}
  return metricChart({
    id: 'efficiency',
    group,
    tab: 'Efficiency Ec',
    title: 'Does each extra call buy extra success?',
    question: 'Ec = success divided by calls relative to the single agent (Kim et al.). Higher is better.',
    yLabel: 'Efficiency Ec',
    better: 'high',
    pubV: ARCH.map((a) => pub[a].efficiency),
    ourV: keys.map((k) => per[k].efficiency ?? 0),
    ourNames: keys.map((k) => `Blackboard ${k}`),
    fmt: (v) => v.toFixed(2),
    winText: 'Most efficient',
    loseText: 'Not the most efficient',
    takeaway: (w) => {
      const multi = ARCH.filter((a) => a !== 'sas')
      const beaten = multi.filter((a) => (per[keys[0]].efficiency ?? 0) > pub[a].efficiency).length
      return `Blackboard is ${keys.map((k) => `${(per[k].efficiency ?? 0).toFixed(2)} with ${k} agents`).join(' and ')}. With ${keys[0]} agents it is above ${beaten} of the ${multi.length} published multi-agent designs${w.some(Boolean) ? ' and above the single agent.' : ', but not above the single agent, so it is not a win.'}`
    },
  })
}

/* ---------- real model, stand-in model and the paper ---------- */

function paperChart(id: string, tab: string, title: string, question: string, yLabel: string, pick: 'turns' | 'overhead_pct' | 'success', scale = 1, fmt: (v: number) => string = (v) => v.toFixed(1)): ChartSpec | null {
  if (!RUN?.summary) return null
  const S = RUN.summary
  const sim = RUN.simulated
  const real = ARCH.map((a) => (pick === 'turns' ? S[a].turns : pick === 'overhead_pct' ? S[a].overhead_pct : S[a].success) * scale)
  const stand = sim ? ARCH.map((a) => (pick === 'turns' ? sim[a].turns : pick === 'overhead_pct' ? sim[a].overhead_pct : sim[a].success) * scale) : null
  const paper = ARCH.map((a) => RUN!.paper[pick === 'turns' ? 'turns' : pick][a] * scale)
  const closer = stand ? ARCH.filter((_, i) => Math.abs(real[i] - paper[i]) < Math.abs(stand[i] - paper[i])).length : null
  const series: BarSeries[] = [
    { name: 'Real model (this run)', color: C.sky, values: real },
    ...(stand ? [{ name: 'Stand-in model', color: C.amber, values: stand }] : []),
    { name: 'Paper (Kim et al.)', color: C.violet, values: paper },
  ]
  const domain: [number, number] = [0, top([...real, ...(stand ?? []), ...paper])]
  const xs = ARCH.map((a) => SHORT[a])
  return {
    id,
    group: 'Against the paper',
    tab,
    title,
    question,
    takeaway: closer === null ? 'No stand-in run to compare with.' : `The real model lands closer to the paper than the stand-in for ${closer} of 5 designs. Where it does not, the difference is the task and the model, not the protocol: the paper used other benchmarks and other models, so only the trend can be compared.`,
    verdict: { tone: 'neutral', text: closer === null ? 'No stand-in' : `Real run closer for ${closer} of 5` },
    steps: xs.length - 1,
    stepMs: 650,
    legend: series.map((s) => ({ name: s.name, color: s.color })),
    csv: csv(['design', ...series.map((s) => s.name)], xs.map((x, i) => [x, ...series.map((s) => s.values[i])])),
    render: (p, hidden) => <BarChart xs={xs} series={series} domain={domain} yFmt={fmt} xLabel="Design" yLabel={yLabel} p={p} hidden={hidden} />,
  }
}

export const RESEARCH_FOOTER = 'Real-LLM comparison with Kim et al. (2025). Source: benchmarks/results/research'

export function researchCharts(): ChartSpec[] {
  return [
    successChart('Success'),
    tokensChart('Cost'),
    callsChart('Cost'),
    efficiencyChart('Cost'),
    paperChart('p-calls', 'Calls per task', 'Do our real calls match the paper?', 'Calls per task for each design: real model, the stand-in used earlier, and the values published by Kim et al. Closer to the paper means a more faithful run.', 'Calls per task', 'turns'),
    paperChart('p-over', 'Overhead O%', 'Does the overhead match the paper?', 'Overhead O% = (calls minus calls of the single agent) divided by calls of the single agent. Same formula as the paper.', 'Overhead O%', 'overhead_pct', 1, (v) => `${v.toFixed(0)}%`),
    paperChart('p-suc', 'Success rate', 'Does the success pattern match the paper?', 'Success rate by design: real model, stand-in and paper. The tasks and models differ from the paper, so compare the shape, not the level.', 'Success rate', 'success', 100, pct),
  ].filter((c): c is ChartSpec => c !== null)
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
  const rows = bba.attacks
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
    takeaway: `A valid token is still valid when it is replayed, so the token layer alone accepted every replay and every stale update. With the gate, replays and stale updates were refused. ${gateBad.length ? `One case is still red: ${gateBad.map((r) => (CASE[r.kind] ?? r.kind).toLowerCase()).join(', ')}, because the gate only remembers the last ${bba.window} update ids.` : ''} The gate is benchmark-side code and is not in the FYP backend.`,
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

function splitChart(): ChartSpec | null {
  const sec = SEC
  if (!sec) return null
  const xs = ARCH.map((a) => SHORT[a])
  const series: BarSeries[] = [
    { name: 'Issue tokens', color: C.sky, values: ARCH.map((a) => sec.overhead[a].issue_ms) },
    { name: 'Join', color: C.violet, values: ARCH.map((a) => sec.overhead[a].join_ms) },
    { name: 'Check messages', color: C.amber, values: ARCH.map((a) => sec.overhead[a].check_ms) },
  ]
  const domain: [number, number] = [0, top(series.flatMap((s) => s.values))]
  return {
    id: 'split',
    group: 'Overhead',
    tab: 'Where the time goes',
    title: 'Which part of authorization takes the time?',
    question: 'Milliseconds per task spent on each of the three steps, measured live against Domain A and Domain B.',
    takeaway: `Message checks grow with how many messages a design sends. ${SHORT[ARCH.reduce((m, a) => (sec.overhead[a].check_ms > sec.overhead[m].check_ms ? a : m), ARCH[0])]} pays the most for checks (${Math.max(...ARCH.map((a) => sec.overhead[a].check_ms)).toFixed(0)} ms per task). This is a cost, not a win.`,
    verdict: { tone: 'warn', text: 'Cost of the protection' },
    steps: xs.length - 1,
    stepMs: 700,
    legend: series.map((s) => ({ name: s.name, color: s.color })),
    csv: csv(['design', ...series.map((s) => s.name)], xs.map((x, i) => [x, ...series.map((s) => s.values[i])])),
    render: (p, hidden) => <BarChart xs={xs} series={series} domain={domain} yFmt={(x) => `${Math.round(x)}`} xLabel="Design" yLabel="Milliseconds per task" p={p} hidden={hidden} />,
  }
}

export const SECURITY_FOOTER = 'Authorization layer under the five designs and the blackboard gate. Source: benchmarks/results/research'

export function securityCharts(): ChartSpec[] {
  return [attackChart(), replayChart(), overheadChart(), splitChart()].filter((c): c is ChartSpec => c !== null)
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
    takeaway: `${held ? 'The board stayed under the bound in every task' : 'The board went over the bound'}. ${keys.length > 1 ? `The mean still grew ${growth.toFixed(0)}% from ${keys[0]} to ${keys[keys.length - 1]} agents, because more agents disagree and the board keeps more different answers, up to the bound. It is bounded, not flat.` : ''} The five published designs keep every agent's full history, which was not measured per task.`,
    verdict: held ? { tone: 'ok', text: 'Under the bound' } : { tone: 'bad', text: 'Bound exceeded' },
    steps: Math.max(1, xs.length - 1),
    stepMs: 800,
    legend: series.map((s) => ({ name: s.name, color: s.color })),
    csv: csv(['agents', 'mean_bytes', 'max_bytes', 'bound_bytes'], keys.map((k, i) => [k, mean[i], max[i], bound])),
    render: (p, hidden) => <BarChart xs={xs} series={series} domain={[0, top([bound, ...max], 1.1)]} yFmt={(x) => `${Math.round(x)}`} xLabel="Agents" yLabel="Bytes kept" thresholds={[{ y: bound, label: `Computed bound: ${bound} bytes`, color: C.amber }]} p={p} hidden={hidden} />,
  }
}

function headChart(k: string): ChartSpec | null {
  if (!BB || !BB.per_n[k]) return null
  const s = BB.per_n[k]
  if (!s.vs || Object.keys(s.vs).length === 0) return null
  const xs = ARCH.map((a) => SHORT[a])
  const better = ARCH.map((a) => s.vs[a]?.better ?? 0)
  const worse = ARCH.map((a) => s.vs[a]?.worse ?? 0)
  const B = better.reduce((a, b) => a + b, 0)
  const W = worse.reduce((a, b) => a + b, 0)
  const series: BarSeries[] = [
    { name: 'Blackboard solved it, the design did not', color: C.green, values: better },
    { name: 'The design solved it, Blackboard did not', color: C.rose, values: worse },
  ]
  return {
    id: `head-${k}`,
    group: 'Head to head',
    tab: `${k} agents`,
    title: `Task by task, Blackboard with ${k} agents against each design`,
    question: `Out of ${s.tasks} tasks, how many did each side solve that the other did not. Green favours Blackboard, red favours the other design.`,
    takeaway: `Summed over the five designs: ${B} tasks in favour of Blackboard, ${W} in favour of the others. ${B > W ? 'More green than red, but the counts are small, so this is not proof.' : 'It does not win head to head.'}`,
    verdict: B > W ? { tone: 'ok', text: 'More wins than losses' } : { tone: 'bad', text: B === W ? 'Wins equal losses' : 'More losses than wins' },
    steps: xs.length - 1,
    stepMs: 700,
    legend: series.map((x) => ({ name: x.name, color: x.color })),
    csv: csv(['design', 'blackboard_only', 'design_only'], xs.map((x, i) => [x, better[i], worse[i]])),
    render: (p, hidden) => <BarChart xs={xs} series={series} domain={[0, Math.max(3, ...better, ...worse) + 1]} yFmt={(x) => `${Math.round(x)}`} xLabel="Design" yLabel="Tasks" p={p} hidden={hidden} />,
  }
}

export const BLACKBOARD_FOOTER = 'Blackboard + capability candidate design. Source: benchmarks/results/research'

export function blackboardCharts(): ChartSpec[] {
  return [successChart('Against the five'), tokensChart('Against the five'), stateChart(), ...ns().map((k) => headChart(k))].filter((c): c is ChartSpec => c !== null)
}

export type { Arch }
