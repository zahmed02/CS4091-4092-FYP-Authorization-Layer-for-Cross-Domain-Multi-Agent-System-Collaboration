import { Ban, Boxes } from 'lucide-react'
import { memo, useMemo } from 'react'
import { DOMAIN_KEYS, DOMAINS, domainById } from '../../api/client'
import type { DomainKey } from '../../api/client'
import type { ScenarioEvent } from '../../api/types'
import { cn } from '../../lib/cn'
import { Panel } from '../../ui/Panel'

// ---- model ------------------------------------------------------------------

type Stage = 'issued' | 'joining' | 'joined' | 'working' | 'done' | 'refused' | 'revoked'

interface Agent {
  id: string
  home: DomainKey
  target: DomainKey
  team: string
  stage: Stage
  joinMs?: number
  code?: string
}

interface Swarm {
  agents: Map<string, Agent>
  teams: Map<string, { home: DomainKey; members: string[] }>
  revokedTeams: Set<string>
  joinMs: number[]
  verifyMs: number[]
  firstJoinT?: number
  lastJoinT?: number
  finished?: { delivered: number; revoked: number; refused: number; leaked: number; elapsed: number }
}

function derive(events: ScenarioEvent[]): Swarm {
  const sw: Swarm = { agents: new Map(), teams: new Map(), revokedTeams: new Set(), joinMs: [], verifyMs: [] }
  for (const ev of events) {
    const d = ev.data
    if (ev.kind === 'agent') {
      const home = domainById(d.domain)?.key ?? DOMAIN_KEYS[0]
      const target = domainById(d.target)?.key ?? home
      let ag = sw.agents.get(d.agent)
      if (!ag) {
        ag = { id: d.agent, home, target, team: d.team, stage: d.stage }
        sw.agents.set(d.agent, ag)
        const team = sw.teams.get(d.team) ?? { home, members: [] }
        team.members.push(d.agent)
        sw.teams.set(d.team, team)
      }
      ag.stage = d.stage
      if (d.code) ag.code = d.code
      if (d.what === 'join' && d.ok) {
        ag.joinMs = d.round_trip_ms
        sw.joinMs.push(d.round_trip_ms)
        if (typeof d.verification_ms === 'number') sw.verifyMs.push(d.verification_ms)
        sw.firstJoinT ??= ev.t
        sw.lastJoinT = ev.t
      }
    } else if (ev.kind === 'revoke' && typeof d.team === 'string') {
      sw.revokedTeams.add(d.team)
    } else if ((ev.kind === 'done' || ev.kind === 'abort') && typeof d.delivered === 'number') {
      sw.finished = { delivered: d.delivered, revoked: d.revoked, refused: d.refused, leaked: d.leaked, elapsed: d.elapsed_s }
    }
  }
  return sw
}

const pct = (values: number[], q: number) => {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]
}

// ---- cells ------------------------------------------------------------------

const STAGE_TEXT: Record<Stage, string> = {
  issued: 'has a token',
  joining: 'joining',
  joined: 'joined',
  working: 'sending work',
  done: 'delivered',
  refused: 'refused',
  revoked: 'blocked after revocation',
}

function cellStyle(stage: Stage, home: DomainKey): React.CSSProperties {
  const c = DOMAINS[home].color
  switch (stage) {
    case 'issued':
      return { borderColor: `color-mix(in srgb, ${c} 35%, var(--color-line))`, background: 'transparent' }
    case 'joining':
      return { borderColor: c, background: `color-mix(in srgb, ${c} 25%, transparent)` }
    case 'joined':
      return { borderColor: c, background: `color-mix(in srgb, ${c} 55%, transparent)` }
    case 'working':
      return { borderColor: c, background: c }
    case 'done':
      return { borderColor: 'var(--color-ok)', background: 'var(--color-ok)' }
    case 'refused':
      return { borderColor: 'var(--color-bad)', background: 'color-mix(in srgb, var(--color-bad) 70%, transparent)' }
    case 'revoked':
      return {
        borderColor: 'var(--color-bad)',
        background:
          'repeating-linear-gradient(135deg, color-mix(in srgb, var(--color-bad) 75%, transparent) 0 3px, transparent 3px 6px)',
      }
  }
}

