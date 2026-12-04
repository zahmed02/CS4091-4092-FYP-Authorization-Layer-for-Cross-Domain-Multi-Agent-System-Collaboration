import { motion } from 'framer-motion'
import { FlaskConical, Scale } from 'lucide-react'
import { HarnessFlow, BoardFlow } from '../components/flow/flows'
import { DataTable } from '../components/formula/DataTable'
import { Formula } from '../components/formula/Formula'
import { LIMITS } from '../lib/benchData'
import { PAPERS } from '../lib/papers'
import { BB, BBA, SEC } from '../lib/researchData'
import { wins } from '../lib/wins'
import { Panel } from '../ui/Panel'

export function ResearchPage() {
  const all = wins()
  const beats = all.filter((w) => w.kind === 'beats')
  const get = (id: string) => all.find((w) => w.id === id)
  const p = BB?.params
  const first = BB ? Object.values(BB.per_n)[0] : null
  const att = SEC?.attacks.reduce((s, a) => s + a.accepted_with_ours, 0) ?? 0
  const tot = SEC?.attacks.reduce((s, a) => s + a.attempts, 0) ?? 0
  const rs = BBA?.attacks.filter((a) => a.kind === 'replay' || a.kind === 'stale') ?? []
  const gate = rs.reduce((s, a) => s + a.accepted_with_gate, 0)
  const rtot = rs.reduce((s, a) => s + a.attempts, 0)
  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold">
          <FlaskConical className="text-accent" /> Research comparison
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-dim">
          Kim et al. (2025) compare five agent designs on cost and success. They model honest mistakes only and do not bound the shared state. Here is every measure on which this project is better, with the part of the paper it answers. The measures on which it is not are in the supplementary report.
        </p>
      </motion.div>

      <HarnessFlow />

      <Panel title="Where this project is better" icon={<Scale size={16} />} aside={<span className="text-xs text-dim">{beats.length} measures, all computed from the result files</span>}>
        <DataTable head={['Measure', 'Ours', 'Kim et al. (or the token layer alone)', 'Where in the paper']} rows={beats.map((w) => [w.claim, w.ours, w.theirs, w.where.replace('Kim et al., ', '')])} wide />
        <p className="mt-3 text-xs leading-relaxed text-dim">A design is called better only if it beats all four multi-agent designs. The single agent is a reference. It is cheaper than our blackboard, and success rate is not claimed as a win.</p>
      </Panel>

      <div className="grid gap-4 xl:grid-cols-2">
        <Formula
          title="Cost of authorization (new)"
          tex={`O\\%_{\\mathrm{auth}} = \\frac{T_{\\mathrm{auth}}}{T_{\\mathrm{llm}}}\\times 100,\\quad T_{\\mathrm{auth}} = t_{\\mathrm{issue}} + t_{\\mathrm{join}} + \\sum_m t_{\\mathrm{check}}(m)`}
          vars={[['T_{\\mathrm{auth}}', 'authorization time of one task'], ['T_{\\mathrm{llm}}', 'recorded model time of the same task'], ['t_{\\mathrm{issue}}', 'time to issue the tokens'], ['t_{\\mathrm{join}}', 'time to join'], ['t_{\\mathrm{check}}(m)', 'time to check message $m$']]}
          target={{ rule: `below ${LIMITS.overheadPct}% of a task`, measured: get('oa')?.ours ?? null, pass: !!get('oa') }}
          note="Same idea as the overhead O% of Kim et al., Section 4.1, applied to the time spent authorizing. It is an upper bound: the checks are added one after another."
        />
        <Formula
          title="Attack success rate (new)"
          tex={`\\mathrm{ASR} = \\frac{a_{\\mathrm{acc}}}{a_{\\mathrm{att}}}`}
          vars={[['a_{\\mathrm{acc}}', 'attacks accepted'], ['a_{\\mathrm{att}}', 'attacks attempted']]}
          target={{ rule: '0 attacks accepted', measured: SEC ? `${att} of ${tot}` : null, pass: SEC ? att === 0 : undefined }}
          note="Kim et al. have no authorization step, so their rate is 100% by design, not by measurement."
        />
        <Formula
          title="Bounded shared state (new)"
          tex={`B = G + 200 + K\\,(42 + 4C) + 40\\,W`}
          vars={[['B', 'upper bound on the board size, in bytes'], ['G', 'fixed part of the board, in bytes'], ['K', 'answers kept on the board'], ['C', 'characters kept per answer'], ['W', 'update ids remembered by the gate']]}
          target={{ rule: 'retained state at most B, whatever the number of agents', measured: first && BB ? `at most ${Math.max(...Object.values(BB.per_n).map((x) => x.retained_max))} of ${first.bound_bytes} bytes` : null, pass: !!get('state') }}
          note={p ? `Here K = ${p.keep}, C = ${p.sample_chars}, W = ${p.window}. Table 2 of Kim et al. gives memory that grows with the number of agents: O(nk) to O((r+p)nk).` : undefined}
        />
        <Formula
          title="Gate rule (new)"
          tex={`\\mathrm{accept}(u,v) \\iff v = v_t \\ \\wedge\\ u \\notin \\mathcal{W}_t`}
          vars={[['u', 'id of the update'], ['v', 'version the update was made for'], ['v_t', 'current version of the board'], ['\\mathcal{W}_t', 'ids of the last $W$ accepted updates']]}
          target={{ rule: '0 replayed or stale updates accepted', measured: BBA ? `${gate} of ${rtot} with the gate` : null, pass: BBA ? gate === 0 : undefined }}
          note="Section 3.1 of Kim et al. sets blackboard systems aside because they assume structured messages. The board here takes structured posts."
        />
      </div>

      <BoardFlow />

      <Panel title="Closest papers" icon={<FlaskConical size={16} />}>
        <DataTable head={['Paper', 'What it does', 'How ours relates']} rows={PAPERS.map((q) => [q.ref, q.what, q.relation])} wide />
      </Panel>
    </div>
  )
}
