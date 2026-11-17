import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { DOMAIN_KEYS } from '../api/client'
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
  links: Object.fromEntries(DOMAIN_KEYS.map((k) => [k, blank(k)])),

  patch: (d, p) => set((s) => ({ links: { ...s.links, [d]: { ...s.links[d], ...p } } })),

  // Counted per message but committed a few times a second: re-rendering the
  // header for each of several hundred events in a burst would stall the page.
  received: (d, msg) => {
    const b = (buffer[d] ??= { count: 0, items: [] })
    b.count += 1
    if (TRAFFIC.has(msg.type) || msg.type === 'resync') {
      b.items.push({ id: nextId++, type: msg.type, at: Date.now(), label: describe(msg) })
    }
    flushTimer ??= setTimeout(() => {
      flushTimer = null
      const pending = buffer
      buffer = {}
      set((s) => {
        const links = { ...s.links }
        for (const k of Object.keys(pending) as DomainKey[]) {
          const cur = links[k]
          const { count, items } = pending[k]!
          const from = Date.now() - WINDOW_MS
          links[k] = {
            ...cur,
            received: cur.received + count,
            arrivals: items.length
              ? [...cur.arrivals.filter((t) => t >= from), ...items.map((i) => i.at)]
              : cur.arrivals,
            recent: items.length ? [...items.reverse(), ...cur.recent].slice(0, RECENT) : cur.recent,
          }
        }
        return { links }
      })
    }, 200)
  },
}))

let buffer: Partial<Record<DomainKey, { count: number; items: Received[] }>> = {}
let flushTimer: ReturnType<typeof setTimeout> | null = null

/** True while the domain's socket is open, so polling can stand down. */
export function useLiveOpen(d: DomainKey): boolean {
  return useLive((s) => s.links[d].state === 'open')
}

/** Whether each domain's socket is open, for components that read every domain. */
export function useLiveOpenMap(): Record<DomainKey, boolean> {
  return useLive(useShallow((s) => Object.fromEntries(DOMAIN_KEYS.map((k) => [k, s.links[k]?.state === 'open']))))
}

/** Poll every `ms` only while the live socket is down; push takes over when it is up. */
export function usePollInterval(d: DomainKey, ms: number): number | false {
  return useLiveOpen(d) ? false : ms
}

export function isLiveOpen(d: DomainKey): boolean {
  return useLive.getState().links[d].state === 'open'
}
