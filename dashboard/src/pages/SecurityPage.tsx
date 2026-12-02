import { ShieldAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { BlackboardAttacks } from '../components/bench/BlackboardAttacks'
import { ChartStudio } from '../components/bench/ChartStudio'
import { Secured } from '../components/bench/Secured'
import { Verdict } from '../components/bench/Verdict'
import { SECURITY_FOOTER, securityCharts } from '../components/bench/researchCharts'
import { SEC } from '../lib/researchData'
import { MockNote, NoData, PageHeader } from './PageHeader'

export function SecurityPage() {
  const charts = useMemo(() => securityCharts(), [])
  const [active, setActive] = useState(charts[0]?.id ?? '')
  return (
    <div className="space-y-6">
      <PageHeader
        icon={ShieldAlert}
        title="Security"
        text="What the authorization layer adds to a task, and what it stops when one agent is compromised. The published designs have no such step, so for them there is nothing to measure. Green is a stopped attack, red is one that got through."
      />
      <MockNote mock={Boolean(SEC?.traces.mock)} />
      <Verdict areas={['security']} title="Security: where we win and where we do not" />
      {charts.length > 0 ? (
        <ChartStudio charts={charts} activeId={active} onActive={setActive} title="Graphs: attacks and the time the layer adds" footer={SECURITY_FOOTER} />
      ) : (
        <NoData what="security run" command="python -m app.benchmarks.research.secured" />
      )}
      <Secured />
      <BlackboardAttacks />
    </div>
  )
}
