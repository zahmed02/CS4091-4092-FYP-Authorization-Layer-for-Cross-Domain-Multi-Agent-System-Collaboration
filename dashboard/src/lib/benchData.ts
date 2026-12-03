/**
 * Reads the real benchmark output the harness wrote to <repo>/benchmarks/results.
 * Nothing here is typed in by hand: change the CSV files and the page changes.
 */

const files = import.meta.glob('../../../benchmarks/results/**/*.{csv,json}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

export type Variant = 'main' | 'audit-off' | 'workers-4' | 'workers-8'

export const VARIANTS: { id: Variant; label: string; short: string; color: string }[] = [
  { id: 'main', label: 'Audit on, 1 worker', short: 'Main run', color: '#38bdf8' },
  { id: 'audit-off', label: 'Audit off, 1 worker', short: 'Audit off', color: '#fbbf24' },
  { id: 'workers-4', label: 'Audit on, 4 workers', short: '4 workers', color: '#e879f9' },
  { id: 'workers-8', label: 'Audit on, 8 workers', short: '8 workers', color: '#34d399' },
]

type Cell = number | string | boolean
type Row = Record<string, Cell>

function parseCsv(text: string | undefined): Row[] {
  if (!text) return []
  const [head, ...lines] = text.trim().split(/\r?\n/)
  const cols = head.split(',')
  return lines
    .filter((l) => l.length > 0)
    .map((line) => {
      const cells = line.split(',')
      const row: Row = {}
      cols.forEach((c, i) => {
        const raw = cells[i] ?? ''
        const n = Number(raw)
        row[c] = raw === 'True' ? true : raw === 'False' ? false : raw !== '' && Number.isFinite(n) ? n : raw
      })
      return row
    })
}

function find(variant: Variant, name: string): string | undefined {
  const suffix = variant === 'main' ? `/results/${name}` : `/results/${variant}/${name}`
  const key = Object.keys(files).find((k) => k.endsWith(suffix))
  return key ? files[key] : undefined
}

export interface Summary {
  environment: {
    timestamp_utc: string
    python: string
    platform: string
    cpu_count: number
    sizes: number[]
    team_count?: number
    llm_tokens_used?: number
    sweep_agents?: number
    per_agent?: number
    repeats?: number
  }
  server_domain_b?: { audit_verifications: boolean; workers_seen?: number; workers_requested?: number }
  token_size_bytes?: number
  token_issue_ms_mean?: number
  total_run_seconds?: number
  join_sweep_p95_ms_by_rate?: Record<string, number>
  checks: {
    memory_scaling?: { target: string; worst_abs_change_pct: number; rss_growth_first_to_last_mib: number; redis_keys_min_max: [number, number]; pass: boolean }
    join_latency?: { target: string; worst_p95_ms: number; join_errors: number; sweep_max_rate_with_p95_under_limit: number; sweep_p95_ms_by_rate: Record<string, number>; pass: boolean }
    verification_overhead?: { target: string; overhead_pct: number; mean_verification_ms: number; mean_join_round_trip_ms: number; mean_health_round_trip_ms: number; pass: boolean }
    throughput?: { target: string; reference_rps: number; median_rps_by_agents: Record<string, number>; drop_pct_by_agents: Record<string, number>; worst_drop_pct: number; errors: number; pass: boolean }
  }
}

export interface Bench {
  variant: Variant
  summary: Summary | null
  memory: Row[]
  joinSummary: Row[]
  joinRaw: { agents: number; ms: number }[]
  sweep: Row[]
  overhead: { kind: string; roundTrip: number; verification: number }[]
  steps: { order: number; step: string; ms: number }[]
  throughput: Row[]
}

function load(variant: Variant): Bench {
  const json = find(variant, 'summary.json')
  return {
    variant,
    summary: json ? (JSON.parse(json) as Summary) : null,
    memory: parseCsv(find(variant, 'memory_scaling.csv')),
    joinSummary: parseCsv(find(variant, 'join_latency_summary.csv')),
    joinRaw: parseCsv(find(variant, 'join_latency_raw.csv')).map((r) => ({ agents: Number(r.agents), ms: Number(r.latency_ms) })),
    sweep: parseCsv(find(variant, 'join_rate_sweep.csv')),
    overhead: parseCsv(find(variant, 'verification_overhead.csv')).map((r) => ({
      kind: String(r.kind),
      roundTrip: Number(r.round_trip_ms),
      verification: Number(r.verification_ms),
    })),
    steps: parseCsv(find(variant, 'verification_steps.csv')).map((r) => ({ order: Number(r.order), step: String(r.step), ms: Number(r.duration_ms) })),
    throughput: parseCsv(find(variant, 'throughput.csv')),
  }
}

export const BENCH: Record<Variant, Bench> = {
  main: load('main'),
  'audit-off': load('audit-off'),
  'workers-4': load('workers-4'),
  'workers-8': load('workers-8'),
}

/**
 * The throughput target is judged on the set-up built to carry the load: the 8-worker run
 * when its result folder exists, otherwise the main run. The other three targets come from
 * the main run. Every number is still read from the result files.
 */
export const THR_BENCH: Bench = BENCH['workers-8'].summary?.checks.throughput ? BENCH['workers-8'] : BENCH.main
export const THR_SETUP = VARIANTS.find((v) => v.id === THR_BENCH.variant)!
export const CHECKS: Summary['checks'] = {
  ...(BENCH.main.summary?.checks ?? {}),
  ...(THR_BENCH.summary?.checks.throughput ? { throughput: THR_BENCH.summary.checks.throughput } : {}),
}

export const HAS_DATA = BENCH.main.summary !== null

/** The proposal targets, the same numbers the harness checks against. */
export const LIMITS = { memoryPct: 5, joinP95Ms: 100, overheadPct: 15, throughputDropPct: 20 }

const num = (v: Cell | undefined): number => (typeof v === 'number' ? v : Number(v))

export function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

export interface ThroughputPoint {
  agents: number
  rps: number
  lo: number
  hi: number
  p95: number
  errors: number
}

/** One point per agent count: median of the repeats, with the min and max. */
export function throughputPoints(b: Bench): ThroughputPoint[] {
  const groups = new Map<number, Row[]>()
  for (const r of b.throughput) groups.set(num(r.agents), [...(groups.get(num(r.agents)) ?? []), r])
  return [...groups.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([agents, rows]) => {
      const rps = rows.map((r) => num(r.rps))
      return {
        agents,
        rps: median(rps),
        lo: Math.min(...rps),
        hi: Math.max(...rps),
        p95: median(rows.map((r) => num(r.p95_ms))),
        errors: rows.reduce((s, r) => s + num(r.errors), 0),
      }
    })
}

export interface StepMean {
  step: string
  ms: number
}

export function stepMeans(b: Bench): StepMean[] {
  const acc = new Map<string, { order: number; sum: number; n: number }>()
  for (const s of b.steps) {
    const a = acc.get(s.step) ?? { order: s.order, sum: 0, n: 0 }
    a.sum += s.ms
    a.n += 1
    acc.set(s.step, a)
  }
  return [...acc.entries()].sort((x, y) => x[1].order - y[1].order).map(([step, a]) => ({ step, ms: a.sum / a.n }))
}

export function mean(values: number[]): number {
  return values.length ? values.reduce((s, v) => s + v, 0) / values.length : 0
}

export const rowNum = num
