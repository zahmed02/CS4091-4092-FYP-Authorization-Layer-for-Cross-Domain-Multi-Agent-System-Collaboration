/** The trust domains from domains.json / domains.local.json, injected by vite.config.ts. */
declare const __DOMAINS__: {
  key: string
  id: string
  label: string
  color: string
  port: number
  dbPort?: number
  redisPort?: number
}[]
