import { motion } from 'framer-motion'
import { Container, Database, MemoryStick, Server } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { DOMAIN_KEYS, DOMAINS } from '../api/client'
import type { DomainKey } from '../api/client'
import { healthQuery, usePerDomain } from '../api/queries'
import type { HealthState } from '../api/queries'
import { LiveLink } from '../components/live/LiveLink'
import { cn } from '../lib/cn'
import type { NavItem } from './nav'


type Light = 'up' | 'down' | 'wait'

function Dot({ state }: { state: Light }) {
  const color =
    state === 'up' ? 'var(--color-ok)' : state === 'down' ? 'var(--color-bad)' : 'var(--color-faint)'
  return (
    <span className="relative flex h-2 w-2 shrink-0">
      {state === 'up' && (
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

function Chip({
  icon: Icon,
  label,
  state,
  title,
}: {
  icon: LucideIcon
  label: string
  state: Light
  title: string
}) {
  return (
    <span
      title={title}
      className={cn(
        'flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold',
        state === 'down' ? 'border-bad/40 bg-bad/10 text-bad' : 'border-line bg-raised/70 text-dim',
      )}
    >
      <Dot state={state} />
      <Icon size={12} />
      {label}
    </span>
  )
}

const light = (ok: boolean | undefined, pending: boolean): Light =>
  pending ? 'wait' : ok ? 'up' : 'down'

function DomainStatus({ d, data, isPending }: { d: DomainKey; data: HealthState | undefined; isPending: boolean }) {
  const meta = DOMAINS[d]
  // Ports come from domains.json, matching docker-compose.yml and the uvicorn commands.
  const p = { api: meta.port, db: meta.dbPort ?? '?', redis: meta.redisPort ?? '?' }
  const state = (ok: boolean | undefined) => light(ok, isPending)
  return (
    <div
      className="flex items-center gap-1.5 rounded-xl border px-2 py-1.5"
      style={{ borderColor: `color-mix(in srgb, ${meta.color} 35%, var(--color-line))` }}
    >
      <span className="px-1 text-xs font-extrabold" style={{ color: meta.color }}>
        {meta.label}
      </span>
      <Chip icon={Server} label={`API :${p.api}`} state={state(data?.reachable)} title={`${meta.label} backend on port ${p.api}`} />
      <Chip icon={Database} label={`PostgreSQL :${p.db}`} state={state(data?.db)} title={`${meta.label} database connection`} />
      <Chip icon={MemoryStick} label={`Redis :${p.redis}`} state={state(data?.redis)} title={`${meta.label} revocation registry`} />
    </div>
  )
}

function DockerStatus({ health }: { health: Record<DomainKey, { data?: HealthState; isPending: boolean }> }) {
  const all = DOMAIN_KEYS.map((k) => health[k])
  const pending = all.some((h) => h.isPending)
  // Each domain has a PostgreSQL and a Redis container. A database or Redis
  // answering from the backend means its container is up.
  const total = DOMAIN_KEYS.length * 2
  const running = all.flatMap((h) => [h.data?.db, h.data?.redis]).filter(Boolean).length
  const state: Light = pending ? 'wait' : running === total ? 'up' : 'down'
  return (
    <Chip
      icon={Container}
      label={pending ? 'Docker' : `Docker ${running}/${total}`}
      state={state}
      title="PostgreSQL and Redis containers for every domain, judged by the backends' health checks"
    />
  )
}

export function Header({ item }: { item: NavItem }) {
  const health = usePerDomain(healthQuery)
  return (
    <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-bg px-6 py-3">
      <div className="flex items-center gap-3">
        <span
          className="flex h-9 w-9 items-center justify-center rounded-lg border"
          style={{
            color: item.color,
            borderColor: `color-mix(in srgb, ${item.color} 45%, transparent)`,
            background: `color-mix(in srgb, ${item.color} 12%, transparent)`,
          }}
        >
          <item.icon size={18} />
        </span>
        <div className="leading-tight">
          <h1 className="text-base font-extrabold tracking-tight">{item.label}</h1>
          <p className="text-xs text-dim">{item.summary}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <LiveLink />
        <DockerStatus health={health} />
        {DOMAIN_KEYS.map((k) => (
          <DomainStatus key={k} d={k} data={health[k].data} isPending={health[k].isPending} />
        ))}
      </div>
    </header>
  )
}
