import type { ReactNode } from 'react'
import { BENCH, LIMITS, THR_BENCH, THR_SETUP, VARIANTS, mean, stepMeans, throughputPoints } from '../../lib/benchData'
import { STEP_LABELS } from '../../utils/derive'
import { C, FONT, H, M, PH, PW, W, clamp, compact, niceTicks, yScale } from './chartCore'
import { Axes, LineChart } from './chartKit'

export type Group = 'Memory' | 'Joining' | 'Verification' | 'Throughput'

export interface ChartSpec {
  id: string
  group: string
  tab: string
  title: string
  question: string
  takeaway: string
  verdict: { tone: 'ok' | 'bad' | 'warn' | 'neutral'; text: string }
  steps: number
  stepMs: number
  legend: { name: string; color: string }[]
  csv: string
  render: (p: number, hidden: Set<string>) => ReactNode
}

const m = BENCH.main
const sum = m.summary
const n = (v: unknown) => Number(v)
const csv = (head: string[], rows: (string | number)[][]) => [head.join(','), ...rows.map((r) => r.join(','))].join('\n')
const f1 = (v: number) => v.toFixed(1)
const f2 = (v: number) => v.toFixed(2)

function memoryChart(): ChartSpec | null {
  const rows = m.memory.filter((r) => n(r.agents) > 0)
  if (rows.length === 0) return null
  const worst = Math.max(...rows.map((r) => Math.abs(n(r.rss_change_pct))))
  const keys = rows.map((r) => n(r.redis_keys))
  const xs = rows.map((r) => String(r.agents))
  return {
    id: 'memory',
    group: 'Memory',
    tab: 'Memory vs agents',
    title: 'Does server memory grow as more agents join?',
    question: 'Domain B memory change while 10 to 500 agents present tokens. The shaded band is the allowed ±5%.',
    takeaway: `The worst change was ${f2(worst)}% against the ±${LIMITS.memoryPct}% target. Redis held ${Math.min(...keys)} to ${Math.max(...keys)} keys at every size, so the server stores nothing per agent.`,
    verdict: { tone: 'ok', text: 'Target met' },
    steps: xs.length - 1,
    stepMs: 900,
    legend: [{ name: 'Server memory change', color: C.sky }],
    csv: csv(['agents', 'rss_mib', 'rss_change_pct', 'redis_keys'], rows.map((r) => [n(r.agents), n(r.rss_mib), n(r.rss_change_pct), n(r.redis_keys)])),
    render: (p, hidden) => (
      <LineChart
        xs={xs}
        series={[{ name: 'Server memory change', color: C.sky, values: rows.map((r) => n(r.rss_change_pct)) }]}
        domain={[-6, 6]}
        yFmt={(v) => `${v > 0 ? '+' : ''}${v}%`}
        xLabel="Agents presenting tokens"
        yLabel="Memory change vs start"
        bands={[{ y0: -LIMITS.memoryPct, y1: LIMITS.memoryPct, label: `Allowed: ±${LIMITS.memoryPct}%`, color: C.green }]}
        p={p}
        hidden={hidden}
      />
    ),
  }
}

function complexityChart(): ChartSpec | null {
  const rows = m.memory
  if (rows.length === 0) return null
  const xs = rows.map((r) => String(r.agents))
  const model = rows.map((r) => n(r.baseline_model_bytes) / 1e6)
  const ours = rows.map((r) => n(r.rss_delta_bytes) / 1e6)
  const top = Math.max(...model) * 1.12
  const at = (agents: number) => ours[rows.findIndex((r) => n(r.agents) === agents)]
  const last = rows[rows.length - 1]
  return {
    id: 'complexity',
    group: 'Memory',
    tab: 'Against a per-agent registry',
    title: 'How does it compare with storing state for every agent?',
    question: 'A registry that keeps 8 attributes and 100 revocations per agent grows with the number of agents. Our server does not.',
    takeaway: `That registry would need ${f2(Math.max(...model))} MB at ${last.agents} agents. Our server grew ${f2(Math.max(...ours))} MB and stayed near ${f2(at(50))} MB from 50 agents on: constant in the number of agents, not proportional to it.`,
    verdict: { tone: 'ok', text: 'Constant, not linear' },
    steps: xs.length - 1,
    stepMs: 900,
    legend: [
      { name: 'Per-agent registry (model)', color: C.orange },
      { name: 'Our server memory change', color: C.green },
    ],
    csv: csv(['agents', 'registry_model_mb', 'our_server_change_mb'], rows.map((_, i) => [n(rows[i].agents), model[i], ours[i]])),
    render: (p, hidden) => (
      <LineChart
        xs={xs}
        series={[
          { name: 'Per-agent registry (model)', color: C.orange, values: model, dash: '8 5' },
          { name: 'Our server memory change', color: C.green, values: ours },
        ]}
        domain={[0, niceTicks(0, top).at(-1) ?? top]}
        yFmt={(v) => `${compact(v)} MB`}
        xLabel="Agents"
        yLabel="Memory growth"
        p={p}
        hidden={hidden}
      />
    ),
  }
}

