/**
 * Reads the research result files the benchmark commands wrote to
 * <repo>/benchmarks/results/research. Nothing here is typed in by hand.
 */

const raw = import.meta.glob('../../../benchmarks/results/research/*.json', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

function get<T>(name: string): T | null {
  const key = Object.keys(raw).find((k) => k.endsWith(`/${name}`))
  if (!key) return null
  try {
    return JSON.parse(raw[key]) as T
  } catch {
    return null
  }
}

export const ARCH = ['sas', 'independent', 'decentralized', 'centralized', 'hybrid'] as const
export type Arch = (typeof ARCH)[number]
export const SHORT: Record<Arch, string> = {
  sas: 'Single agent',
  independent: 'Independent',
  decentralized: 'Decentralized',
  centralized: 'Centralized',
  hybrid: 'Hybrid',
}

export interface RunSum {
  tasks: number
  successes: number
  success: number
  success_wilson_lo: number
  success_wilson_hi: number
  turns: number
  overhead_pct: number
  tokens: number
  efficiency: number
  message_density: number
}
export interface RunsFile {
  mock: boolean
  model: string
  tasks_done: number
  tasks_requested: number
  complete: boolean
  summary?: Record<Arch, RunSum>
  simulated?: Record<Arch, RunSum>
  simulated_tasks?: number
  paper: { turns: Record<Arch, number>; overhead_pct: Record<Arch, number>; success: Record<Arch, number>; efficiency: Record<Arch, number> }
  paper_source: string
}

export interface BBFive {
  tasks: number
  successes: number
  success: number
  calls: number
  overhead_pct: number
  tokens: number
  efficiency: number
  message_density: number
}
export interface BBPerN {
  agents: number
  tasks: number
  successes: number
  success: number
  success_wilson_lo: number
  success_wilson_hi: number
  calls: number
  overhead_pct: number | null
  tokens: number
  efficiency: number | null
  message_density: number
  retained_mean: number
  retained_max: number
  bound_bytes: number
  checker_rate: number
  vs: Record<string, { better: number; worse: number }>
}
export interface BBPred {
  id: string
  claim: string
  expected: string
  observed: string
  verdict: string
}
export interface BBFile {
  mock: boolean
  model: string
  complete: boolean
  tasks_paired: number
  tasks_requested: number
  per_n: Record<string, BBPerN>
  five: Record<Arch, BBFive> | null
  predictions?: BBPred[]
  params: { keep: number; sample_chars: number; window: number }
}
export interface BBAttackRow {
  kind: string
  what: string
  legit: boolean
  attempts: number
  accepted_layer_alone: number
  accepted_with_gate: number
  reasons: string[]
}
export interface BBAttackFile {
  trials: number
  window: number
  attacks: BBAttackRow[]
  note: string
  formula: string
}
export interface SecOver {
  agents: number
  messages: number
  issue_ms: number
  join_ms: number
  check_ms: number
  auth_ms: number
  llm_ms: number
  overhead_pct: number
  overhead_pct_median?: number
  overhead_pct_p95: number
  overhead_range?: [number, number]
  rejected_legit: number
  legit_actions: number
}
export interface SecAttack {
  kind: string
  what: string
  attempts: number
  accepted_with_ours: number
  asr_with_ours: number
  reason_codes: string[]
}
export interface SecFile {
  traces: { source: string; mock: boolean; tasks: number }
  overhead: Record<Arch, SecOver>
  attacks: SecAttack[]
  attack_trials: number
}

export const RUN = get<RunsFile>('llm_runs.json')
export const BB = get<BBFile>('blackboard_runs.json')
export const BBA = get<BBAttackFile>('blackboard_attacks.json')
export const SEC = get<SecFile>('secured.json')

export function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 0]
  const p = k / n
  const d = 1 + (z * z) / n
  const c = (p + (z * z) / (2 * n)) / d
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d
  return [Math.max(0, c - h), Math.min(1, c + h)]
}

/** The five published designs, on the tasks the blackboard also ran when there is a pairing. */
export function published(): Record<Arch, BBFive> | null {
  if (BB?.five) return BB.five
  if (RUN?.summary) {
    const out = {} as Record<Arch, BBFive>
    for (const a of ARCH) {
      const s = RUN.summary[a]
      out[a] = { tasks: RUN.tasks_done, successes: s.successes, success: s.success, calls: s.turns, overhead_pct: s.overhead_pct, tokens: s.tokens, efficiency: s.efficiency, message_density: s.message_density }
    }
    return out
  }
  return null
}

export const ns = (): string[] => (BB ? Object.keys(BB.per_n).sort((a, b) => Number(a) - Number(b)) : [])
export const isMock = (): boolean => Boolean(RUN?.mock || BB?.mock)
