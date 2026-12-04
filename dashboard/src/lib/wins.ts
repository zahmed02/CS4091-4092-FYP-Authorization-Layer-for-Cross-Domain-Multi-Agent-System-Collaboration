import { CHECKS, LIMITS, THR_SETUP } from './benchData'
import { ARCH, BB, BBA, SEC, published, ns } from './researchData'

/** A result that is kept on the pages: a proposal target that is met, or a measure on which this project beats Kim et al. */
export interface Win {
  id: string
  kind: 'target' | 'beats'
  claim: string
  ours: string
  theirs: string
  where: string
}

const f = (x: number, d = 0) => x.toFixed(d)
const MAS = ARCH.filter((a) => a !== 'sas')

/** Every row is computed from the result files and is listed only if the condition holds. Nothing that is not a win is returned. */
export function wins(): Win[] {
  const out: Win[] = []
  const c = CHECKS
  if (c?.memory_scaling?.pass) out.push({ id: 'mem', kind: 'target', claim: 'Server memory as agents grow', ours: `${f(c.memory_scaling.worst_abs_change_pct, 2)}% worst change`, theirs: `within ${LIMITS.memoryPct}%`, where: 'Proposal target 1' })
  if (c?.join_latency?.pass) out.push({ id: 'join', kind: 'target', claim: 'Join time, 95th percentile', ours: `${f(c.join_latency.worst_p95_ms, 1)} ms`, theirs: `under ${LIMITS.joinP95Ms} ms`, where: 'Proposal target 2' })
  if (c?.verification_overhead?.pass) out.push({ id: 'ver', kind: 'target', claim: 'Share of a request spent verifying', ours: `${f(c.verification_overhead.overhead_pct, 1)}%`, theirs: `under ${LIMITS.overheadPct}%`, where: 'Proposal target 3' })
  if (c?.throughput?.pass) out.push({ id: 'thr', kind: 'target', claim: 'Throughput drop beyond 100 agents', ours: `${f(c.throughput.worst_drop_pct, 1)}% (${THR_SETUP.short})`, theirs: `under ${LIMITS.throughputDropPct}%`, where: 'Proposal target 4' })

  const sec = SEC
  if (sec) {
    const att = sec.attacks.reduce((s, a) => s + a.accepted_with_ours, 0)
    const tot = sec.attacks.reduce((s, a) => s + a.attempts, 0)
    if (att === 0) out.push({ id: 'asr', kind: 'beats', claim: 'Attacks accepted from a compromised agent', ours: `${att} of ${tot}`, theirs: 'every message delivered, no check (by design)', where: 'Kim et al., Section 3.1: only honest errors are modelled' })
    const bad = ARCH.reduce((s, a) => s + sec.overhead[a].rejected_legit, 0)
    const legit = ARCH.reduce((s, a) => s + sec.overhead[a].legit_actions, 0)
    if (bad === 0) out.push({ id: 'fp', kind: 'target', claim: 'Honest actions wrongly refused', ours: `${bad} of ${legit}`, theirs: 'none', where: 'Our target: zero' })
    const med = ARCH.map((a) => sec.overhead[a].overhead_pct_median ?? sec.overhead[a].overhead_pct)
    if (Math.max(...med) < LIMITS.overheadPct) out.push({ id: 'oa', kind: 'target', claim: 'Time the layer adds to a real task', ours: `${f(Math.min(...med), 1)}% to ${f(Math.max(...med), 1)}%`, theirs: `under ${LIMITS.overheadPct}%`, where: 'Kim et al., Section 4.1, overhead O%, applied to a new cost' })
  }
  if (BBA) {
    const rs = BBA.attacks.filter((a) => a.kind === 'replay' || a.kind === 'stale')
    const tot = rs.reduce((s, a) => s + a.attempts, 0)
    const layer = rs.reduce((s, a) => s + a.accepted_layer_alone, 0)
    const gate = rs.reduce((s, a) => s + a.accepted_with_gate, 0)
    if (rs.length && gate === 0 && layer > 0) out.push({ id: 'gate', kind: 'beats', claim: 'Replayed and stale messages accepted', ours: `${gate} of ${tot} with the gate`, theirs: `${layer} of ${tot} with the token alone`, where: 'Kim et al., Section 3.1: blackboards judged hard to apply to language agents' })
  }
  const pub = published()
  const keys = ns()
  if (pub && BB && keys.length) {
    const per = BB.per_n
    const first = per[keys[0]]
    const n = first.agents
    const best = (g: (s: { tokens: number; calls: number; success: number; efficiency: number | null }) => number, low: boolean) => (low ? Math.min : Math.max)(...MAS.map((a) => g({ ...pub[a], efficiency: pub[a].efficiency })))
    const rows: [string, string, number, number, boolean, (v: number) => string, string][] = [
      ['tok', 'Tokens per task', first.tokens, best((s) => s.tokens, true), true, (v) => f(v), 'Kim et al., Section 4.4, Table 5'],
      ['cal', 'Model calls per task', first.calls, best((s) => s.calls, true), true, (v) => f(v, 1), 'Kim et al., Section 4.1, overhead $O\\%$'],
      ['eff', 'Efficiency $E_c$', first.efficiency ?? 0, best((s) => s.efficiency ?? 0, false), false, (v) => f(v, 2), 'Kim et al., Section 4.1, Table 5'],
      ['yld', 'Success per million tokens', (first.success / first.tokens) * 1e6, best((s) => (s.success / s.tokens) * 1e6, false), false, (v) => f(v), 'Kim et al., Table 5, success per 1000 tokens'],
    ]
    for (const [id, claim, o, b, low, fmt, where] of rows) {
      if (low ? o < b : o > b) out.push({ id, kind: 'beats', claim: `${claim}, ${n} agents`, ours: fmt(o), theirs: `${fmt(b)} (best of the four multi-agent designs)`, where })
    }
    const p1 = BB.predictions?.find((p) => p.id === 'P1')
    if (p1?.verdict === 'held') {
      const max = Math.max(...keys.map((k) => per[k].retained_max))
      out.push({ id: 'state', kind: 'beats', claim: 'Shared state against a bound that does not depend on the agents', ours: `at most ${f(max)} of ${f(first.bound_bytes)} bytes`, theirs: 'grows with the agents, $O(nk)$ to $O((r+p)nk)$', where: 'Kim et al., Section 3.1, Table 2, memory complexity' })
    }
  }
  return out
}