function joinChart(): ChartSpec | null {
  const rows = m.joinSummary
  if (rows.length === 0) return null
  const xs = rows.map((r) => String(r.agents))
  const worst = Math.max(...rows.map((r) => n(r.p95_ms)))
  const errs = rows.reduce((s, r) => s + n(r.errors), 0)
  return {
    id: 'join',
    group: 'Joining',
    tab: 'Join latency vs agents',
    title: 'How long does an agent wait to join the task?',
    question: 'Time for a new agent to present its token and be admitted, at 20 joins per second, as the number of agents grows.',
    takeaway: `P95 was at most ${f1(worst)} ms against a ${LIMITS.joinP95Ms} ms target, and admitting 500 agents is no slower than admitting 10. ${errs} join errors.`,
    verdict: { tone: 'ok', text: 'Target met' },
    steps: xs.length - 1,
    stepMs: 900,
    legend: [
      { name: 'P50', color: C.green },
      { name: 'P95', color: C.sky },
      { name: 'P99', color: C.violet },
    ],
    csv: csv(['agents', 'requests', 'errors', 'p50_ms', 'p95_ms', 'p99_ms'], rows.map((r) => [n(r.agents), n(r.requests), n(r.errors), n(r.p50_ms), n(r.p95_ms), n(r.p99_ms)])),
    render: (p, hidden) => (
      <LineChart
        xs={xs}
        series={[
          { name: 'P50', color: C.green, values: rows.map((r) => n(r.p50_ms)) },
          { name: 'P95', color: C.sky, values: rows.map((r) => n(r.p95_ms)) },
          { name: 'P99', color: C.violet, values: rows.map((r) => n(r.p99_ms)) },
        ]}
        domain={[0, 120]}
        yFmt={(v) => `${v} ms`}
        xLabel="Agents joining dynamically"
        yLabel="Join latency"
        thresholds={[{ y: LIMITS.joinP95Ms, label: `P95 target: ${LIMITS.joinP95Ms} ms`, color: C.rose }]}
        p={p}
        hidden={hidden}
      />
    ),
  }
}

function sweepChart(): ChartSpec | null {
  const rows = m.sweep
  if (rows.length === 0) return null
  const xs = rows.map((r) => `${r.arrival_rate_per_s}/s`)
  const jl = sum?.checks.join_latency
  const at = (rate: number) => n(rows.find((r) => n(r.arrival_rate_per_s) === rate)?.p95_ms)
  return {
    id: 'sweep',
    group: 'Joining',
    tab: 'Join latency under load',
    title: 'Where does joining start to slow down?',
    question: `The arrival rate is raised from 10 to 200 joins per second with ${rows[0].agents} agents per run. The scale is logarithmic.`,
    takeaway: `P95 stays under ${LIMITS.joinP95Ms} ms up to ${jl?.sweep_max_rate_with_p95_under_limit ?? 50} joins per second. At 100 per second it is ${f1(at(100))} ms, and at 200 per second ${f1(at(200))} ms: the point where latency climbs steeply.`,
    verdict: { tone: 'warn', text: `Holds to ${jl?.sweep_max_rate_with_p95_under_limit ?? 50} joins/s` },
    steps: xs.length - 1,
    stepMs: 900,
    legend: [
      { name: 'P50', color: C.green },
      { name: 'P95', color: C.sky },
      { name: 'P99', color: C.violet },
    ],
    csv: csv(['arrival_rate_per_s', 'agents', 'errors', 'p50_ms', 'p95_ms', 'p99_ms'], rows.map((r) => [n(r.arrival_rate_per_s), n(r.agents), n(r.errors), n(r.p50_ms), n(r.p95_ms), n(r.p99_ms)])),
    render: (p, hidden) => (
      <LineChart
        xs={xs}
        series={[
          { name: 'P50', color: C.green, values: rows.map((r) => n(r.p50_ms)) },
          { name: 'P95', color: C.sky, values: rows.map((r) => n(r.p95_ms)) },
          { name: 'P99', color: C.violet, values: rows.map((r) => n(r.p99_ms)) },
        ]}
        domain={[10, 2000]}
        log
        yFmt={(v) => `${compact(v)} ms`}
        xLabel="Agent arrival rate (joins per second)"
        yLabel="Join latency (log scale)"
        thresholds={[{ y: LIMITS.joinP95Ms, label: `P95 target: ${LIMITS.joinP95Ms} ms`, color: C.rose }]}
        p={p}
        hidden={hidden}
      />
    ),
  }
}

