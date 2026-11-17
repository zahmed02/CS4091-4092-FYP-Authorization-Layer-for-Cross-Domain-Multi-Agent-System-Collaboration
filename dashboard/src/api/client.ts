import axios from 'axios'

/** A trust domain's short key, e.g. "a". The list comes from domains.json. */
export type DomainKey = string

export interface DomainMeta {
  key: DomainKey
  id: string
  label: string
  /** CSS colour; a var(--color-domain-<key>) set from the config below. */
  color: string
  port: number
  dbPort?: number
  redisPort?: number
}

const CONFIG = __DOMAINS__

// Expose each domain's colour as a CSS variable, so styles and the 3D scene
// (which reads computed colours) can use any number of domains.
if (typeof document !== 'undefined') {
  for (const d of CONFIG) document.documentElement.style.setProperty(`--color-domain-${d.key}`, d.color)
}

export const DOMAIN_KEYS: DomainKey[] = CONFIG.map((d) => d.key)

export const DOMAINS: Record<DomainKey, DomainMeta> = Object.fromEntries(
  CONFIG.map((d) => [d.key, { ...d, color: `var(--color-domain-${d.key})` }]),
)

/** The domain whose backend runs the demo scenarios: the first one listed. */
export const RUNNER: DomainKey = DOMAIN_KEYS[0]

export function domainById(id: string | null | undefined): DomainMeta | undefined {
  return DOMAIN_KEYS.map((k) => DOMAINS[k]).find((d) => d.id === id)
}

/** Every domain except `d`, in config order. */
export function othersOf(d: DomainKey): DomainKey[] {
  return DOMAIN_KEYS.filter((k) => k !== d)
}

// Requests go through the Vite dev proxy (see vite.config.ts), which adds the admin key.
export const api: Record<DomainKey, ReturnType<typeof axios.create>> = Object.fromEntries(
  DOMAIN_KEYS.map((k) => [k, axios.create({ baseURL: `/proxy/${k}/api/v1`, timeout: 20000 })]),
)

export const root: Record<DomainKey, ReturnType<typeof axios.create>> = Object.fromEntries(
  DOMAIN_KEYS.map((k) => [k, axios.create({ baseURL: `/proxy/${k}`, timeout: 5000 })]),
)

export function describeError(err: unknown): string {
  if (axios.isAxiosError(err)) {
    const body = err.response?.data as { detail?: unknown; error?: { message?: string } } | undefined
    if (typeof body?.detail === 'string') return body.detail
    if (body?.error?.message) return body.error.message
    if (err.response) return `Request failed with HTTP ${err.response.status}.`
    return 'The backend did not answer. Check that it is running.'
  }
  return err instanceof Error ? err.message : 'Unknown error.'
}
