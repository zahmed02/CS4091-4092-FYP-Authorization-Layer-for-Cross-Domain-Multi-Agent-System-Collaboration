import { AnimatePresence, motion } from 'framer-motion'
import { RefreshCw, Radio, X } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { DOMAIN_KEYS, DOMAINS } from '../../api/client'
import type { DomainKey } from '../../api/client'
import { cn } from '../../lib/cn'
import { useNow } from '../../lib/useNow'
import { sockets } from '../../live/socket'
import { useLive } from '../../live/store'
import type { LinkInfo, LinkState, LiveType } from '../../live/types'

// ---- small pieces -----------------------------------------------------------

const STATE_TEXT: Record<LinkState, string> = {
  open: 'Live',
  connecting: 'Connecting',
  retrying: 'Reconnecting',
  offline: 'Offline',
  denied: 'Key rejected',
}

const STATE_COLOR: Record<LinkState, string> = {
  open: 'var(--color-ok)',
  connecting: 'var(--color-faint)',
  retrying: 'var(--color-warn)',
  offline: 'var(--color-warn)',
  denied: 'var(--color-bad)',
}

/** Worst state across both links decides the pill's overall colour. */
const SEVERITY: LinkState[] = ['denied', 'offline', 'retrying', 'connecting', 'open']

function overall(links: LinkInfo[]): LinkState {
  return SEVERITY.find((s) => links.some((l) => l.state === s)) ?? 'connecting'
}

function buckets(arrivals: number[], now: number, count: number, widthMs: number): number[] {
  const out = new Array<number>(count).fill(0)
  const start = now - count * widthMs
  for (const t of arrivals) {
    if (t < start) continue
    const i = Math.min(count - 1, Math.floor((t - start) / widthMs))
    out[i] += 1
  }
  return out
}

/**
 * Event traffic as a trace: one point per time bucket, newest on the right.
 * Flat means quiet, not broken; a broken link is shown by colour and text.
 */
function Trace({
  link,
  now,
  width,
  height,
  count,
  widthMs,
}: {
  link: LinkInfo
  now: number
  width: number
  height: number
  count: number
  widthMs: number
}) {
  const gid = useId()
  const color = DOMAINS[link.domain].color
  const data = buckets(link.arrivals, now, count, widthMs)
  const peak = Math.max(3, ...data)
  const pad = 1.5
  const step = (width - pad * 2) / (count - 1)
  const pts = data.map((v, i) => [pad + i * step, height - pad - (v / peak) * (height - pad * 2)])
  const line = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`).join('')
  const area = `${line}L${pts[pts.length - 1][0].toFixed(1)},${height}L${pad},${height}Z`
  const live = link.state === 'open'
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden className="block overflow-visible">
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.35} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      <path d={area} fill={live ? `url(#${gid})` : 'none'} />
      <path
        d={line}
        fill="none"
        stroke={live ? color : 'var(--color-faint)'}
        strokeWidth={1.4}
        strokeLinejoin="round"
        strokeLinecap="round"
        strokeDasharray={live ? undefined : '2 3'}
      />
      {live && (
        <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r={1.9} fill={color} />
      )}
    </svg>
  )
}

function StatusDot({ state }: { state: LinkState }) {
  const color = STATE_COLOR[state]
  return (
    <span className="relative flex h-2 w-2 shrink-0">
      {state === 'open' && (
        <motion.span
          className="absolute inline-flex h-full w-full rounded-full"
          style={{ background: color }}
          animate={{ scale: [1, 2.4], opacity: [0.55, 0] }}
          transition={{ duration: 1.8, repeat: Infinity }}
        />
      )}
      <span className="relative inline-flex h-2 w-2 rounded-full" style={{ background: color }} />
    </span>
  )
}