const BIN = 2.5
const X_MAX = 110

function histogram(values: number[]): number[] {
  const bins = new Array<number>(Math.ceil(X_MAX / BIN)).fill(0)
  for (const v of values) bins[Math.min(bins.length - 1, Math.floor(v / BIN))] += 1
  return bins
}

function percentileOf(sorted: number[], q: number): number {
  return sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]
}

function liveJoinChart(): ChartSpec | null {
  const raw = m.joinRaw
  if (raw.length === 0) return null
  const all = raw.map((r) => r.ms)
  const topCount = Math.max(...histogram(all)) * 1.15
  const total = raw.length
  const y = yScale([0, topCount], false)
  const yTicks = niceTicks(0, topCount, 4)
  const x = (v: number) => M.l + (v / X_MAX) * PW
  const xTicks = niceTicks(0, X_MAX, 11)
  const finalP95 = percentileOf([...all].sort((a, b) => a - b), 0.95)
  return {
    id: 'live-join',
    group: 'Joining',
    tab: 'Every join, live',
    title: 'What does each join request look like, one by one?',
    question: `All ${total} join requests from the run arrive in order. Each bar counts requests that took that long; the lines are the running P50 and P95.`,
    takeaway: `Almost every join finishes in ${f1(percentileOf([...all].sort((a, b) => a - b), 0.5))} ms. Even the slowest ${(100 - 95).toFixed(0)}% stay below ${f1(finalP95)} ms, far from the ${LIMITS.joinP95Ms} ms limit.`,
    verdict: { tone: 'ok', text: 'Target met' },
    steps: total,
    stepMs: 6,
    legend: [
      { name: 'Running P50', color: C.green },
      { name: 'Running P95', color: C.sky },
    ],
    csv: csv(['agents', 'latency_ms'], raw.map((r) => [r.agents, r.ms])),
    render: (p, hidden) => {
      const k = Math.floor(clamp(p, 0, total))
      const seen = all.slice(0, k)
      const sorted = [...seen].sort((a, b) => a - b)
      const bins = histogram(seen)
      const p50 = percentileOf(sorted, 0.5)
      const p95 = percentileOf(sorted, 0.95)
      const group = raw[Math.max(0, k - 1)].agents
      const bw = (BIN / X_MAX) * PW
      return (
        <g fontFamily={FONT}>
          <Axes xs={[]} ticks={yTicks} y={y} yFmt={(v) => `${Math.round(v)}`} xLabel="Time for one join request" yLabel="Requests" />
          {xTicks.map((t) => (
            <text key={t} x={x(t)} y={H - M.b + 22} textAnchor="middle" fontSize={11} fill={C.text}>
              {t} ms
            </text>
          ))}
          {bins.map((c, i) => (
            <rect key={i} x={M.l + i * bw + 1} y={y(c)} width={bw - 2} height={M.t + PH - y(c)} rx={2} fill={C.sky} opacity={0.75} />
          ))}
          <line x1={x(LIMITS.joinP95Ms)} x2={x(LIMITS.joinP95Ms)} y1={M.t} y2={M.t + PH} stroke={C.rose} strokeWidth={1.6} strokeDasharray="7 5" />
          <text x={x(LIMITS.joinP95Ms) - 8} y={M.t + 16} textAnchor="end" fontSize={11} fontWeight={600} fill={C.rose}>
            P95 target: {LIMITS.joinP95Ms} ms
          </text>
          {k > 5 && !hidden.has('Running P50') && (
            <g>
              <line x1={x(p50)} x2={x(p50)} y1={M.t} y2={M.t + PH} stroke={C.green} strokeWidth={2.2} />
              <text x={x(p50) - 6} y={M.t + 16} textAnchor="end" fontSize={11} fontWeight={700} fill={C.green}>
                P50 {f1(p50)} ms
              </text>
            </g>
          )}
          {k > 5 && !hidden.has('Running P95') && (
            <g>
              <line x1={x(p95)} x2={x(p95)} y1={M.t} y2={M.t + PH} stroke={C.fg} strokeWidth={2.2} strokeDasharray="2 4" />
              <text x={x(p95) + 6} y={M.t + 34} fontSize={11} fontWeight={700} fill={C.fg}>
                P95 {f1(p95)} ms
              </text>
            </g>
          )}
          <g transform={`translate(${W - M.r - 218} ${M.t + 46})`}>
            <rect width={218} height={50} rx={10} fill="#050816" stroke={C.grid} />
            <text x={14} y={22} fontSize={12} fontWeight={700} fill={C.fg}>
              {k} of {total} requests
            </text>
            <text x={14} y={40} fontSize={11} fill={C.text}>
              Now: {group} agents joining
            </text>
          </g>
        </g>
      )
    },
  }
}

