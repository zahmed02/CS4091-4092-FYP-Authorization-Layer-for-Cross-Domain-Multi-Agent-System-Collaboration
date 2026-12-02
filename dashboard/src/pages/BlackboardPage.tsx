import { Layers } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Blackboard } from '../components/bench/Blackboard'
import { ChartStudio } from '../components/bench/ChartStudio'
import { Verdict } from '../components/bench/Verdict'
import { BLACKBOARD_FOOTER, blackboardCharts } from '../components/bench/researchCharts'
import { BB } from '../lib/researchData'
import { MockNote, NoData, PageHeader } from './PageHeader'

export function BlackboardPage() {
  const charts = useMemo(() => blackboardCharts(), [])
  const [active, setActive] = useState(charts[0]?.id ?? '')
  return (
    <div className="space-y-6">
      <PageHeader
        icon={Layers}
        title="Blackboard design"
        text="A candidate design from a team member's architecture notes: agents post to a shared board with a size bound and a gate, instead of messaging each other. It is tested here before anything in the FYP backend changes."
      />
      <MockNote mock={Boolean(BB?.mock)} />
      <Verdict areas={['success', 'cost', 'state']} title="Blackboard: where it wins and where it does not" />
      {charts.length > 0 ? (
        <ChartStudio charts={charts} activeId={active} onActive={setActive} title="Graphs: the blackboard against the five designs" footer={BLACKBOARD_FOOTER} />
      ) : (
        <NoData what="blackboard run" command="python -m app.benchmarks.research.run_blackboard --tasks 12 --difficulty 1 --steps-min 14 --steps-max 22 --agents 3 8" />
      )}
      <Blackboard />
    </div>
  )
}
