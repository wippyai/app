/**
 * FC-1: a facade configuration change takes effect after a page reload.
 *
 * The facade reads `/api/public/facade/config` once per page load and starts
 * the Host with it. It has no path to push a new configuration into a page
 * that is already open, so operators see a change only after a reload.
 *
 * This test simulates a server-side change on the normal facade endpoint: a
 * route edits the real response. It is not the parent-embed `SetConfig`
 * harness (`helpers/attention-parent.ts`), which tests live updates for apps
 * that embed the Host in their own parent page.
 */
import type { Page, Route } from '@playwright/test'
import { expect, test } from './helpers/capture'
import { getHostRealm, loginAsAdmin } from './helpers/login'

const CONFIG_URL = /\/api\/public\/facade\/config(?:\?|$)/

interface AttentionReading {
  requireConfirmation: unknown
  defaultInclude: unknown
}

async function readHostAttention(page: Page): Promise<AttentionReading | null> {
  const realm = await getHostRealm(page)
  return realm.evaluate(() => {
    const attention = (window as any).__WIPPY_APP_CONFIG__?.attention
    if (!attention)
      return null
    return {
      requireConfirmation: attention.agentActions?.requireConfirmation,
      defaultInclude: attention.messageContext?.defaultInclude,
    }
  })
}

test('FC-1 a facade configuration change reaches the Host after a reload, not in the open page', async ({ page, request, capture }) => {
  test.setTimeout(90_000)
  const served = await request.get('/api/public/facade/config')
  expect(served.ok()).toBe(true)
  const original = (await served.json()).attention
  expect(original?.agentActions?.requireConfirmation, 'Demo facade asks for confirmation').toBe(true)
  expect(original?.messageContext?.defaultInclude, 'Demo facade leaves context off by default').toBe(false)
  const before: AttentionReading = { requireConfirmation: true, defaultInclude: false }
  const changed: AttentionReading = { requireConfirmation: false, defaultInclude: true }

  // A controlled clock lets the open page run its timers for minutes in the
  // observation window below, so a timed configuration poll cannot pass.
  await page.clock.install()
  await loginAsAdmin(page)
  await expect.poll(() => readHostAttention(page), { message: 'Host started with the served configuration' }).toEqual(before)

  let changedResponses = 0
  const serveChanged = async (route: Route) => {
    // Firefox asks for zstd, and the Playwright request client does not decode it.
    // Ask the real endpoint for an encoding that the client can read.
    const response = await route.fetch({ headers: { ...route.request().headers(), 'accept-encoding': 'gzip, deflate, br' } })
    const config = await response.json()
    changedResponses++
    await route.fulfill({
      response,
      json: {
        ...config,
        attention: {
          ...config.attention,
          agentActions: { ...config.attention.agentActions, requireConfirmation: false },
          messageContext: { ...config.attention.messageContext, defaultInclude: true },
        },
      },
    })
  }
  await page.route(CONFIG_URL, serveChanged)

  // The open page does not read the configuration again: not when the page gets
  // focus or becomes visible again, and not from a timer. A negative check needs
  // an observation window: the page clock moves 10 minutes ahead, then 2 s pass.
  // Let the home page finish loading its web components first. Each one has a 30 s
  // registration timer, and the fast-forward would fire the timers of components
  // that are still loading. A quiet network does not prove that a downloaded
  // component has defined its element, so wait until no element in any frame or
  // open shadow root is still undefined.
  await capture.settled(300, 15_000, true)
  await expect.poll(async () => {
    let undefinedElements = 0
    for (const frame of page.frames()) {
      undefinedElements += await frame.evaluate(() => {
        const count = (root: Document | ShadowRoot): number => Array.from(root.querySelectorAll('*'))
          .reduce((sum, element) => sum + (element.shadowRoot ? count(element.shadowRoot) : 0), root.querySelectorAll(':not(:defined)').length)
        return count(document)
      }).catch((error) => {
        // A frame that detaches while it is read has no pending element. Other errors fail the test.
        if (frame.isDetached())
          return 0
        throw error
      })
    }
    return undefinedElements
  }, { message: 'every custom element of the home page is defined', timeout: 30_000 }).toBe(0)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.clock.fastForward('10:00')
  await page.waitForTimeout(2_000)
  expect(await readHostAttention(page), 'open page keeps the configuration of its load').toEqual(before)
  expect(changedResponses, 'open page made no configuration request').toBe(0)

  // A reload cancels any fetch still in flight, also the Host's public Iconify icon request,
  // and WebKit reports a cancelled cross-origin fetch as an access control error. Wait first.
  await capture.settled(300, 15_000, true)
  await page.reload()
  await expect.poll(() => changedResponses, { message: 'reload read the configuration again' }).toBeGreaterThan(0)
  await expect.poll(() => readHostAttention(page), { message: 'Host uses the changed configuration after the reload' }).toEqual(changed)

  await page.unroute(CONFIG_URL, serveChanged)
  await capture.settled(300, 15_000, true)
  await page.reload()
  await expect.poll(() => readHostAttention(page), { message: 'Host uses the served configuration again' }).toEqual(before)
})
