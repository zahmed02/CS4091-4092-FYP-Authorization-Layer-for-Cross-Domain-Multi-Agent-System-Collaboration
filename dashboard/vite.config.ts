import { existsSync, readFileSync } from 'node:fs'
import { defineConfig, loadEnv } from 'vite'
import type { ProxyOptions } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// The trust domains the dashboard shows come from one file: domains.json
// (committed, the two-domain setup) or domains.local.json when present
// (gitignored, for running more domains on your own machine). Each entry is
// { key, id, label, color, port, dbPort?, redisPort? }.
//
// The browser talks to /proxy/<key>. This dev server forwards that to the
// domain's backend and adds its admin key (ADMIN_KEY_<KEY> in .env.local) on
// the way, for plain HTTP and for the live WebSocket alike, so the keys are
// never shipped in the browser bundle.

interface DomainEntry {
  key: string
  id: string
  label: string
  color: string
  port: number
  dbPort?: number
  redisPort?: number
}

function loadDomains(): DomainEntry[] {
  const file = existsSync('domains.local.json') ? 'domains.local.json' : 'domains.json'
  const list = JSON.parse(readFileSync(file, 'utf-8')) as DomainEntry[]
  const keys = new Set<string>()
  for (const d of list) {
    if (!/^[a-z0-9]+$/.test(d.key)) throw new Error(`${file}: key "${d.key}" must be lowercase letters or digits`)
    if (keys.has(d.key)) throw new Error(`${file}: duplicate key "${d.key}"`)
    if (!d.id || !d.port) throw new Error(`${file}: "${d.key}" needs an id and a port`)
    keys.add(d.key)
  }
  if (list.length < 2) throw new Error(`${file}: list at least two trust domains`)
  return list
}

function domainProxy(port: string | number, adminKey: string | undefined): ProxyOptions {
  return {
    target: `http://127.0.0.1:${port}`,
    changeOrigin: true,
    ws: true,
    rewrite: (path) => path.replace(/^\/proxy\/[a-z0-9]+/, ''),
    configure: (proxy) => {
      proxy.on('proxyReq', (proxyReq) => {
        if (adminKey) proxyReq.setHeader('X-Admin-Key', adminKey)
      })
      proxy.on('proxyReqWs', (proxyReq) => {
        if (adminKey) proxyReq.setHeader('X-Admin-Key', adminKey)
      })
      // A backend restarting mid-demo must not take the dev server down.
      proxy.on('error', () => {})
    },
  }
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const domains = loadDomains()
  const missing = domains.filter((d) => !env[`ADMIN_KEY_${d.key.toUpperCase()}`])
  if (missing.length) {
    console.warn(
      `\n[dashboard] ${missing.map((d) => `ADMIN_KEY_${d.key.toUpperCase()}`).join(', ')} missing in ` +
        'dashboard/.env.local. Admin pages for those domains will show 401 errors.\n',
    )
  }
  const proxy = Object.fromEntries(
    domains.map((d) => [
      `/proxy/${d.key}`,
      domainProxy(env[`DOMAIN_${d.key.toUpperCase()}_PORT`] || d.port, env[`ADMIN_KEY_${d.key.toUpperCase()}`]),
    ]),
  )
  return {
    plugins: [react(), tailwindcss()],
    define: { __DOMAINS__: JSON.stringify(domains) },
    server: { port: 5173, proxy },
    preview: { proxy },
  }
})
