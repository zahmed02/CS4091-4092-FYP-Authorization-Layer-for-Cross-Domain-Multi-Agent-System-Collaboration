import { Box, Square } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { DOMAIN_KEYS, DOMAINS } from '../../api/client'
import { cn } from '../../lib/cn'
import { megabytes } from '../../lib/format'
import { useFederation } from './federation'
import type { DomainView, LinkView } from './federation'
import { FederationMap } from './FederationMap'

// three.js is large; only download it when the 3D view is actually shown.
const FederationScene = lazy(() => import('./FederationScene'))

type Mode = '3d' | 'flat'
const KEY = 'overview.mapMode'

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas')
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'))
  } catch {
    return false
  }
}

function initialMode(canGl: boolean): Mode {
  if (!canGl) return 'flat'
  try {
    return window.localStorage.getItem(KEY) === 'flat' ? 'flat' : '3d'
  } catch {
    return '3d'
  }
}

function DomainStats({ view }: { view: DomainView }) {
  const meta = DOMAINS[view.key]
  return (
    <div className="min-w-0">
      <p className="mb-2 text-xs font-extrabold" style={{ color: meta.color }}>
        {meta.label}
      </p>
      <div className="grid grid-cols-4 gap-2">
        {view.tiles.map((t) => (
          <div key={t.label} className="rounded-xl border bg-panel px-2 py-2 text-center" style={{ borderColor: `color-mix(in srgb, ${t.color} 40%, var(--color-line))` }}>
            <p className="text-xl font-extrabold tabular-nums" style={{ color: t.color }}>
              {t.value}
            </p>
            <p className="text-[11px] text-dim">{t.label}</p>
          </div>
        ))}
      </div>
      {view.metrics && (
        <p className="mt-2 text-[11px] text-faint">
          Memory {megabytes(view.metrics.rss_bytes)}, {view.metrics.redis_keys} revoked in Redis, audit on verify{' '}
          {view.metrics.audit_verifications ? 'on' : 'off'}
        </p>
      )}
    </div>
  )
}

/**
 * Who trusts whom, for any number of domains: row = the domain checking
 * tokens, column = the issuer it accepts them from.
 */
function TrustMatrix({ links }: { links: LinkView[] }) {
  const at = (from: string, to: string) => links.find((l) => l.from === from && l.to === to)
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[420px] border-separate border-spacing-0 text-xs">
        <caption className="mb-2 text-left text-[11px] text-dim">
          Trust between domains. Each row is a domain; each column is a domain whose tokens it accepts and notifies of revocations.
        </caption>
        <thead>
          <tr>
            <th className="px-2 py-1.5 text-left font-semibold text-faint" scope="col">
              Trusts
            </th>
            {DOMAIN_KEYS.map((k) => (
              <th key={k} scope="col" className="px-2 py-1.5 text-left font-extrabold" style={{ color: DOMAINS[k].color }}>
                {DOMAINS[k].label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DOMAIN_KEYS.map((from) => (
            <tr key={from}>
              <th scope="row" className="border-t border-line px-2 py-1.5 text-left font-extrabold" style={{ color: DOMAINS[from].color }}>
                {DOMAINS[from].label}
              </th>
              {DOMAIN_KEYS.map((to) => {
                if (from === to) return <td key={to} className="border-t border-line px-2 py-1.5 text-faint">itself</td>
                const l = at(from, to)
                const p = l?.peer
                const tone = l?.ready === undefined ? 'var(--color-faint)' : l.ready ? 'var(--color-ok)' : 'var(--color-bad)'
                const text = !l || l.ready === undefined ? 'checking' : !p ? 'not configured' : !p.key_registered ? 'key missing' : !p.reachable ? 'unreachable' : 'trusted'
                return (
                  <td key={to} className="border-t border-line px-2 py-1.5">
                    <span className="inline-flex items-center gap-1.5" style={{ color: tone }}>
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: tone }} />
                      {text}
                    </span>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function FederationView() {
  const [canGl] = useState(webglAvailable)
  const [mode, setMode] = useState<Mode>(() => initialMode(canGl))
  const data = useFederation()

  const choose = (m: Mode) => {
    setMode(m)
    try {
      window.localStorage.setItem(KEY, m)
    } catch {
      // private window: the choice just is not remembered
    }
  }

  return (
    <div className="mx-auto w-full max-w-[1180px]">
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-xs text-dim">
          {mode === '3d' ? 'Drag to orbit, scroll to zoom.' : 'Flat view.'}
          {!canGl && ' 3D needs WebGL, which this browser has turned off.'}
        </p>
        <div role="radiogroup" aria-label="Map view" className="flex rounded-lg border border-line bg-panel p-0.5">
          {(
            [
              ['3d', '3D', Box],
              ['flat', 'Flat', Square],
            ] as const
          ).map(([m, label, Icon]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              disabled={m === '3d' && !canGl}
              onClick={() => choose(m)}
              className={cn(
                'flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40',
                mode === m ? 'bg-raised text-fg' : 'text-dim hover:text-fg',
              )}
            >
              <Icon size={13} /> {label}
            </button>
          ))}
        </div>
      </div>

      <div className="w-full overflow-hidden rounded-2xl border border-line" style={mode === '3d' ? { height: 'clamp(440px, 62vh, 620px)' } : undefined}>
        {mode === '3d' ? (
          <Suspense fallback={<div className="flex h-full items-center justify-center text-xs text-faint">Loading the 3D view</div>}>
            <FederationScene {...data} />
          </Suspense>
        ) : (
          <FederationMap domains={data.domains} links={data.links} cross={data.cross} pulses={data.pulses} />
        )}
      </div>
      <div
        className="mt-4 grid gap-6"
        style={{ gridTemplateColumns: `repeat(auto-fit, minmax(${DOMAIN_KEYS.length > 2 ? 300 : 340}px, 1fr))` }}
      >
        {DOMAIN_KEYS.map((k) => (
          <DomainStats key={k} view={data.domains[k]} />
        ))}
      </div>
      <div className="mt-6 rounded-2xl border border-line bg-panel p-4">
        <TrustMatrix links={data.links} />
      </div>
      <p className="mt-3 text-center text-xs text-dim">
        Each moving dot is a real event: a token checked by another domain, or a revocation notice arriving.
        A ring spreading from a domain is an event inside it.
      </p>
    </div>
  )
}
