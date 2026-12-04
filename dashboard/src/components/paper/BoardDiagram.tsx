import { FONT } from '../bench/chartCore'

const ink = 'var(--color-fg)'
const dim = 'var(--color-dim)'
const line = 'var(--color-line)'

function Box({ x, y, w, h, t, strong = false }: { x: number; y: number; w: number; h: number; t: string[]; strong?: boolean }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={h} fill="none" stroke={strong ? ink : dim} strokeWidth={strong ? 1.6 : 1} />
      {t.map((s, i) => (
        <text key={i} x={x + w / 2} y={y + h / 2 + (i - (t.length - 1) / 2) * 15 + 4} textAnchor="middle" fontSize={13} fill={ink}>
          {s}
        </text>
      ))}
    </g>
  )
}
const Arrow = ({ x1, y1, x2, y2, dashed = false }: { x1: number; y1: number; x2: number; y2: number; dashed?: boolean }) => (
  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={ink} strokeWidth={1.2} strokeDasharray={dashed ? '4 3' : undefined} markerEnd="url(#arr)" />
)

/** Peer messaging (the published designs) next to the blackboard with the gate and the token check. */
export function BoardDiagram() {
  return (
    <svg viewBox="0 0 860 300" className="w-full" role="img" aria-label="Peer messaging compared with a bounded blackboard behind a gate and a token check" fontFamily={FONT}>
      <defs>
        <marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0 0 L10 5 L0 10 z" fill={ink} />
        </marker>
      </defs>
      <text x={200} y={22} textAnchor="middle" fontSize={14} fontWeight={700} fill={ink}>(a) Published designs: peer messages</text>
      <text x={650} y={22} textAnchor="middle" fontSize={14} fontWeight={700} fill={ink}>(b) This project: bounded board behind a gate</text>
      <line x1={430} y1={34} x2={430} y2={290} stroke={line} />
      {/* (a) */}
      <Box x={40} y={60} w={110} h={44} t={['Agent 1']} />
      <Box x={250} y={60} w={110} h={44} t={['Agent 2']} />
      <Box x={145} y={190} w={110} h={44} t={['Agent 3']} />
      <Arrow x1={150} y1={76} x2={250} y2={76} />
      <Arrow x1={250} y1={92} x2={150} y2={92} />
      <Arrow x1={110} y1={104} x2={170} y2={190} />
      <Arrow x1={230} y1={190} x2={290} y2={104} />
      <text x={200} y={262} textAnchor="middle" fontSize={12} fill={dim}>each agent keeps the full history of the others</text>
      <text x={200} y={279} textAnchor="middle" fontSize={12} fill={dim}>memory grows with n, no check on who may speak</text>
      {/* (b) */}
      <Box x={455} y={50} w={90} h={36} t={['Agent 1']} />
      <Box x={555} y={50} w={90} h={36} t={['Agent 2']} />
      <Box x={655} y={50} w={90} h={36} t={['Agent n']} />
      <Arrow x1={500} y1={86} x2={560} y2={118} />
      <Arrow x1={600} y1={86} x2={640} y2={118} dashed />
      <Arrow x1={700} y1={86} x2={700} y2={118} />
      <Box x={470} y={118} w={290} h={34} t={['Token check: seven ordered checks']} strong />
      <Arrow x1={615} y1={152} x2={615} y2={172} />
      <Box x={470} y={172} w={290} h={34} t={['Gate: version and duplicate test']} strong />
      <Arrow x1={615} y1={206} x2={615} y2={224} />
      <Box x={470} y={224} w={290} h={34} t={['Board: at most K answers, window W']} strong />
      <text x={615} y={279} textAnchor="middle" fontSize={12} fill={dim}>state is at most B bytes, whatever n is</text>
    </svg>
  )
}