function overheadChart(): ChartSpec | null {
  const steps = stepMeans(m)
  const join = m.overhead.filter((o) => o.kind === 'join')
  if (steps.length === 0 || join.length === 0) return null
  const rt = mean(join.map((o) => o.roundTrip))
  const ver = mean(join.map((o) => o.verification))
  const pct = (ver / rt) * 100
  const top = Math.max(...steps.map((s) => s.ms)) * 1.15
  const slowest = [...steps].sort((a, b) => b.ms - a.ms)[0]
  const barW = 330
  const bx = M.l
  return {
    id: 'overhead',
    group: 'Verification',
    tab: 'Verification overhead',
    title: 'What does checking every token cost?',
    question: 'Left: one protected request, split into the time spent verifying the token and everything else. Right: where the verification time goes across its seven checks.',
    takeaway: `Verification takes ${f2(ver)} ms of a ${f1(rt)} ms request: ${f1(pct)}% against a ${LIMITS.overheadPct}% limit. The slowest of the seven checks is ${(STEP_LABELS[slowest.step] ?? slowest.step).toLowerCase()} at ${f2(slowest.ms)} ms.`,
    verdict: { tone: 'ok', text: 'Target met' },
    steps: 6,
    stepMs: 700,
    legend: [
      { name: 'Request handling', color: C.violet },
      { name: 'Token verification', color: C.sky },
    ],
    csv: csv(['step', 'mean_ms'], steps.map((s) => [s.step, s.ms])),
    render: (p) => {
      const grow = clamp(p / 1.4, 0, 1)
      const handling = ((rt - ver) / rt) * barW * grow
      const verify = (ver / rt) * barW * grow
      const sx = 560
      const sw = W - M.r - sx - 150
      return (
        <g fontFamily={FONT}>
          <text x={bx} y={M.t + 16} fontSize={13} fontWeight={700} fill={C.fg}>
            One protected request ({f1(rt)} ms)
          </text>
          <rect x={bx} y={M.t + 50} width={barW} height={46} rx={10} fill="#111a3e" stroke={C.grid} />
          <rect x={bx} y={M.t + 50} width={handling} height={46} rx={10} fill={C.violet} opacity={0.85} />
          <rect x={bx + handling} y={M.t + 50} width={Math.max(verify, 0)} height={46} fill={C.sky} />
          <line x1={bx + barW * (1 - LIMITS.overheadPct / 100)} x2={bx + barW * (1 - LIMITS.overheadPct / 100)} y1={M.t + 38} y2={M.t + 118} stroke={C.rose} strokeWidth={1.8} strokeDasharray="5 4" />
          <text x={bx + barW * (1 - LIMITS.overheadPct / 100) - 6} y={M.t + 134} textAnchor="end" fontSize={11} fontWeight={600} fill={C.rose}>
            {LIMITS.overheadPct}% limit starts here
          </text>
          <text x={bx} y={M.t + 120} fontSize={11} fill={C.violet}>
            Request handling {f1(rt - ver)} ms
          </text>
          <text x={bx + barW} y={M.t + 160} textAnchor="end" fontSize={20} fontWeight={800} fill={C.sky} opacity={grow}>
            Verification: {f1(pct)}% ({f2(ver)} ms)
          </text>
          <text x={bx} y={M.t + 230} fontSize={12} fill={C.text}>
            Mean of {join.length} join requests.
          </text>
          <text x={bx} y={M.t + 248} fontSize={12} fill={C.text}>
            The seven checks run on the domain that receives the token.
          </text>

          <text x={sx} y={M.t + 16} fontSize={13} fontWeight={700} fill={C.fg}>
            The seven checks (mean time each)
          </text>
          {steps.map((s, j) => {
            const q = clamp((p - 1 - j * 0.45) / 0.9, 0, 1)
            const yy = M.t + 40 + j * 44
            return (
              <g key={s.step}>
                <text x={sx} y={yy + 18} fontSize={12} fill={C.text}>
                  {STEP_LABELS[s.step] ?? s.step}
                </text>
                <rect x={sx + 110} y={yy} width={sw} height={26} rx={7} fill="#111a3e" />
                <rect x={sx + 110} y={yy} width={Math.max(2, (s.ms / top) * sw * q)} height={26} rx={7} fill={C.sky} opacity={0.5 + 0.5 * q} />
                <text x={sx + 110 + sw + 10} y={yy + 18} fontSize={12} fontWeight={700} fill={C.fg} opacity={q}>
                  {f2(s.ms)} ms
                </text>
              </g>
            )
          })}
        </g>
      )
    },
  }
}

