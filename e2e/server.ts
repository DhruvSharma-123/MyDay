import { preview } from 'vite'
import type { FullConfig } from '@playwright/test'
export default async function start(config: FullConfig) {
  const base = new URL(config.projects[0].use.baseURL!)
  const server = await preview({
    configFile: false,
    base: base.pathname,
    preview: { host: base.hostname, port: Number(base.port), strictPort: true },
  })
  return async () => {
    await server.close()
  }
}
