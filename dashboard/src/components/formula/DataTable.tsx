import type { ReactNode } from 'react'
import { T } from './Tex'

const cell = (c: ReactNode) => (typeof c === 'string' ? <T s={c} /> : c)

/** A plain table in the dashboard style. Text with $math$ is set in LaTeX. */
export function DataTable({ head, rows, wide = false }: { head: ReactNode[]; rows: ReactNode[][]; wide?: boolean }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-line">
      <table className={wide ? 'w-full min-w-[820px] text-sm' : 'w-full text-sm'}>
        <thead>
          <tr className="bg-raised text-left text-xs text-dim">
            {head.map((h, i) => (
              <th key={i} className="px-4 py-3 font-semibold">
                {cell(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line align-top">
              {r.map((c, j) => (
                <td key={j} className={j === 0 ? 'px-4 py-2.5 font-semibold' : 'px-4 py-2.5 text-dim'}>
                  {cell(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
