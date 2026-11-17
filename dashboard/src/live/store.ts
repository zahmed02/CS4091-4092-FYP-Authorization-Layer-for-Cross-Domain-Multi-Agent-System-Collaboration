import { create } from 'zustand'
import type { DomainKey } from '../api/client'
import { TRAFFIC } from './types'
import type { LinkInfo, LiveMessage, Received } from './types'

const WINDOW_MS = 60_000
const RECENT = 40

const blank = (domain: DomainKey): LinkInfo => ({
  domain,
  state: 'connecting',
  rtt: null,
  viaRedis: null,
  connectedAt: null,
  retryAt: null,
  reconnects: 0,
  received: 0,
  arrivals: [],
  recent: [],
})

interface LiveStore {
  links: Record<DomainKey, LinkInfo>
  patch: (d: DomainKey, p: Partial<LinkInfo>) => void
  received: (d: DomainKey, msg: LiveMessage) => void
}

let nextId = 0

/** A one-line description of a message for the stream inspector. */
function describe(msg: LiveMessage): string {
  switch (msg.type) {
    case 'audit':
      return msg.data.event_type.replace(/_/g, ' ')
    case 'scenario.started':
      return `run ${msg.data.run_id} started (${msg.data.scenario})`
    case 'scenario.event':
      return `${msg.data.event.actor}: ${msg.data.event.kind}`
    case 'scenario.state':
      return `run ${msg.data.run_id} ${msg.data.state.status}`
    case 'resync':
      return 'fell behind, refetching'
    default:
      return msg.type
  }
}

export const useLive = create<LiveStore>((set) => ({
  links: { a: blank('a'), b: blank('b') },

  patch: (d, p) => set((s) => ({ links: { ...s.links, [d]: { ...s.links[d], ...p } } })),

  received: (d, msg) =>
    set((s) => {
      const cur = s.links[d]
      const now = Date.now()
      const next: Partial<LinkInfo> = { received: cur.received + 1 }
      if (TRAFFIC.has(msg.type) || msg.type === 'resync') {
        const from = now - WINDOW_MS
        next.arrivals = [...cur.arrivals.filter((t) => t >= from), now]
        const item: Received = { id: nextId++, type: msg.type, at: now, label: describe(msg) }
        next.recent = [item, ...cur.recent].slice(0, RECENT)
      }
      return { links: { ...s.links, [d]: { ...cur, ...next } } }
    }),
}))

/** True while the domain's socket is open, so polling can stand down. */
export function useLiveOpen(d: DomainKey): boolean {
  return useLive((s) => s.links[d].state === 'open')
}

/** Poll every `ms` only while the live socket is down; push takes over when it is up. */
export function usePollInterval(d: DomainKey, ms: number): number | false {
  return useLiveOpen(d) ? false : ms
}

export function isLiveOpen(d: DomainKey): boolean {
  return useLive.getState().links[d].state === 'open'
}
