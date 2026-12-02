import { CircleCheck, CircleX, Coins, Scale } from 'lucide-react'
import { useMemo } from 'react'
import { cn } from '../../lib/cn'
import { Panel } from '../../ui/Panel'
import { verdictRows } from './verdictRows'
import type { Area, Outcome } from './verdictRows'

const LOOK: Record<Outcome, { label: string; tone: string; bar: string; icon: typeof CircleCheck }> = {
  beats: { label: 'Beats the published designs', tone: 'text-ok', bar: 'bg-ok', icon: CircleCheck },
  meets: { label: 'Target met', tone: 'text-ok', bar: 'bg-ok', icon: CircleCheck },
  short: { label: 'Not a win', tone: 'text-bad', bar: 'bg-bad', icon: CircleX },
  cost: { label: 'Price paid', tone: 'text-warn', bar: 'bg-warn', icon: Coins },
}

/** The scoreboard: green where this project wins or meets its target, red where it does not. */
export function Verdict({ areas, title = 'Where this project wins and where it does not' }: { areas?: Area[]; title?: string }) {
  const rows = useMemo(() => verdictRows().filter((r) => !areas || areas.includes(r.area)), [areas])
  if (rows.length === 0) return null
  const good = rows.filter((r) => r.outcome === 'beats' || r.outcome === 'meets').length
  const bad = rows.filter((r) => r.outcome === 'short').length
  const cost = rows.filter((r) => r.outcome === 'cost').length
  return (
    <Panel title={title} icon={<Scale size={16} />} aside={
      <div className="flex flex-wrap gap-2 text-xs font-bold">
        <span className="rounded-full border border-ok/40 bg-ok/10 px-3 py-1 text-ok">{good} green</span>
        <span className="rounded-full border border-bad/40 bg-bad/10 px-3 py-1 text-bad">{bad} red</span>
        {cost > 0 && <span className="rounded-full border border-warn/40 bg-warn/10 px-3 py-1 text-warn">{cost} price paid</span>}
      </div>
    }>
      <p className="mb-4 text-sm leading-relaxed text-dim">
        Green means this project beats the published designs, or meets its own target. Red means it does not. Amber is a price paid for the protection. Every row is computed from the result files, and a red row stays red even when the reason is that the sample is small.
      </p>
      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full min-w-[860px] text-sm">
          <thead>
            <tr className="bg-raised text-left text-xs text-dim">
              <th className="px-4 py-3 font-semibold">What was compared</th>
              <th className="px-3 py-3 font-semibold">Ours</th>
              <th className="px-3 py-3 font-semibold">Published design or target</th>
              <th className="px-3 py-3 font-semibold">Result</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const l = LOOK[r.outcome]
              const Icon = l.icon
              return (
                <tr key={r.id} className={cn('border-t border-line align-top', r.outcome === 'short' ? 'bg-bad/[0.06]' : r.outcome === 'cost' ? 'bg-warn/[0.05]' : 'bg-ok/[0.05]')}>
                  <td className="relative px-4 py-3">
                    <span className={cn('absolute inset-y-0 left-0 w-1', l.bar)} />
                    <p className="font-semibold">{r.what}</p>
                    <p className="mt-0.5 max-w-md text-[11px] leading-snug text-faint">{r.why}</p>
                  </td>
                  <td className="px-3 py-3 font-mono text-[13px] font-semibold tabular-nums">{r.ours}</td>
                  <td className="px-3 py-3 font-mono text-[12px] text-dim">{r.theirs}</td>
                  <td className={cn('px-3 py-3 text-[13px] font-bold', l.tone)}>
                    <span className="inline-flex items-center gap-1.5">
                      <Icon size={15} /> {l.label}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}
