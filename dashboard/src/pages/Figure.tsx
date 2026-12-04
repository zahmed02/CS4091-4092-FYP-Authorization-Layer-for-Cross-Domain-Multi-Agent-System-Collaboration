import { useState } from 'react'
import type { ChartSpec } from '../components/bench/charts'
import { ChartStudio } from '../components/bench/ChartStudio'

/** A set of graphs shown with the chart player. */
export function Figures({ charts, title, footer }: { charts: ChartSpec[]; title: string; footer: string }) {
  const [active, setActive] = useState(charts[0]?.id ?? '')
  if (charts.length === 0) return null
  return <ChartStudio charts={charts} activeId={active} onActive={setActive} title={title} footer={footer} />
}