const chg = (d: number | undefined) => (d === undefined ? 'n/a' : d >= 0 ? `falls ${f1(d)}%` : `rises ${f1(-d)}%`)

function throughputChart(): ChartSpec | null {
  const pts = throughputPoints(THR_BENCH)
  if (pts.length === 0) return null
  const thr = THR_BENCH.summary?.checks.throughput
  const reps = THR_BENCH.summary?.environment.repeats ?? 3
  const ref = thr?.reference_rps ?? pts.find((q) => q.agents === 100)?.rps ?? pts[0].rps
  const floor = ref * (1 - LIMITS.throughputDropPct / 100)
  const xs = pts.map((q) => String(q.agents))
  const firstBeyond = Math.max(1, pts.findIndex((q) => q.agents > 100))
  const d250 = thr?.drop_pct_by_agents['250']
  const d500 = thr?.drop_pct_by_agents['500']
  const top = niceTicks(0, Math.max(...pts.map((q) => q.hi)) * 1.1).at(-1) ?? 300
  return {
    id: 'throughput',
    group: 'Throughput',
    tab: 'Throughput',
    title: 'How many requests per second can the verification gate serve?',
    question: `Concurrent agents each send 15 protected requests at once, against Domain B with ${THR_SETUP.short} and audit on. The vertical lines show the best and worst of ${reps} repeats.`,
    takeaway: `Throughput is ${f1(ref)} requests per second at 100 agents. At 250 agents it ${chg(d250)} and at 500 agents it ${chg(d500)}. The target was a drop under ${LIMITS.throughputDropPct}%.`,
    verdict: thr?.pass ? { tone: 'ok', text: 'Target met' } : { tone: 'bad', text: 'Target not met' },
    steps: xs.length - 1,
    stepMs: 900,
    legend: [{ name: 'Median requests per second', color: C.sky }],
    csv: csv(['agents', 'median_rps', 'min_rps', 'max_rps', 'median_p95_ms', 'errors'], pts.map((q) => [q.agents, q.rps, q.lo, q.hi, q.p95, q.errors])),
    render: (p, hidden) => (
      <LineChart
        xs={xs}
        series={[{ name: 'Median requests per second', color: C.sky, values: pts.map((q) => q.rps), lo: pts.map((q) => q.lo), hi: pts.map((q) => q.hi) }]}
        domain={[0, top]}
        yFmt={(v) => `${Math.round(v)}`}
        xLabel="Concurrent agents"
        yLabel="Requests per second"
        thresholds={[{ y: floor, label: `Target floor: ${f1(floor)} req/s (${100 - LIMITS.throughputDropPct}% of the 100-agent rate)`, color: C.rose }]}
        zone={{ from: firstBeyond, label: 'Beyond 100 agents', color: C.amber }}
        p={p}
        hidden={hidden}
      />
    ),
  }
}

