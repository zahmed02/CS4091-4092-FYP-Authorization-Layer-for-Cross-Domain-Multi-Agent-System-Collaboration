import { useQueryClient } from '@tanstack/react-query'
import type { QueryClient, QueryKey } from '@tanstack/react-query'
import { useEffect } from 'react'
import { DOMAIN_KEYS } from '../api/client'
import type { DomainKey } from '../api/client'
import type { AuditEvent } from '../api/types'
import { useScenario } from '../store/scenario'
import { LiveSocket, sockets } from './socket'
import type { LiveMessage } from './types'

// Which cached queries an audit event makes stale, by event type.
const STALE_ON: Record<string, string[]> = {
  token_issued: ['token-ledger', 'teams'],
  token_verified: ['token-ledger'],
  token_rejected: ['token-ledger'],
  token_revoked: ['token-ledger', 'peers'],
  trust_domain_configured: ['trust-domains', 'peers', 'self'],
  task_join_requested: ['contributions'],
  task_assigned: ['contributions'],
  task_completed: ['contributions'],
}

/** Newest first, no duplicates, capped at the query's own limit. */
function mergeAudit(old: AuditEvent[], row: AuditEvent, limit: number): AuditEvent[] {
  if (old.some((e) => e.event_id === row.event_id)) return old
  const out = [row, ...old]
  if (old.length > 0 && old[0].timestamp > row.timestamp) {
    out.sort((x, y) => (x.timestamp < y.timestamp ? 1 : x.timestamp > y.timestamp ? -1 : 0))
  }
  return out.slice(0, limit)
}

function createRouter(qc: QueryClient, d: DomainKey) {
  // Bursts (a 4-agent scenario) produce many events in a few ms; refetch each
  // stale query once per burst rather than once per event.
  const timers = new Map<string, ReturnType<typeof setTimeout>>()
  const invalidateSoon = (key: QueryKey) => {
    const id = JSON.stringify(key)
    if (timers.has(id)) return
    timers.set(
      id,
      setTimeout(() => {
        timers.delete(id)
        void qc.invalidateQueries({ queryKey: key })
      }, 250),
    )
  }

  const pushAudit = (row: AuditEvent) => {
    const cache = qc.getQueryCache()
    for (const q of cache.findAll({ queryKey: ['audit', d] })) {
      const limit = Number(q.queryKey[2]) || 200
      qc.setQueryData<AuditEvent[]>(q.queryKey, (old) => (old ? mergeAudit(old, row, limit) : old))
    }
    // A paused Audit page keys its feed with 'paused' and is left untouched.
    for (const q of cache.findAll({ queryKey: ['audit-feed', d] })) {
      if (q.queryKey[3] !== 'live') continue
      const limit = Number(q.queryKey[2]) || 200
      qc.setQueryData<AuditEvent[]>(q.queryKey, (old) => (old ? mergeAudit(old, row, limit) : old))
    }
    for (const key of STALE_ON[row.event_type] ?? []) invalidateSoon([key, d])
  }

  // Everything this domain's pages show, refetched once: after (re)connecting
  // nothing missed while the socket was down stays missing.
  const catchUp = () => {
    void qc.invalidateQueries({ predicate: (q) => q.queryKey[1] === d })
    if (d === 'a') {
      void qc.invalidateQueries({ queryKey: ['run-history'] })
      const sc = useScenario.getState()
      void (sc.runId ? sc.syncRun() : sc.adoptActive())
    }
  }

  return (msg: LiveMessage) => {
    switch (msg.type) {
      case 'hello':
      case 'resync':
        catchUp()
        break
      case 'audit':
        pushAudit(msg.data)
        break
      case 'metrics':
        qc.setQueryData(['metrics', d], msg.data)
        break
      case 'health':
        qc.setQueryData(['health', d], msg.data)
        break
      case 'scenario.started':
        invalidateSoon(['run-history'])
        useScenario.getState().applyLive(msg)
        break
      case 'scenario.state':
        if (msg.data.state.status !== 'running') invalidateSoon(['run-history'])
        useScenario.getState().applyLive(msg)
        break
      case 'scenario.event':
        useScenario.getState().applyLive(msg)
        break
    }
  }
}

/** Mount once near the root: one socket per trust domain for the whole app. */
export function LiveBridge() {
  const qc = useQueryClient()
  useEffect(() => {
    for (const d of DOMAIN_KEYS) {
      const s = new LiveSocket(d, createRouter(qc, d))
      sockets[d] = s
      s.start()
    }
    return () => {
      for (const d of DOMAIN_KEYS) {
        sockets[d]?.stop()
        delete sockets[d]
      }
    }
  }, [qc])
  return null
}
