import { FlaskConical } from 'lucide-react'
import { useMemo, useState } from 'react'
import { ChartStudio } from '../components/bench/ChartStudio'
import { RealRun } from '../components/bench/RealRun'
import { Research } from '../components/bench/Research'
import { Verdict } from '../components/bench/Verdict'
import { RESEARCH_FOOTER, researchCharts } from '../components/bench/researchCharts'
import { isMock } from '../lib/researchData'
import { MockNote, NoData, PageHeader } from './PageHeader'

export function ResearchPage() {
  const charts = useMemo(() => researchCharts(), [])
  const [active, setActive] = useState(charts[0]?.id ?? '')
  return (
    <div className="space-y-6">
      <PageHeader
        icon={FlaskConical}
        title="Research comparison"
        text="This project against the five designs of Kim et al. (2025), run side by side on the same tasks with the same real model. Green is where we win or meet our target. Red is where we do not. Every number is read from the result files."
      />
      <MockNote mock={isMock()} />
      <Verdict />
      {charts.length > 0 ? (
        <ChartStudio charts={charts} activeId={active} onActive={setActive} title="Graphs: us against the published designs and the paper" footer={RESEARCH_FOOTER} />
      ) : (
        <NoData what="real-LLM run" command="python -m app.benchmarks.research.run_llm --tasks 12 --difficulty 1 --steps-min 14 --steps-max 22" />
      )}
      <Research />
      <RealRun />
    </div>
  )
}
