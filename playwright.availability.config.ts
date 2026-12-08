import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'
import 'dotenv/config'

const phase = process.env.ATTENTION_AVAILABILITY_PHASE ?? 'main'
const matches: Record<string, string[]> = {
  'main': ['**/attention-availability.spec.ts'],
  'visual': ['**/attention-availability-visual.spec.ts'],
  'restart-seed': ['**/attention-availability-restart-seed.spec.ts'],
  'restart-verify': ['**/attention-availability-restart-verify.spec.ts'],
  'upgrade-seed': ['**/tool-approval-upgrade-seed.spec.ts'],
  'upgrade-verify': ['**/tool-approval-upgrade-verify.spec.ts'],
  'rollback-seed': ['**/attention-availability-rollback-seed.spec.ts'],
  'rollback-verify': ['**/attention-availability-rollback-verify.spec.ts'],
}
if (!matches[phase])
  throw new Error(`Unknown ATTENTION_AVAILABILITY_PHASE: ${phase}`)

const browser = process.env.ATTENTION_AVAILABILITY_BROWSER
if (phase !== 'main' && phase !== 'visual' && !['chromium', 'firefox', 'webkit'].includes(browser ?? ''))
  throw new Error('Restart, upgrade and rollback phases require ATTENTION_AVAILABILITY_BROWSER=chromium|firefox|webkit; seed one browser before switching cells')

export default defineConfig({
  testDir: './e2e',
  testMatch: matches[phase],
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  timeout: 180_000,
  expect: { timeout: 20_000 },
  outputDir: `test-results/attention-availability-${phase}`,
  use: {
    baseURL: process.env.WIPPY_URL ?? 'http://127.0.0.1:8086',
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ].filter(project => phase === 'main' || phase === 'visual' || project.name === browser),
})
