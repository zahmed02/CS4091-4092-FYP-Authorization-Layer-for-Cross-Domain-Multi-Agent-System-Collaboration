import katex from 'katex'

/** LaTeX math, set with the same fonts as a paper. The strings are written in the code, never user input. */
export function Tex({ m, display = false }: { m: string; display?: boolean }) {
  const html = katex.renderToString(m, { displayMode: display, throwOnError: false, strict: 'ignore' })
  return <span dangerouslySetInnerHTML={{ __html: html }} />
}
