import { BENCH, CHECKS, LIMITS, THR_BENCH, THR_SETUP } from '../../lib/benchData'
import { ARCH, BB, BBA, SEC, SHORT, published, ns } from '../../lib/researchData'
import type { Arch } from '../../lib/researchData'

/** beats = better than the published designs. meets = our own target met. short = not a win. cost = the price paid. */
export type Outcome = 'beats' | 'meets' | 'short' | 'cost'
export type Area = 'targets' | 'security' | 'success' | 'cost' | 'state'

export interface VerdictRow {
  id: string
  area: Area
  what: string
  ours: string
  theirs: string
  outcome: Outcome
  why: string
}

const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`
const f = (x: number, d = 0) => x.toFixed(d)

/** Which set-up the throughput verdict was measured on, and what the other set-ups gave. All read from the result files. */
function throughputWhy(pass: boolean): string {
  const drop = (v: 'main' | 'workers-4' | 'workers-8') => BENCH[v].summary?.checks.throughput?.worst_drop_pct
  const others = ([['1 worker', 'main'], ['4 workers', 'workers-4']] as const)
    .filter(([, id]) => id !== THR_BENCH.variant && drop(id) !== undefined)
    .map(([label, id]) => `${label} ${f(drop(id) as number, 1)}%`)
  const base = `${pass ? 'Within the limit' : 'Over the limit'} with ${THR_SETUP.short} of Domain B (audit on), measured on one machine.`
  return others.length ? `${base} Worst drop with ${others.join(', ')}.` : base
}

/** Every row is computed from the result files. Nothing is typed in. */
export function verdictRows(): VerdictRow[] {
  const rows: VerdictRow[] = []

  const c = CHECKS
  if (c?.memory_scaling) {
    const m = c.memory_scaling
    rows.push({ id: 't-mem', area: 'targets', what: 'Server memory as agents grow', ours: `${f(m.worst_abs_change_pct, 2)}% worst change`, theirs: `target: within ±${LIMITS.memoryPct}%`, outcome: m.pass ? 'meets' : 'short', why: `Redis held ${m.redis_keys_min_max.join(' to ')} keys at every size: nothing is stored per agent.` })
  }
  if (c?.join_latency) {
    const j = c.join_latency
    rows.push({ id: 't-join', area: 'targets', what: 'Time to join a task (P95)', ours: `${f(j.worst_p95_ms, 1)} ms worst`, theirs: `target: under ${LIMITS.joinP95Ms} ms`, outcome: j.pass ? 'meets' : 'short', why: `${j.join_errors} join errors in the run.` })
  }
  if (c?.verification_overhead) {
    const v = c.verification_overhead
    rows.push({ id: 't-ver', area: 'targets', what: 'Share of a request spent verifying', ours: `${f(v.overhead_pct, 1)}%`, theirs: `target: under ${LIMITS.overheadPct}%`, outcome: v.pass ? 'meets' : 'short', why: `${v.mean_verification_ms.toFixed(2)} ms of ${v.mean_join_round_trip_ms.toFixed(1)} ms per request.` })
  }
  if (c?.throughput) {
    const t = c.throughput
    rows.push({ id: 't-thr', area: 'targets', what: 'Throughput drop beyond 100 agents', ours: `${f(t.worst_drop_pct, 1)}% worst drop`, theirs: `target: under ${LIMITS.throughputDropPct}%`, outcome: t.pass ? 'meets' : 'short', why: throughputWhy(t.pass) })
  }

  const sec = SEC
  if (sec) {
    const att = sec.attacks.reduce((s, a) => s + a.accepted_with_ours, 0)
    const tot = sec.attacks.reduce((s, a) => s + a.attempts, 0)
    rows.push({ id: 's-att', area: 'security', what: 'Attacks accepted (5 kinds, one agent compromised)', ours: `${att} of ${tot}`, theirs: '100%, by design (they have no check)', outcome: att === 0 ? 'beats' : 'short', why: 'The published designs deliver every message, so their rate is by design, not measured.' })
    const bad = ARCH.reduce((s, a) => s + sec.overhead[a].rejected_legit, 0)
    const legit = ARCH.reduce((s, a) => s + sec.overhead[a].legit_actions, 0)
    rows.push({ id: 's-leg', area: 'security', what: 'Honest actions wrongly refused', ours: `${bad} of ${legit}`, theirs: 'none refused, none checked', outcome: bad === 0 ? 'meets' : 'short', why: 'Every join and every message of every task passed through the real backend.' })
    const med = ARCH.map((a) => sec.overhead[a].overhead_pct_median ?? sec.overhead[a].overhead_pct)
    rows.push({ id: 's-ovh', area: 'security', what: 'Time the layer adds to a task (typical)', ours: `${f(Math.min(...med), 1)}% to ${f(Math.max(...med), 1)}%`, theirs: '0%, they pay nothing and protect nothing', outcome: 'cost', why: 'An upper bound: checks are added one after another and both domains share one machine.' })
  }
  const bba = BBA
  if (bba) {
    const by = (k: string) => bba.attacks.find((a) => a.kind === k)
    const rs = bba.attacks.filter((a) => a.kind === 'replay' || a.kind === 'stale')
    if (rs.length) {
      const att = rs.reduce((s, a) => s + a.attempts, 0)
      const layer = rs.reduce((s, a) => s + a.accepted_layer_alone, 0)
      const gate = rs.reduce((s, a) => s + a.accepted_with_gate, 0)
      rows.push({ id: 's-rep', area: 'security', what: 'Replayed or out-of-date message with a valid token: the FYP today', ours: `${layer} of ${att} accepted`, theirs: '100% accepted (no check at all)', outcome: layer === 0 ? 'meets' : 'short', why: 'The token is still valid, so the token layer alone lets the old message in.' })
      rows.push({ id: 's-gate', area: 'security', what: 'The same attacks with the blackboard gate', ours: `${gate} of ${att} accepted`, theirs: '100% accepted (no check at all)', outcome: gate === 0 ? 'beats' : 'short', why: 'The gate is benchmark-side code. It is not in the FYP backend yet.' })
    }
    const old = by('replay_old')
    if (old)
      rows.push({ id: 's-old', area: 'security', what: `Replay older than the last ${bba.window} updates, with the gate`, ours: `${old.accepted_with_gate} of ${old.attempts} accepted`, theirs: '100% accepted (no check at all)', outcome: old.accepted_with_gate === 0 ? 'beats' : 'short', why: 'The gate only remembers a window of update ids. An older replay gets through. A longer window or a per-token counter would close it.' })
  }

  const pub = published()
  const keys = ns()
  if (pub && BB && keys.length) {
    const per = BB.per_n
    const best = keys.map((k) => per[k]).sort((a, b) => b.success - a.success || a.agents - b.agents)[0]
    const first = per[keys[0]]
    const topArch = [...ARCH].sort((a, b) => pub[b].success - pub[a].success)[0]
    const topPub = pub[topArch]
    const inside = best.success_wilson_lo <= topPub.success && topPub.success <= best.success_wilson_hi
    rows.push({ id: 'c-suc', area: 'success', what: 'Tasks solved, against the best published design', ours: `${pct(best.success)} (${best.agents} agents)`, theirs: `${pct(topPub.success)} ${SHORT[topArch]}`, outcome: best.success > topPub.success && best.success_wilson_lo > topPub.success ? 'beats' : 'short', why: `${best.successes} of ${best.tasks} against ${topPub.successes} of ${topPub.tasks}. ${inside ? 'The ranges overlap, so no difference is proven either way.' : 'The gap is outside the range.'}` })
    rows.push({ id: 'c-sas', area: 'success', what: 'Tasks solved, against the single agent', ours: `${best.successes} of ${best.tasks}`, theirs: `${pub.sas.successes} of ${pub.sas.tasks}`, outcome: best.successes > pub.sas.successes ? 'beats' : 'short', why: 'Splitting the work did not solve more tasks than one agent checking itself.' })
    const orch = Math.min(pub.centralized.tokens, pub.hybrid.tokens)
    rows.push({ id: 'c-orch', area: 'cost', what: 'Tokens per task, against the orchestrated designs', ours: f(first.tokens), theirs: `${f(orch)} (Centralized and Hybrid, the cheaper one)`, outcome: first.tokens < orch ? 'beats' : 'short', why: first.tokens < orch ? `${((1 - first.tokens / orch) * 100).toFixed(0)}% fewer tokens at ${first.agents} agents.` : 'Not cheaper.' })
    const cheap = [...ARCH].sort((a, b) => pub[a].tokens - pub[b].tokens)[0]
    rows.push({ id: 'c-cheap', area: 'cost', what: 'Tokens per task, against the cheapest design', ours: f(first.tokens), theirs: `${f(pub[cheap].tokens)} ${SHORT[cheap]}`, outcome: first.tokens < pub[cheap].tokens ? 'beats' : 'short', why: first.tokens < pub[cheap].tokens ? 'Cheapest of all.' : `${((first.tokens / pub[cheap].tokens - 1) * 100).toFixed(0)}% more than ${SHORT[cheap].toLowerCase()}.` })
    const ec = Math.max(...keys.map((k) => per[k].efficiency ?? 0))
    const ecTop = [...ARCH].sort((a: Arch, b: Arch) => pub[b].efficiency - pub[a].efficiency)[0]
    rows.push({ id: 'c-ec', area: 'cost', what: 'Efficiency Ec (success per unit of calls)', ours: f(ec, 2), theirs: `${f(pub[ecTop].efficiency, 2)} ${SHORT[ecTop]}`, outcome: ec > pub[ecTop].efficiency ? 'beats' : 'short', why: 'Higher is better. Extra calls only pay off when they raise success.' })
    const p1 = BB.predictions?.find((p) => p.id === 'P1')
    if (p1) {
      const max = Math.max(...keys.map((k) => per[k].retained_max))
      rows.push({ id: 'b-state', area: 'state', what: 'Shared state stays under its computed bound', ours: `${f(max)} of ${f(first.bound_bytes)} bytes at most`, theirs: 'not measured per task', outcome: p1.verdict === 'held' ? 'meets' : 'short', why: 'The bound comes from the size limits alone, so it does not depend on the number of agents. The state still grows a little as more agents disagree.' })
    }
  }
  return rows
}
