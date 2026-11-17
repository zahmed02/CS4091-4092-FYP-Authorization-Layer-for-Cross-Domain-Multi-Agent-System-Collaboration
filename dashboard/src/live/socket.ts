import type { DomainKey } from '../api/client'
import { useLive } from './store'
import type { LiveMessage } from './types'

const PING_EVERY_MS = 10_000
const PONG_DEADLINE_MS = 6_000
const BACKOFF_MIN_MS = 500
const BACKOFF_MAX_MS = 15_000

/** Close code the backend uses when the admin key is missing or wrong. */
export const CLOSE_DENIED = 4401
const CLOSE_STALE = 4000

function liveUrl(d: DomainKey): string {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
  // Same origin as the page: the Vite proxy forwards it and adds the admin key.
  return `${proto}://${window.location.host}/proxy/${d}/api/v1/live`
}

/** Open sockets by domain, so the header can offer "Reconnect now". */
export const sockets: Partial<Record<DomainKey, LiveSocket>> = {}

/**
 * One self-healing WebSocket to one trust domain.
 *
 * Reconnects with capped exponential backoff and jitter, detects a silently
 * dead connection with application-level pings, retries at once when the
 * browser comes back online, and gives up only when the server rejects the
 * admin key (retrying cannot fix that).
 */
export class LiveSocket {
  private ws: WebSocket | null = null
  private attempt = 0
  private stopped = true
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private pongTimer: ReturnType<typeof setTimeout> | null = null
  private readonly d: DomainKey
  private readonly onMessage: (msg: LiveMessage) => void

  constructor(d: DomainKey, onMessage: (msg: LiveMessage) => void) {
    this.d = d
    this.onMessage = onMessage
  }

  start(): void {
    if (!this.stopped) return
    this.stopped = false
    window.addEventListener('online', this.handleOnline)
    window.addEventListener('offline', this.handleOffline)
    this.open()
  }

  stop(): void {
    this.stopped = true
    window.removeEventListener('online', this.handleOnline)
    window.removeEventListener('offline', this.handleOffline)
    this.clearTimers()
    const ws = this.ws
    this.ws = null
    if (ws) {
      ws.onclose = null
      ws.close(1000, 'dashboard closed')
    }
  }

  /** Skip the backoff wait and try now (the "Reconnect" button). */
  retryNow(): void {
    if (this.stopped) return
    this.attempt = 0
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return
    this.clearTimers()
    this.open()
  }

  private readonly handleOnline = () => this.retryNow()

  private readonly handleOffline = () => {
    this.ws?.close(CLOSE_STALE, 'browser offline')
  }

  private patch(p: Parameters<ReturnType<typeof useLive.getState>['patch']>[1]): void {
    useLive.getState().patch(this.d, p)
  }

  private open(): void {
    this.patch({ state: 'connecting', retryAt: null })
    let ws: WebSocket
    try {
      ws = new WebSocket(liveUrl(this.d))
    } catch {
      this.scheduleRetry()
      return
    }
    this.ws = ws

    ws.onopen = () => {
      this.attempt = 0
      this.patch({ state: 'open', connectedAt: Date.now(), retryAt: null })
      this.pingTimer = setInterval(() => this.ping(), PING_EVERY_MS)
      this.ping()
    }

    ws.onmessage = (e: MessageEvent<string>) => {
      let msg: LiveMessage
      try {
        msg = JSON.parse(e.data) as LiveMessage
      } catch {
        return
      }
      if (msg.type === 'pong') {
        if (this.pongTimer) clearTimeout(this.pongTimer)
        this.pongTimer = null
        this.patch({ rtt: Math.max(0, performance.now() - msg.data.t) })
        return
      }
      if (msg.type === 'hello') this.patch({ viaRedis: msg.data.via_redis })
      useLive.getState().received(this.d, msg)
      this.onMessage(msg)
    }

    ws.onclose = (e: CloseEvent) => {
      this.clearTimers()
      this.ws = null
      if (this.stopped) return
      if (e.code === CLOSE_DENIED) {
        this.patch({ state: 'denied', connectedAt: null, rtt: null })
        return
      }
      this.scheduleRetry()
    }
  }

  private ping(): void {
    const ws = this.ws
    if (!ws || ws.readyState !== WebSocket.OPEN) return
    ws.send(JSON.stringify({ type: 'ping', t: performance.now() }))
    if (this.pongTimer) return
    this.pongTimer = setTimeout(() => {
      // No answer: the TCP connection may be dead without a close frame.
      this.pongTimer = null
      ws.close(CLOSE_STALE, 'pong timeout')
    }, PONG_DEADLINE_MS)
  }

  private scheduleRetry(): void {
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    const base = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** this.attempt)
    const delay = Math.round(base * (0.7 + Math.random() * 0.6))
    this.attempt += 1
    const { reconnects } = useLive.getState().links[this.d]
    this.patch({
      state: offline ? 'offline' : 'retrying',
      connectedAt: null,
      rtt: null,
      retryAt: offline ? null : Date.now() + delay,
      reconnects: reconnects + 1,
    })
    if (offline) return // the 'online' event reconnects
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.open()
    }, delay)
  }

  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (this.pingTimer) clearInterval(this.pingTimer)
    if (this.pongTimer) clearTimeout(this.pongTimer)
    this.retryTimer = this.pingTimer = this.pongTimer = null
  }
}
