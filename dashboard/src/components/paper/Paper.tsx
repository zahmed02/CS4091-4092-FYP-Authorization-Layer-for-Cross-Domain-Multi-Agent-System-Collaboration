import type { ReactNode } from 'react'
import { Fragment } from 'react'
import { Tex } from './Tex'

/** Text with $math$ pieces set as LaTeX. */
export function T({ s }: { s: string }) {
  const parts = s.split('$')
  return (
    <>
      {parts.map((x, i) => (
        <Fragment key={i}>{i % 2 ? <Tex m={x} /> : x}</Fragment>
      ))}
    </>
  )
}
const cell = (c: ReactNode) => (typeof c === 'string' && c.includes('$') ? <T s={c} /> : c)

export { Tex }

/** A page that reads like a LaTeX article: serif text, numbered headings, numbered equations, ruled tables. */
export function Paper({ title, abstract, children }: { title: string; abstract?: ReactNode; children: ReactNode }) {
  return (
    <article className="paper mx-auto max-w-5xl pb-16">
      <h1 className="paper-title">{title}</h1>
      {abstract && (
        <div className="paper-abstract">
          <p className="paper-abstract-head">Abstract</p>
          <p>{abstract}</p>
        </div>
      )}
      {children}
    </article>
  )
}

export function Sec({ n, title, level = 1, children }: { n: string; title: string; level?: 1 | 2; children: ReactNode }) {
  const H = level === 1 ? 'h2' : 'h3'
  return (
    <section className={level === 1 ? 'paper-sec' : 'paper-subsec'}>
      <H>
        <span className="paper-secnum">{n}</span>
        {title}
      </H>
      {children}
    </section>
  )
}

export function P({ children }: { children: ReactNode }) {
  return <p className="paper-p">{children}</p>
}

/** A displayed equation with its number on the right, as in the reference paper. */
export function Eq({ tex, n }: { tex: string; n: number }) {
  return (
    <div className="paper-eq">
      <span />
      <Tex m={tex} display />
      <span className="paper-eqn">({n})</span>
    </div>
  )
}

export function Caption({ kind, n, children }: { kind: 'Table' | 'Figure'; n: number; children: ReactNode }) {
  return (
    <p className="paper-cap">
      <b>
        {kind} {n}:
      </b>{' '}
      {children}
    </p>
  )
}

/** A table with only a top rule, a rule under the header and a bottom rule. Cells may hold math. */
export function Rules({ head, rows, align }: { head: ReactNode[]; rows: ReactNode[][]; align?: ('l' | 'c' | 'r')[] }) {
  const a = (i: number) => ({ l: 'text-left', c: 'text-center', r: 'text-right' })[align?.[i] ?? (i === 0 ? 'l' : 'c')]
  return (
    <div className="overflow-x-auto">
      <table className="paper-table">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i} className={a(i)}>
                {cell(h)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={a(j)}>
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

export function Refs({ items }: { items: { tag: string; text: string }[] }) {
  return (
    <section className="paper-sec">
      <h2>References</h2>
      <ol className="paper-refs">
        {items.map((r) => (
          <li key={r.tag}>
            <span>[{r.tag}]</span> {r.text}
          </li>
        ))}
      </ol>
    </section>
  )
}
