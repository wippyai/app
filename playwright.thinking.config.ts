import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'
import 'dotenv/config'

const peer = process.env.E2E_THINKING_PEER ?? 'current'
const phase = process.env.E2E_THINKING_PHASE ?? 'main'
if (!['current', 'old-session', 'old-host'].includes(peer))
  throw new Error(`Unknown E2E_THINKING_PEER=${peer}`)
if (!['main', 'visual'].includes(phase))
  throw new Error(`Unknown E2E_THINKING_PHASE=${phase}`)

export default defineConfig({
  testDir: './e2e',
  testMatch: peer !== 'current' ? `**/thinking-${peer}.spec.ts` : phase === 'visual' ? '**/thinking-visual.spec.ts' : ['**/thinking.spec.ts', '**/thinking-approval-reload.spec.ts'],
  outputDir: './test-results/thinking',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: 'list',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  use: {
    baseURL: process.env.WIPPY_URL ?? 'http://127.0.0.1:8086',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    contextOptions: { reducedMotion: 'reduce' },
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
})
