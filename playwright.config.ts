import { defineConfig } from '@playwright/test'
import { readFileSync } from 'node:fs'
const base = JSON.parse(readFileSync('dist/manifest.webmanifest', 'utf8')).start_url
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/server.ts',
  timeout: 45000,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    actionTimeout: 8000,
    baseURL: 'http://127.0.0.1:4247' + base,
    channel: process.env.CI ? undefined : 'chrome',
    trace: 'retain-on-failure',
  },
})
