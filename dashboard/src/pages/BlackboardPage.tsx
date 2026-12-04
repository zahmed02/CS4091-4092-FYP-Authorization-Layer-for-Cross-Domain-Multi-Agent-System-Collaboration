import { motion } from 'framer-motion'
import { Layers } from 'lucide-react'
import { useMemo } from 'react'
import { BoardFlow } from '../components/flow/flows'
import { BLACKBOARD_FOOTER, blackboardCharts } from '../components/bench/researchCharts'
import { DataTable } from '../components/formula/DataTable'
import { Formula } from '../components/formula/Formula'
import { BB } from '../lib/researchData'
import { wins } from '../lib/wins'
import { Panel } from '../ui/Panel'
import { Figures } from './Figure'
import { NoData } from './PageHeader'

export function BlackboardPage() {
  const charts = useMemo(() => blackboardCharts(), [])
  if (!BB) return <NoData what="blackboard run" command="python -m app.benchmarks.research.run_blackboard --tasks 12 --difficulty 1 --steps-min 14 --steps-max 22 --agents 3 8" />
  const all = wins()
  const mine = all.filter((w) => ['tok', 'cal', 'eff', 'yld', 'state', 'gate'].includes(w.id))
  const get = (id: string) => all.find((w) => w.id === id)
  const first = Object.values(BB.per_n)[0]
  const max = Math.max(...Object.values(BB.per_n).map((x) => x.retained_max))
  return (
    <div className="space-y-6">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold">
          <Layers className="text-accent" /> Blackboard design
        </h1>
        <p className="mt-1 max-w-3xl text-sm text-dim">
          Agents post to one shared board with a size bound and a gate, instead of messaging each other. Against the four multi-agent designs of Kim et al., on the same {BB.tasks_paired} tasks with {BB.model}, it wins on {mine.length} measures. It does not solve more tasks than the best published design and this is not claimed.
        </p>
      </motion.div>

      <BoardFlow />

      <div className="grid gap-4 xl:grid-cols-2">
        <Formula
          title="Size bound of the board"
          tex={`B = G + 200 + K\\,(42 + 4C) + 40\\,W`}
          vars={[['B', 'upper bound on the board size, in bytes'], ['G', 'fixed part of the board, in bytes'], ['K', `answers kept (${BB.params.keep} here)`], ['C', `characters kept per answer (${BB.params.sample_chars} here)`], ['W', `update ids remembered (${BB.params.window} here)`]]}
          target={{ rule: 'retained state at most B for any number of agents', measured: `at most ${max} of ${first.bound_bytes} bytes`, pass: !!get('state') }}
          note="The number of agents does not appear in B. In Table 2 of Kim et al. the memory grows with the agents."
        />
        <Formula
          title="Gate rule"
          tex={`\\mathrm{accept}(u,v) \\iff v = v_t \\ \\wedge\\ u \\notin \\mathcal{W}_t`}
          vars={[['u', 'id of the update'], ['v', 'version the update was made for'], ['v_t', 'current version of the board'], ['\\mathcal{W}_t', 'ids of the last $W$ accepted updates']]}
          target={{ rule: '0 replayed or stale updates accepted', measured: get('gate')?.ours ?? null, pass: !!get('gate') }}
        />
        <Formula
          title="Efficiency of Kim et al."
          tex={`E_c = \\frac{S}{T\\,/\\,T_{\\mathrm{SAS}}}`}
          vars={[['E_c', 'efficiency'], ['S', 'success rate'], ['T', 'model calls of the design'], ['T_{\\mathrm{SAS}}', 'model calls of the single agent']]}
          target={{ rule: 'higher than the best of the four multi-agent designs', measured: get('eff') ? `${get('eff')!.ours} against ${get('eff')!.theirs.split(' ')[0]}` : null, pass: !!get('eff') }}
          note="The single agent has a higher efficiency than our blackboard. It is a reference, not a multi-agent design."
        />
        <Formula
          title="Success bought per million tokens"
          tex={`Y = \\frac{S}{\\tau}\\times 10^{6}`}
          vars={[['Y', 'yield'], ['S', 'success rate'], ['\\tau', 'tokens used per task']]}
          target={{ rule: 'higher than the best of the four multi-agent designs', measured: get('yld') ? `${get('yld')!.ours} against ${get('yld')!.theirs.split(' ')[0]}` : null, pass: !!get('yld') }}
          note="Kim et al. report success per 1000 tokens in Table 5. The same ratio, scaled."
        />
      </div>

      <Panel title="Where the blackboard is better" icon={<Layers size={16} />}>
        <DataTable head={['Measure', 'Blackboard', 'Compared with']} rows={mine.map((w) => [w.claim, w.ours, w.theirs])} />
      </Panel>

      <Figures charts={charts} title="Graphs: the blackboard against the four multi-agent designs" footer={BLACKBOARD_FOOTER} />
    </div>
  )
}
