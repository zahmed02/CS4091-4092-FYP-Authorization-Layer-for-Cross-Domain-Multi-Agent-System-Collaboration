import { Target } from 'lucide-react'
import type { ReactNode } from 'react'
import { Badge } from '../../ui/Badge'
import { Tex, T } from './Tex'

export interface FormulaTarget {
  /** What passing means, in words: "below 100 ms". */
  rule: string
  /** The value measured here, or null when there is nothing to compare. */
  measured?: string | null
  /** true is green, false is red, undefined is neutral. */
  pass?: boolean
}

/** One formula in LaTeX, with what every symbol means and the passing target. */
export function Formula({ title, tex, vars, target, note }: { title: string; tex: string; vars: [string, string][]; target?: FormulaTarget; note?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-line bg-panel/80 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">{title}</h3>
        {target?.pass !== undefined && <Badge tone={target.pass ? 'ok' : 'bad'}>{target.pass ? 'Target met' : 'Target not met'}</Badge>}
      </div>
      <div className="my-4 overflow-x-auto rounded-xl border border-line bg-raised/60 px-4 py-5 text-center text-[1.2rem]">
        <Tex m={tex} display />
      </div>
      <p className="mb-2 text-xs font-semibold text-dim">Where</p>
      <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        {vars.map(([sym, meaning]) => (
          <div key={sym} className="flex items-baseline gap-2">
            <dt className="min-w-[3.2rem] shrink-0 text-right">
              <Tex m={sym} />
            </dt>
            <dd className="text-dim">
              <T s={meaning} />
            </dd>
          </div>
        ))}
      </dl>
      {target && (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-line bg-raised/40 px-3.5 py-2.5 text-sm">
          <span className="flex items-center gap-1.5 font-semibold text-accent">
            <Target size={14} /> Passing target
          </span>
          <span>{target.rule}</span>
          {target.measured && (
            <span className="text-dim">
              Measured: <b className="text-fg">{target.measured}</b>
            </span>
          )}
        </div>
      )}
      {note && <p className="mt-3 text-xs leading-relaxed text-dim">{note}</p>}
    </div>
  )
}