function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000))
  return s < 1 ? 'now' : s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ago`
}

function stateLine(l: LinkInfo, now: number): string {
  switch (l.state) {
    case 'open':
      return l.connectedAt ? `Connected for ${duration(now - l.connectedAt)}` : 'Connected'
    case 'connecting':
      return 'Opening the WebSocket'
    case 'retrying':
      return l.retryAt ? `Retrying in ${duration(l.retryAt - now)}` : 'Retrying'
    case 'offline':
      return 'This browser is offline. Reconnects when the network returns.'
    case 'denied':
      return `The backend rejected the admin key. Check ADMIN_KEY_${l.domain.toUpperCase()} in dashboard/.env.local.`
  }
}

const TYPE_TONE: Partial<Record<LiveType, string>> = {
  audit: 'text-tokens',
  'scenario.event': 'text-collab',
  'scenario.started': 'text-collab',
  'scenario.state': 'text-collab',
  resync: 'text-warn',
}

// ---- inspector --------------------------------------------------------------

function Stat({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <div title={title} className="min-w-0">
      <p className="text-[10.5px] text-faint">{label}</p>
      <p className="truncate font-mono text-[12.5px] font-medium text-fg tabular-nums">{value}</p>
    </div>
  )
}

function DomainSection({ link, now }: { link: LinkInfo; now: number }) {
  const meta = DOMAINS[link.domain]
  const perMin = link.arrivals.filter((t) => t >= now - 60_000).length
  const canRetry = link.state !== 'open' && link.state !== 'connecting'
  return (
    <section className="space-y-3 px-4 py-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-extrabold" style={{ color: meta.color }}>
            <StatusDot state={link.state} />
            {meta.label}
          </p>
          <p className={cn('mt-0.5 text-xs', link.state === 'denied' ? 'text-bad' : 'text-dim')}>
            {stateLine(link, now)}
          </p>
        </div>
        {canRetry && (
          <button
            type="button"
            onClick={() => sockets[link.domain]?.retryNow()}
            className="flex shrink-0 items-center gap-1.5 rounded-md border border-line bg-raised px-2 py-1 text-[11px] font-semibold text-fg hover:border-accent/50"
          >
            <RefreshCw size={12} /> Reconnect now
          </button>
        )}
      </div>

      <div className="grid grid-cols-4 gap-2">
        <Stat label="Round trip" value={link.rtt === null ? 'n/a' : `${link.rtt.toFixed(0)} ms`} title="Ping to the backend and back over this socket" />
        <Stat label="Events/min" value={String(perMin)} title="Audit and scenario messages in the last minute" />
        <Stat label="Received" value={link.received.toLocaleString()} title="All messages since the page loaded, figures included" />
        <Stat label="Reconnects" value={String(link.reconnects)} />
      </div>

      <div className="rounded-lg border border-line bg-bg/50 px-2.5 pb-1.5 pt-2">
        <div className="mb-1 flex items-baseline justify-between text-[10.5px] text-faint">
          <span>Events, last 60 seconds</span>
          <span
            title={
              link.viaRedis === false
                ? 'Redis pub/sub is not delivering, so this backend process sends events to its sockets directly. Fine for one worker; several workers need pub/sub.'
                : 'How the backend fans events out to sockets'
            }
          >
            {link.viaRedis === null ? '' : link.viaRedis ? 'via Redis pub/sub' : 'direct (no pub/sub)'}
          </span>
        </div>
        <Trace link={link} now={now} width={300} height={34} count={60} widthMs={1000} />
      </div>

      {link.recent.length > 0 ? (
        <ul className="space-y-1">
          {link.recent.slice(0, 5).map((r) => (
            <li key={r.id} className="flex items-baseline gap-2 text-[11.5px]">
              <span className={cn('w-[86px] shrink-0 truncate font-mono text-[10.5px]', TYPE_TONE[r.type] ?? 'text-dim')}>
                {r.type}
              </span>
              <span className="min-w-0 flex-1 truncate text-dim">{r.label}</span>
              <span className="shrink-0 text-[10.5px] text-faint tabular-nums">{ago(r.at, now)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[11.5px] text-faint">
          No activity yet. Issue a token or start a scenario and it appears here as it happens.
        </p>
      )}
    </section>
  )
}

// ---- the header control -----------------------------------------------------

export function LiveLink() {
  const links = useLive((s) => s.links)
  const [open, setOpen] = useState(false)
  const now = useNow(true)
  const ref = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const list = DOMAIN_KEYS.map((d) => links[d])
  const state = overall(list)

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
        title={`Live WebSocket links to the ${DOMAIN_KEYS.length} trust domains`}
        className={cn(
          'flex items-center gap-2.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition-colors',
          state === 'open' ? 'border-ok/30 bg-ok/[0.06]' : state === 'denied' ? 'border-bad/40 bg-bad/10' : state === 'connecting' ? 'border-line bg-raised/70' : 'border-warn/40 bg-warn/10',
        )}
      >
        <span className="flex items-center gap-1.5" style={{ color: STATE_COLOR[state] }}>
          <StatusDot state={state} />
          {STATE_TEXT[state]}
        </span>
        {list.map((l) => (
          <span key={l.domain} className="flex items-center gap-1.5" title={`${DOMAINS[l.domain].label}: ${STATE_TEXT[l.state]}`}>
            <Trace link={l} now={now} width={44} height={16} count={30} widthMs={2000} />
            <span className="w-[38px] text-left font-mono text-[10.5px] text-dim tabular-nums">
              {l.state === 'open' ? (l.rtt === null ? '...' : `${l.rtt.toFixed(0)}ms`) : DOMAINS[l.domain].label.slice(-1)}
            </span>
          </span>
        ))}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            id={panelId}
            role="dialog"
            aria-label="Live stream"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            className="absolute left-0 top-[calc(100%+8px)] z-40 w-[min(360px,calc(100vw-32px))] origin-top-left overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_24px_60px_-20px_rgba(0,0,0,0.8)]"
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
              <p className="flex items-center gap-2 text-sm font-extrabold">
                <Radio size={15} className="text-accent" /> Live stream
              </p>
              <button type="button" aria-label="Close" onClick={() => setOpen(false)} className="rounded p-1 text-dim hover:text-fg">
                <X size={15} />
              </button>
            </div>
            <div className="divide-y divide-line">
              {list.map((l) => (
                <DomainSection key={l.domain} link={l} now={now} />
              ))}
            </div>
            <p className="border-t border-line bg-bg/40 px-4 py-2.5 text-[11px] leading-relaxed text-faint">
              Pages update the moment the backend commits an event. If a link drops, they poll
              until it returns, then catch up on anything missed.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

/** Shown under the header while a link is down, so a presenter knows the screen is not live. */
export function LinkBanner() {
  const links = useLive((s) => s.links)
  const now = useNow(true)
  const down = DOMAIN_KEYS.map((d) => links[d]).filter(
    (l) => l.state === 'retrying' || l.state === 'offline' || l.state === 'denied',
  )
  const first = down[0] as LinkInfo | undefined
  return (
    <AnimatePresence initial={false}>
      {first && (
        <motion.div
          key="banner"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          className="overflow-hidden"
        >
          <div
            role="status"
            className={cn(
              'flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-6 py-2 text-xs',
              first.state === 'denied' ? 'border-bad/30 bg-bad/10 text-bad' : 'border-warn/30 bg-warn/10 text-warn',
            )}
          >
            <span className="font-bold">
              {down.map((l) => DOMAINS[l.domain].label).join(' and ')} live link{' '}
              {first.state === 'denied' ? 'refused' : 'lost'}.
            </span>
            <span className="text-dim">
              {first.state === 'denied'
                ? stateLine(first, now)
                : `Showing polled data. ${stateLine(first, now)}`}
            </span>
            {first.state !== 'denied' && (
              <button
                type="button"
                onClick={() => down.forEach((l) => sockets[l.domain as DomainKey]?.retryNow())}
                className="ml-auto flex items-center gap-1.5 rounded-md border border-warn/40 px-2 py-0.5 font-semibold hover:bg-warn/10"
              >
                <RefreshCw size={12} /> Reconnect now
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
