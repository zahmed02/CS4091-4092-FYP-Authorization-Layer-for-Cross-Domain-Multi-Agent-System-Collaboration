import type { DomainKey } from '../api/client'
import type { AuditEvent, Pace, ProcessMetrics, RunStatus, RunSummary, ScenarioEvent } from '../api/types'
import type { HealthState } from '../api/queries'

/** The run fields the backend pushes with every scenario message. */
export interface LiveRunState {
  status: RunStatus
  exit_code: number | null
  error: string | null
  mode: Pace
  waiting: string | null
  last_seq: number
}

interface Envelope<T extends string, D> {
  type: T
  domain: string
  ts: number
  data: D
}

export type LiveMessage =
  | Envelope<'hello', { protocol: number; server_time: number; via_redis: boolean; subscribers: number; metrics_every_s: number }>
  | Envelope<'audit', AuditEvent>
  | Envelope<'scenario.started', RunSummary & { pace: Pace }>
  | Envelope<'scenario.event', { run_id: string; event: ScenarioEvent; state: LiveRunState }>
  | Envelope<'scenario.state', { run_id: string; state: LiveRunState }>
  | Envelope<'metrics', ProcessMetrics>
  | Envelope<'health', HealthState>
  | Envelope<'pong', { t: number; server_time: number }>
  | Envelope<'resync', { reason: string }>

export type LiveType = LiveMessage['type']

export type LinkState = 'connecting' | 'open' | 'retrying' | 'denied' | 'offline'

/** Message types that are real activity, as opposed to heartbeat figures. */
export const TRAFFIC: ReadonlySet<LiveType> = new Set(['audit', 'scenario.started', 'scenario.event', 'scenario.state'])

export interface Received {
  id: number
  type: LiveType
  at: number
  label: string
}

export interface LinkInfo {
  domain: DomainKey
  state: LinkState
  rtt: number | null
  viaRedis: boolean | null
  connectedAt: number | null
  retryAt: number | null
  reconnects: number
  received: number
  /** Arrival times (ms) of recent traffic messages, newest last. */
  arrivals: number[]
  recent: Received[]
}