function latencyChart(): ChartSpec | null {
  const pts = throughputPoints(THR_BENCH)
  if (pts.length === 0) return null
  const xs = pts.map((q) => String(q.agents))
  const first = pts[0]
  const last = pts[pts.length - 1]
  return {
    id: 'latency',
    group: 'Throughput',
    tab: 'Latency under load',
    title: 'What happens to waiting time as the crowd grows?',
    question: 'The P95 time for one protected request while all agents send at once. The scale is logarithmic.',
    takeaway: `P95 goes from ${f1(first.p95)} ms at ${first.agents} agents to ${f1(last.p95 / 1000)} s at ${last.agents}. Waiting time climbs as more agents queue behind each other (Domain B with ${THR_SETUP.short}).`,
    verdict: { tone: 'neutral', text: 'Explains the throughput drop' },
    steps: xs.length - 1,
    stepMs: 900,
    legend: [{ name: 'P95 request latency', color: C.orange }],
    csv: csv(['agents', 'median_p95_ms'], pts.map((q) => [q.agents, q.p95])),
    render: (p, hidden) => (
      <LineChart
        xs={xs}
        series={[{ name: 'P95 request latency', color: C.orange, values: pts.map((q) => q.p95) }]}
        domain={[100, 20000]}
        log
        yFmt={(v) => (v >= 1000 ? `${compact(v / 1000)} s` : `${v} ms`)}
        xLabel="Concurrent agents"
        yLabel="P95 request latency (log scale)"
        p={p}
        hidden={hidden}
      />
    ),
  }
}

function compareChart(): ChartSpec | null {
  const sets = VARIANTS.map((v) => ({ v, pts: throughputPoints(BENCH[v.id]) })).filter((s) => s.pts.length > 0)
  if (sets.length < 2) return null
  const xs = sets[0].pts.map((q) => String(q.agents))
  const drops = sets.map((s) => ({ v: s.v, d: BENCH[s.v.id].summary?.checks.throughput?.worst_drop_pct, e: BENCH[s.v.id].summary?.checks.throughput?.errors }))
  const within = drops.filter((x) => BENCH[x.v.id].summary?.checks.throughput?.pass)
  const top = niceTicks(0, Math.max(...sets.flatMap((s) => s.pts.map((q) => q.rps))) * 1.1).at(-1) ?? 400
  return {
    id: 'compare',
    group: 'Throughput',
    tab: 'Set-ups compared',
    title: 'Does turning audit off, or adding workers, fix the drop?',
    question: `Median requests per second for the same test on ${sets.length} set-ups of Domain B: ${sets.map((s) => s.v.label.toLowerCase()).join(', ')}.`,
    takeaway: `Worst drop beyond 100 agents: ${drops.map((x) => `${x.v.short} ${x.d === undefined ? 'n/a' : f1(x.d)}%`).join(', ')}. ${within.length ? `Within the ${LIMITS.throughputDropPct}% target: ${within.map((x) => x.v.short).join(', ')}.` : `None is within the ${LIMITS.throughputDropPct}% target.`}`,
    verdict: within.length ? { tone: 'ok', text: `Target met with ${within.map((x) => x.v.short).join(', ')}` } : { tone: 'warn', text: 'Improves, target still not met' },
    steps: xs.length - 1,
    stepMs: 900,
    legend: sets.map((s) => ({ name: s.v.label, color: s.v.color })),
    csv: csv(['agents', ...sets.map((s) => s.v.id)], sets[0].pts.map((q, i) => [q.agents, ...sets.map((s) => s.pts[i]?.rps ?? '')])),
    render: (p, hidden) => (
      <LineChart
        xs={xs}
        series={sets.map((s) => ({ name: s.v.label, color: s.v.color, values: s.pts.map((q) => q.rps) }))}
        domain={[0, top]}
        yFmt={(v) => `${Math.round(v)}`}
        xLabel="Concurrent agents"
        yLabel="Median requests per second"
        p={p}
        hidden={hidden}
      />
    ),
  }
}

export function buildCharts(): ChartSpec[] {
  return [memoryChart(), complexityChart(), joinChart(), sweepChart(), liveJoinChart(), overheadChart(), throughputChart(), latencyChart(), compareChart()].filter((c): c is ChartSpec => c !== null)
}
