import katex from 'katex'
import { Fragment } from 'react'

/** LaTeX math. Only formulas use this, the rest of the page keeps the dashboard font. The strings are written in the code, never user input. */
export function Tex({ m, display = false }: { m: string; display?: boolean }) {
  const html = katex.renderToString(m, { displayMode: display, throwOnError: false, strict: 'ignore' })
  return <span dangerouslySetInnerHTML={{ __html: html }} />
}

/** Text with $math$ pieces set as LaTeX. */
export function T({ s }: { s: string }) {
  if (!s.includes('$')) return <>{s}</>
  return (
    <>
      {s.split('$').map((x, i) => (
        <Fragment key={i}>{i % 2 ? <Tex m={x} /> : x}</Fragment>
      ))}
    </>
  )
}
