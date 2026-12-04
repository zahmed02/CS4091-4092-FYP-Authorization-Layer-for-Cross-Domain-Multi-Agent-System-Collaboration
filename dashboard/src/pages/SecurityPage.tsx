import { motion } from 'framer-motion'
import { ShieldAlert } from 'lucide-react'
import { useMemo } from 'react'
import { AttackFlow } from '../components/flow/flows'
import { SECURITY_FOOTER, securityCharts } from '../components/bench/researchCharts'
import { DataTable } from '../components/formula/DataTable'
import { Formula } from '../components/formula/Formula'
import { LIMITS } from '../lib/benchData'
import { BBA, SEC } from '../lib/researchData'
import { wins } from '../lib/wins'
import { Panel } from '../ui/Panel'
import { Figures } from './Figure'
import { NoData } from './PageHeader'

export function SecurityPage() {
  const charts = useMemo(() => securityCharts(), [])
  if (!SEC) return <NoData what="security run" command="python -m app.benchmarks.research.secured" />
  const all = wins()
  const att = SEC.attacks.reduce((s, a) => s + a.accepted_with_ours, 0)
  const tot = SEC.attacks.reduce((s, a) => s + a.attempts, 0)
  const gate = BBA?.attacks.filter((a) => a.kind !== 'replay_old') ?? []
  const rs = gate.filter((a) => a.kind !== 'honest')
  const gAcc = rs.reduce((s, a) => s + a.accepted_with_gate, 0)
  const gTot = rs.reduce((s, a) => s + a.attempts, 0)
  const oa = all.find((w) => w.id === 'oa')
  const fp = all.find((w) => w.id === 'fp')
  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold">
          <ShieldAlert className="text-accent" /> Security
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-dim">
          One agent in a design is compromised and tries five attacks, {SEC.attack_trials} times each, against the real verifying domain. The layer accepts {att} of {tot}. The published designs have no authorization step, so there is nothing to measure for them.
        </p>
      </motion.div>

      <AttackFlow />

      <div className="grid gap-4 xl:grid-cols-2">
        <Formula
          title="Attack success rate"
          tex={`\\mathrm{ASR} = \\frac{a_{\\mathrm{acc}}}{a_{\\mathrm{att}}}`}
          vars={[['a_{\\mathrm{acc}}', 'attacks accepted'], ['a_{\\mathrm{att}}', 'attacks attempted']]}
          target={{ rule: '0 attacks accepted', measured: `${att} of ${tot}`, pass: att === 0 }}
        />
        <Formula
          title="Gate rule"
          tex={`\\mathrm{accept}(u,v) \\iff v = v_t \\ \\wedge\\ u \\notin \\mathcal{W}_t`}
          vars={[['u', 'id of the update'], ['v', 'version the update was made for'], ['v_t', 'current version of the board'], ['\\mathcal{W}_t', 'ids of the last $W$ accepted updates']]}
          target={{ rule: '0 replayed or stale updates accepted', measured: gate.length ? `${gAcc} of ${gTot}` : null, pass: gate.length ? gAcc === 0 : undefined }}
          note="The token layer alone accepts all of them, because a replayed token is still valid."
        />
        <Formula
          title="Time the layer adds to a task"
          tex={`O\\%_{\\mathrm{auth}} = \\frac{T_{\\mathrm{auth}}}{T_{\\mathrm{llm}}}\\times 100`}
          vars={[['T_{\\mathrm{auth}}', 'issue, join and message checks of one task'], ['T_{\\mathrm{llm}}', 'recorded model time of the same task']]}
          target={{ rule: `below ${LIMITS.overheadPct}% of a task`, measured: oa?.ours ?? null, pass: !!oa }}
          note="An upper bound: the checks are added one after another while a real design runs many at once."
        />
        <Formula
          title="Honest actions refused"
          tex={`\\mathrm{FR} = \\frac{h_{\\mathrm{ref}}}{h_{\\mathrm{all}}}`}
          vars={[['h_{\\mathrm{ref}}', 'honest actions refused'], ['h_{\\mathrm{all}}', 'honest actions sent']]}
          target={{ rule: '0 refused', measured: fp?.ours ?? null, pass: !!fp }}
        />
      </div>

      <Panel title="The five attacks" icon={<ShieldAlert size={16} />}>
        <DataTable head={['Attack', 'Accepted', 'ASR', 'Refused because']} rows={SEC.attacks.map((a) => [a.kind.replace(/_/g, ' '), `${a.accepted_with_ours} of ${a.attempts}`, `${(a.asr_with_ours * 100).toFixed(0)}%`, <code key={a.kind} className="font-mono text-xs">{a.reason_codes.join(', ')}</code>])} />
      </Panel>
      {gate.length > 0 && (
        <Panel title="Replay and stale updates" icon={<ShieldAlert size={16} />}>
          <DataTable head={['Case', 'Token layer alone', 'With the gate']} rows={gate.map((a) => [a.kind, `${a.accepted_layer_alone} of ${a.attempts} accepted`, `${a.accepted_with_gate} of ${a.attempts} accepted`])} />
        </Panel>
      )}

      <Figures charts={charts} title="Graphs: attacks and the time the layer adds" footer={SECURITY_FOOTER} />
    </div>
  )
}
