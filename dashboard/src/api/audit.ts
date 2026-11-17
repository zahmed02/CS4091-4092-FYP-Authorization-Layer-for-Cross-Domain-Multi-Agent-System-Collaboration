import { useQuery } from '@tanstack/react-query'
import { api } from './client'
import type { DomainKey } from './client'
import type { AuditEvent } from './types'
import { useLiveOpen } from '../live/store'

/**
 * The Audit page feed. While live, new rows arrive over the socket (the key's
 * 'live' marker tells the live bridge to merge into it); polling is only the
 * fallback. Paused, the key changes to 'paused' and the list stays frozen.
 */
export function useAuditFeed(d: DomainKey, limit: number, live: boolean) {
  const open = useLiveOpen(d)
  return useQuery({
    queryKey: ['audit-feed', d, limit, live ? 'live' : 'paused'],
    refetchInterval: live && !open ? 3000 : false,
    queryFn: async () => (await api[d].get<AuditEvent[]>('/audit-events', { params: { limit } })).data,
  })
}
