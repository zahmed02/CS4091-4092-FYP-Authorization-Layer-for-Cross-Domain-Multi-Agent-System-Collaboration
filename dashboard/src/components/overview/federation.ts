import { Database, KeyRound, MemoryStick, Server } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { DOMAIN_KEYS, DOMAINS, domainById, othersOf } from '../../api/client'
import type { DomainKey } from '../../api/client'
import { auditQuery, healthQuery, metricsQuery, peersQuery, selfQuery, statsQuery, usePerDomain } from '../../api/queries'
import type { HealthState } from '../../api/queries'
import type { AuditEvent, AuditStats, PeerStatus, ProcessMetrics, TrustDomain } from '../../api/types'
import { EVENT_META, FALLBACK_META } from '../eventMeta'

/** One audit event drawn on the map: crossing the link, or local to a domain. */
export interface Pulse {
  id: string
  kind: 'cross' | 'local'
  from: DomainKey
  to: DomainKey
  color: string
}

export function pulseOf(e: AuditEvent, at: DomainKey): Pulse {
  const d = e.detail ?? {}
  const meta = EVENT_META[e.event_type] ?? FALLBACK_META
  let from: DomainKey | undefined
  if (e.event_type === 'token_verified' || e.event_type === 'token_rejected') {
    from = domainById(typeof d.issuer === 'string' ? d.issuer : null)?.key
  } else if (e.event_type === 'token_revoked' && d.source === 'peer_sync') {
    from = domainById(typeof d.origin_domain === 'string' ? d.origin_domain : null)?.key ?? othersOf(at)[0]
  }
  const color = e.event_type === 'token_verified' ? 'var(--color-ok)' : meta.color
  return from && from !== at
    ? { id: e.event_id, kind: 'cross', from, to: at, color }
    : { id: e.event_id, kind: 'local', from: at, to: at, color }
}

/** Most particles and rings drawn at once, whatever the event rate. */
export const MAX_PACKETS = 40
export const MAX_RIPPLES = 10

export type ServiceKey = keyof HealthState

export const SAT: { key: ServiceKey; label: string; icon: LucideIcon }[] = [
  { key: 'reachable', label: 'API', icon: Server },
  { key: 'db', label: 'PostgreSQL', icon: Database },
  { key: 'redis', label: 'Redis', icon: MemoryStick },
  { key: 'keys', label: 'Signing keys', icon: KeyRound },
]

export interface Tile {
  label: string
  value: number
  color: string
}

export interface DomainView {
  key: DomainKey
  health: HealthState | undefined
  allUp: boolean | undefined
  name: string | undefined
  fingerprint: string | undefined
  metrics: ProcessMetrics | undefined
  tiles: Tile[]
}

export interface LinkView {
  from: DomainKey
  to: DomainKey
  peer: PeerStatus | undefined
  /** undefined while unknown, then whether the peer key is registered and reachable */
  ready: boolean | undefined
}

function domainView(
  d: DomainKey,
  health: HealthState | undefined,
  self: TrustDomain | undefined,
  metrics: ProcessMetrics | undefined,
  stats: AuditStats | undefined,
): DomainView {
  // Whole-log totals: right at any agent count, unlike counting a recent page.
  const count = (t: string) => stats?.by_type[t] ?? 0
  return {
    key: d,
    health,
    allUp: health ? health.reachable && health.db && health.redis && health.keys : undefined,
    name: self?.name,
    fingerprint: self?.fingerprint,
    metrics,
    tiles: [
      { label: 'Issued', value: count('token_issued'), color: 'var(--color-tokens)' },
      { label: 'Accepted', value: count('token_verified'), color: 'var(--color-ok)' },
      { label: 'Refused', value: count('token_rejected'), color: 'var(--color-bad)' },
      { label: 'Revoked', value: count('token_revoked'), color: 'var(--color-bad)' },
    ],
  }
}

/**
 * Everything the federation map shows, for any number of domains: one view
 * per domain and one trust link per ordered pair (A trusts B is a different
 * link from B trusts A). Pulses are events from the last few seconds, so each
 * animates once.
 */
export function useFederation() {
  const health = usePerDomain(healthQuery)
  const self = usePerDomain((d) => selfQuery(d))
  const metrics = usePerDomain(metricsQuery)
  const stats = usePerDomain(statsQuery)
  const audit = usePerDomain((d, live) => auditQuery(d, live, 200))
  const peers = usePerDomain(peersQuery)
  const [now, setNow] = useState(() => Date.now())
  const [mountedAt] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])

  const domains: Record<DomainKey, DomainView> = Object.fromEntries(
    DOMAIN_KEYS.map((d) => [d, domainView(d, health[d].data, self[d].data, metrics[d].data, stats[d].data)]),
  )

  const links: LinkView[] = DOMAIN_KEYS.flatMap((from) =>
    othersOf(from).map((to) => {
      const peer = peers[from].data?.find((p) => p.peer === DOMAINS[to].id)
      return { from, to, peer, ready: peers[from].data ? !!peer && peer.key_registered && peer.reachable : undefined }
    }),
  )

  const statsData = DOMAIN_KEYS.map((d) => stats[d].data)
  const cross = {
    accepted: statsData.reduce((n, s) => n + (s?.cross.accepted ?? 0), 0),
    refused: statsData.reduce((n, s) => n + (s?.cross.refused ?? 0), 0),
    synced: statsData.reduce((n, s) => n + (s?.cross.synced ?? 0), 0),
  }

  // At 100+ agents a burst is hundreds of events. Draw only the newest few and
  // report the rest as a number, so the scene stays readable and smooth.
  // Cheap enough to redo each render (a few hundred rows, about once a second).
  const crossing: Pulse[] = []
  const local: Pulse[] = []
  DOMAIN_KEYS.forEach((k) => {
    for (const e of audit[k].data ?? []) {
      const t = new Date(e.timestamp).getTime()
      if (t > mountedAt - 3000 && now - t < 7000) {
        const p = pulseOf(e, k)
        ;(p.kind === 'cross' ? crossing : local).push(p)
      }
    }
  })
  // Audit lists are newest first, so slicing keeps the latest.
  const pulses = [...crossing.slice(0, MAX_PACKETS), ...local.slice(0, MAX_RIPPLES)]
  const hidden = crossing.length + local.length - pulses.length

  return { domains, links, cross, pulses, hidden }
}