// Cells re-render only when their own agent changes, so a hundred agents
// updating in a burst redraws a handful of squares, not the whole grid.
const Cell = memo(function Cell({ ag }: { ag: Agent }) {
  const tip = `${ag.id}, ${ag.team}: ${STAGE_TEXT[ag.stage]}${ag.joinMs ? `, joined in ${ag.joinMs.toFixed(0)} ms` : ''}${ag.code ? ` (${ag.code})` : ''}`
  return (
    <span
      title={tip}
      aria-label={tip}
      role="img"
      className={cn('block h-4 w-4 rounded-[4px] border transition-colors duration-300', ag.stage === 'working' && 'animate-pulse')}
      style={cellStyle(ag.stage, ag.home)}
    />
  )
}, (a, b) => a.ag.stage === b.ag.stage && a.ag.joinMs === b.ag.joinMs && a.ag.code === b.ag.code)

function TeamRow({
  name,
  agents,
  revoked,
  canRevoke,
  onRevoke,
}: {
  name: string
  agents: Agent[]
  revoked: boolean
  canRevoke: boolean
  onRevoke: (team: string) => void
}) {
  const done = agents.filter((a) => a.stage === 'done').length
  return (
    <div className="flex items-center gap-3">
      <span className={cn('w-16 shrink-0 font-mono text-[11px]', revoked ? 'text-bad line-through' : 'text-dim')}>{name}</span>
      <div className="flex flex-wrap gap-1">
        {agents.map((a) => (
          <Cell key={a.id} ag={a} />
        ))}
      </div>
      <span className="ml-auto shrink-0 text-[11px] tabular-nums text-faint">
        {done}/{agents.length}
      </span>
      {canRevoke && !revoked ? (
        <button
          type="button"
          onClick={() => onRevoke(name)}
          title={`Revoke every token in ${name}`}
          className="flex shrink-0 items-center gap-1 rounded-md border border-bad/40 px-1.5 py-0.5 text-[10.5px] font-semibold text-bad hover:bg-bad/15"
        >
          <Ban size={11} /> Revoke team
        </button>
      ) : (
        <span className="w-[86px] shrink-0" />
      )}
    </div>
  )
}

// ---- summary ----------------------------------------------------------------

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-line bg-panel px-3 py-2">
      <p className="text-xl font-extrabold tabular-nums" style={{ color: tone ?? 'var(--color-fg)' }}>
        {value}
      </p>
      <p className="text-[11px] text-dim">{label}</p>
    </div>
  )
}

/** Join round trips as a small histogram: the shape shows whether load hurt latency. */
function Histogram({ values }: { values: number[] }) {
  const W = 260
  const H = 56
  if (values.length < 2) return <p className="text-[11px] text-faint">Round trips appear as agents join.</p>
  const max = Math.max(...values)
  const bins = 24
  const counts = new Array<number>(bins).fill(0)
  for (const v of values) counts[Math.min(bins - 1, Math.floor((v / (max || 1)) * bins))] += 1
  const peak = Math.max(...counts)
  const bw = W / bins
  return (
    <figure>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Distribution of join round-trip times">
        {counts.map((c, i) => {
          const h = (c / peak) * (H - 4)
          return <rect key={i} x={i * bw + 1} y={H - h} width={bw - 2} height={h} rx={1.5} fill="var(--color-collab)" opacity={0.85} />
        })}
      </svg>
      <figcaption className="mt-1 flex justify-between text-[10.5px] text-faint">
        <span>0 ms</span>
        <span>join round trip</span>
        <span>{max.toFixed(0)} ms</span>
      </figcaption>
    </figure>
  )
}

// ---- view -------------------------------------------------------------------

