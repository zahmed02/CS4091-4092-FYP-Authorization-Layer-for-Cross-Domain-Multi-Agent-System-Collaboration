import { queryOptions, useQueries, useQuery } from '@tanstack/react-query'
import type { UseQueryOptions, UseQueryResult } from '@tanstack/react-query'
import { api, DOMAIN_KEYS, root, RUNNER } from './client'
import type { DomainKey } from './client'
import { useLiveOpen, useLiveOpenMap, usePollInterval } from '../live/store'
import type {
  AuditEvent,
  AuditStats,
  Contribution,
  PeerStatus,
  ProcessMetrics,
  RunSummary,
  ScenarioConfig,
  TrustDomain,
  VerificationResult,
} from './types'

export interface HealthState {
  reachable: boolean
  db: boolean
  redis: boolean
  keys: boolean
}

// Each query has an options factory taking the domain and whether its live
// socket is open. Every refetchInterval is a fallback: while the socket is
// open the backend pushes these figures and the polling stops. The factories
// let one component read the same thing from every domain (usePerDomain),
// however many domains are configured.

export const healthQuery = (d: DomainKey, live: boolean) =>
  queryOptions({
    queryKey: ['health', d],
    refetchInterval: live ? false : 4000,
    queryFn: async (): Promise<HealthState> => {
      const paths = ['/health', '/health/db', '/health/redis', '/health/keys']
      const res = await Promise.allSettled(paths.map((p) => root[d].get(p)))
      const ok = res.map((r) => r.status === 'fulfilled')
      return { reachable: ok[0], db: ok[1], redis: ok[2], keys: ok[3] }
    },
  })

export const selfQuery = (d: DomainKey) =>
  queryOptions({
    queryKey: ['self', d],
    queryFn: async () => (await api[d].get<TrustDomain>('/trust-domains/self')).data,
  })

export const peersQuery = (d: DomainKey, live: boolean) =>
  queryOptions({
    queryKey: ['peers', d],
    refetchInterval: live ? false : 8000,
    queryFn: async () => (await api[d].get<PeerStatus[]>('/revocations/peers')).data,
  })

export const auditQuery = (d: DomainKey, live: boolean, limit = 200) =>
  queryOptions({
    queryKey: ['audit', d, limit],
    refetchInterval: live ? false : 2500,
    queryFn: async () => (await api[d].get<AuditEvent[]>('/audit-events', { params: { limit } })).data,
  })

/** Counters for the whole log. The live bridge advances them per event; a
 * re-count each minute corrects any event that landed during a refetch. */
export const statsQuery = (d: DomainKey, live: boolean) =>
  queryOptions({
    queryKey: ['audit-stats', d],
    refetchInterval: live ? 60_000 : 5000,
    queryFn: async () => (await api[d].get<AuditStats>('/audit-events/stats')).data,
  })

export const metricsQuery = (d: DomainKey, live: boolean) =>
  queryOptions({
    queryKey: ['metrics', d],
    refetchInterval: live ? false : 4000,
    queryFn: async () => (await api[d].get<ProcessMetrics>('/metrics/process')).data,
  })

/** One query per configured domain, keyed by domain. */
export function usePerDomain<T>(
  // The key type is left open: each factory's key is a different tuple.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  factory: (d: DomainKey, live: boolean) => UseQueryOptions<T, Error, T, any>,
): Record<DomainKey, UseQueryResult<T>> {
  const open = useLiveOpenMap()
  const results = useQueries({ queries: DOMAIN_KEYS.map((d) => factory(d, open[d])) }) as UseQueryResult<T>[]
  return Object.fromEntries(DOMAIN_KEYS.map((d, i) => [d, results[i]]))
}

export function useHealth(d: DomainKey) {
  return useQuery(healthQuery(d, useLiveOpen(d)))
}

export function useSelfDomain(d: DomainKey) {
  return useQuery(selfQuery(d))
}

export function usePeers(d: DomainKey) {
  return useQuery(peersQuery(d, useLiveOpen(d)))
}

export function useAuditEvents(d: DomainKey, limit = 200) {
  return useQuery(auditQuery(d, useLiveOpen(d), limit))
}

export function useAuditStats(d: DomainKey) {
  return useQuery(statsQuery(d, useLiveOpen(d)))
}

export function useProcessMetrics(d: DomainKey) {
  return useQuery(metricsQuery(d, useLiveOpen(d)))
}

export function useContributions(
  d: DomainKey,
  taskId: string | null,
  enabled: boolean,
  polling: boolean,
  settledKey: string,
) {
  const live = useLiveOpen(d)
  return useQuery({
    queryKey: ['contributions', d, taskId, settledKey],
    enabled: enabled && taskId !== null,
    refetchInterval: polling && !live ? 1500 : false,
    queryFn: async () =>
      (await api[d].get<{ contributions: Contribution[] }>(`/collab/${taskId}/contributions`))
        .data.contributions,
  })
}

export function useScenarioConfig() {
  return useQuery({
    queryKey: ['scenario-config'],
    queryFn: async () => (await api[RUNNER].get<ScenarioConfig>('/scenarios/config')).data,
  })
}

export function useRunHistory() {
  return useQuery({
    queryKey: ['run-history'],
    refetchInterval: usePollInterval(RUNNER, 6000),
    queryFn: async () => (await api[RUNNER].get<{ runs: RunSummary[] }>('/scenarios/runs')).data.runs,
  })
}

export async function verifyToken(
  d: DomainKey,
  token: string,
  requiredAction?: string,
): Promise<VerificationResult> {
  const res = await api[d].post<VerificationResult>('/verify', {
    token,
    required_action: requiredAction ?? null,
  })
  return res.data
}
