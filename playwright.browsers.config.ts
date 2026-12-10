import { defineConfig, devices } from '@playwright/test'
import base from './playwright.config'

/**
 * The default config runs Chromium only. This config runs the same specs in
 * Chromium, Firefox and WebKit, for the files whose README section asks for all
 * three browsers, for example `e2e/details-measure.spec.ts`. Pass the spec file:
 * without one it runs the whole default suite in three browsers. Install the
 * browsers once with `pnpm exec playwright install firefox webkit`.
 */
export default defineConfig({
  ...base,
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
})