export function SwarmView({
  events,
  live,
  onRevokeTeam,
}: {
  events: ScenarioEvent[]
  live: boolean
  onRevokeTeam: (team: string) => void
}) {
  const sw = useMemo(() => derive(events), [events])
  const all = [...sw.agents.values()]
  const n = all.length
  const count = (...st: Stage[]) => all.filter((a) => st.includes(a.stage)).length
  // Ever joined, including agents revoked afterwards.
  const joined = all.filter((a) => a.joinMs !== undefined).length
  const p50 = pct(sw.joinMs, 0.5)
  const p95 = pct(sw.joinMs, 0.95)
  const vMs = pct(sw.verifyMs, 0.5)
  const span = sw.firstJoinT !== undefined && sw.lastJoinT !== undefined ? sw.lastJoinT - sw.firstJoinT : 0
  const rate = span > 0.2 ? sw.joinMs.length / span : null

  const byDomain = (k: DomainKey) =>
    [...sw.teams.entries()]
      .filter(([, t]) => t.home === k)
      .sort(([a], [b]) => Number(a.split('-').pop()) - Number(b.split('-').pop()))

  return (
    <Panel
      title={n ? `${n} agents across ${new Set(all.map((a) => a.home)).size} domains` : 'Swarm of agents'}
      icon={<Boxes size={16} />}
      glow={live}
      aside={<span className="text-xs text-dim">Each square is one agent with its own token. Hover for details.</span>}
    >
      {n === 0 ? (
        <p className="py-10 text-center text-sm text-dim">Agents appear here as each domain issues their tokens.</p>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
            <Stat label="Agents with tokens" value={String(n)} />
            <Stat label="Joined another domain" value={`${joined}`} tone="var(--color-collab)" />
            <Stat label="Delivered their work" value={String(count('done'))} tone="var(--color-ok)" />
            <Stat label="Blocked after revocation" value={String(count('revoked'))} tone="var(--color-bad)" />
            <Stat label="Join round trip p50 / p95" value={p50 === null ? 'n/a' : `${p50.toFixed(0)} / ${p95?.toFixed(0)} ms`} />
            <Stat label="Joins per second" value={rate === null ? 'n/a' : rate.toFixed(1)} />
          </div>

          <div className="grid gap-5" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))' }}>
            {DOMAIN_KEYS.filter((k) => byDomain(k).length > 0).map((k) => (
              <section key={k} className="min-w-0 rounded-xl border p-3" style={{ borderColor: `color-mix(in srgb, ${DOMAINS[k].color} 30%, var(--color-line))` }}>
                <p className="mb-2.5 text-xs font-extrabold" style={{ color: DOMAINS[k].color }}>
                  {DOMAINS[k].label} agents, working in{' '}
                  {[...new Set(all.filter((a) => a.home === k).map((a) => DOMAINS[a.target]?.label ?? a.target))].join(' and ')}
                </p>
                <div className="space-y-1.5">
                  {byDomain(k).map(([name, t]) => (
                    <TeamRow
                      key={name}
                      name={name}
                      agents={t.members.map((id) => sw.agents.get(id)!)}
                      revoked={sw.revokedTeams.has(name)}
                      canRevoke={live}
                      onRevoke={onRevokeTeam}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <ul className="flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-dim" aria-label="Legend">
              {(['issued', 'joined', 'working', 'done', 'revoked', 'refused'] as Stage[]).map((st) => (
                <li key={st} className="flex items-center gap-1.5">
                  <span className="block h-3 w-3 rounded-[3px] border" style={cellStyle(st, DOMAIN_KEYS[0])} />
                  {STAGE_TEXT[st]}
                </li>
              ))}
            </ul>
            <div className="flex items-end gap-5">
              {vMs !== null && (
                <p className="text-[11px] text-dim">
                  Token check inside the backend: <span className="font-semibold text-fg">{vMs.toFixed(2)} ms</span> median
                </p>
              )}
              <Histogram values={sw.joinMs} />
            </div>
          </div>

          {sw.finished && (
            <p
              role="status"
              className={cn(
                'rounded-xl border px-4 py-3 text-sm',
                sw.finished.leaked ? 'border-bad/40 bg-bad/10 text-bad' : 'border-ok/40 bg-ok/10 text-ok',
              )}
            >
              {sw.finished.leaked
                ? `${sw.finished.leaked} revoked agents got through. Revocation did not hold.`
                : `Done in ${sw.finished.elapsed.toFixed(1)} s. ${sw.finished.delivered} of ${n} agents delivered; every revoked agent was blocked on its next request (${sw.finished.revoked} blocked, ${sw.finished.refused} refused).`}
            </p>
          )}
        </div>
      )}
    </Panel>
  )
}
