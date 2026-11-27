import { readFileSync } from 'node:fs'
import type { Browser, FrameLocator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { loginAsAdmin } from './helpers/login'
import { api, loginAs, monitor, newPage, openInShell, takeUnexpected } from './helpers/page-watch'
import { publishPage } from './dashboards-wp5.support'

/**
 * The app's own sidebar as a live nav (frontend/packages/app-nav, src/app/pages) in the default
 * compat boot: the Host's built-in nav stays hidden, the home page `app.views:main` keeps its
 * sidebar, the registry pages of the Dashboards group join it live, and each opens inside the home
 * page with `<w-artifact nav-owner>`, so the sidebar never goes away.
 *
 * The two demo pages come from `POST /api/v1/demo/build`. The fixture pages that tests publish
 * (FIXTURE_IDS) are removed before the suite and again after it, each time from a fresh browser
 * context, so a failed or timed-out test leaves none behind.
 */

const FIXTURE_IDS = ['nav_live', 'deny_check']

const OWN_ITEMS = ['Overview', 'People']
const DASHBOARD_ITEMS = ['Usage growth in 90 days', 'LLM usage', 'LLM calls', 'App activity']
const PLACEHOLDER = JSON.parse(readFileSync('e2e/fixtures/dashboards/coord_ph_two.json', 'utf8')) as Record<string, unknown>

/** The same two-tile fixture page under another id, route and title. */
function fixturePage(id: string, route: string, title: string) {
  return { ...PLACEHOLDER, id, route, title }
}

function shell(page: Page): FrameLocator {
  return page.frameLocator('iframe[name="wippy:page:app.views:main"]')
}

function sidebar(page: Page) {
  return shell(page).getByRole('navigation', { name: 'Main navigation' })
}

function dashboardsGroup(page: Page) {
  return sidebar(page).getByRole('group', { name: 'Dashboards' })
}

/** A registry page shown inside the home page. */
function hosted(page: Page, id: string): FrameLocator {
  return shell(page).frameLocator(`w-artifact[id="wippy.dashboards.pages:${id}"] iframe`)
}

async function navLabels(page: Page): Promise<string[]> {
  return (await sidebar(page).getByRole('button').allTextContents()).map(text => text.trim())
}

function active(page: Page) {
  return sidebar(page).locator('[aria-current="page"]')
}

/**
 * Waits until the home page runs: its sidebar shows and Overview is active. Only then does its router
 * follow Host navigation, so an in-shell navigation sent earlier would be lost. The Host's first
 * page load after sign-in took up to 8 s in local runs, so this wait gets the same 20 s as the
 * other page loads in this file.
 */
async function shellReady(page: Page) {
  await expect(active(page)).toHaveText('Overview', { timeout: 20_000 })
}

/**
 * Waits until the home page runs and its sidebar has read the list of registry pages (the
 * Dashboards group shows LLM usage). A link that is opened before the list arrived finds no page and
 * goes Home, or waits on "Loading..." for a page the sidebar does not know yet. Call it before
 * `openInShell`.
 */
async function navReady(page: Page) {
  await shellReady(page)
  await expect(dashboardsGroup(page).getByRole('button', { name: 'LLM usage', exact: true })).toBeVisible({ timeout: 20_000 })
}

/** Marks the home page's window, so a later check proves it was not reloaded. */
async function markShell(page: Page) {
  await shell(page).locator('body').evaluate(() => { (window as unknown as { __shellMark?: number }).__shellMark = 1 })
}

async function shellKept(page: Page): Promise<boolean> {
  return shell(page).locator('body').evaluate(() => (window as unknown as { __shellMark?: number }).__shellMark === 1)
}

/**
 * Waits until no new point read has started for 1.5 s, so every tile of a page has finished its
 * first read before a test counts what a signal causes.
 */
async function readsSettled(page: Page, reads: readonly string[]) {
  let seen = -1
  while (seen !== reads.length) {
    seen = reads.length
    await page.waitForTimeout(1500)
  }
}

/**
 * Waits until no tile frame of a hosted board is busy (loading its component or its data). Call it
 * after a tile shows, so the board has rendered its frames.
 */
async function boardSettled(page: Page, id: string) {
  await expect(hosted(page, id).locator('[data-tile-id][aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 })
}

/** Removes the fixture pages from a fresh, signed-in context. A page already gone answers 404. */
async function removeFixtures(browser: Browser) {
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    await loginAsAdmin(page)
    for (const id of FIXTURE_IDS) {
      const removed = await api(page, 'DELETE', `/api/v1/dashboards/pages/${id}`)
      expect([200, 404], removed.body).toContain(removed.status)
    }
  }
  finally {
    await context.close()
  }
}

test.beforeAll(async ({ browser }) => {
  await removeFixtures(browser)
  const context = await browser.newContext()
  const page = await context.newPage()
  try {
    await loginAsAdmin(page)
    const build = await api(page, 'POST', '/api/v1/demo/build', {})
    expect(build.status, build.body).toBe(200)
    const ultraviolet = await api(page, 'POST', '/api/v1/demo/build?page=ultraviolet', {})
    expect(ultraviolet.status, ultraviolet.body).toBe(200)
  }
  finally {
    await context.close()
  }
})

test.afterAll(async ({ browser }) => {
  await removeFixtures(browser)
})

test.beforeEach(async ({ page }) => {
  await monitor(page, 'page')
})

test.afterEach(async () => {
  expect(await takeUnexpected()).toEqual([])
})

test.describe('app nav: the app\'s own sidebar lists registry pages live', () => {
  // The waits of one test add up (sign-in 15 s, the shell 20 s, the list 20 s, the hosted board 20 s),
  // so the default 30 s of a test could end it before a wait reports what it was waiting for.
  test.describe.configure({ timeout: 90_000 })

  test('the sidebar keeps its own items and adds the Dashboards group; the Host nav stays hidden', async ({ page }) => {
    await loginAsAdmin(page)
    await expect(dashboardsGroup(page).getByRole('button', { name: 'LLM usage', exact: true })).toBeVisible()
    await expect.poll(() => navLabels(page)).toEqual([...OWN_ITEMS, ...DASHBOARD_ITEMS])
    const labels = await navLabels(page)
    expect(labels.slice(0, OWN_ITEMS.length)).toEqual(OWN_ITEMS)
    expect(labels).toContain('App activity')
    // Every Dashboards item comes after the app's own items, inside the group.
    const groupLabels = (await dashboardsGroup(page).getByRole('button').allTextContents()).map(t => t.trim())
    expect(groupLabels).toEqual(DASHBOARD_ITEMS)
    expect(labels.slice(OWN_ITEMS.length)).toEqual(groupLabels)
    await expect(active(page)).toHaveText('Overview')
    // The Host marks its layout when hide_nav_bar hides the built-in nav, and that nav, which
    // would list the home page as "Admin Panel", is not drawn.
    await expect(page.locator('.layout--navbar_hidden')).toHaveCount(1)
    await expect(page.getByText('Admin Panel', { exact: true })).toHaveCount(0)
  })

  test('a dashboard opens inside the home page and the sidebar stays', async ({ page }) => {
    await loginAsAdmin(page)
    await shellReady(page)
    await markShell(page)
    await dashboardsGroup(page).getByRole('button', { name: 'LLM usage', exact: true }).click()
    await expect(page).toHaveURL(/\/home\/reports\/llm-usage$/)
    await expect(active(page)).toHaveText('LLM usage')
    await expect(hosted(page, 'llm_usage').locator('[data-tile-id="model_picker"]')).toBeVisible({ timeout: 20_000 })
    await expect(sidebar(page)).toBeVisible()
    expect(await shellKept(page)).toBe(true)
    // Leaving while a tile still reads aborts that read, which the page watch reports.
    await boardSettled(page, 'llm_usage')

    // An own item leaves the hosted page, still in the same home page.
    await sidebar(page).getByRole('button', { name: 'People', exact: true }).click()
    await expect(page).toHaveURL(/\/home\/users$/)
    await expect(active(page)).toHaveText('People')
    expect(await shellKept(page)).toBe(true)
  })

  test('a link with a sub-path sets the filter; back and forward move the active item', async ({ page }) => {
    await loginAsAdmin(page)
    await navReady(page)
    await openInShell(page, '/home/reports/llm-usage/claude-haiku-4-5')
    const board = hosted(page, 'llm_usage')
    await expect(board.locator('[data-tile-id="model_picker"]')).toContainText('claude-haiku-4-5', { timeout: 20_000 })
    await expect(active(page)).toHaveText('LLM usage')
    await boardSettled(page, 'llm_usage')

    await sidebar(page).getByRole('button', { name: 'Overview', exact: true }).click()
    await expect(page).toHaveURL(/\/home\/?$/)
    await expect(active(page)).toHaveText('Overview')

    await page.goBack()
    await expect(page).toHaveURL(/\/home\/reports\/llm-usage\/claude-haiku-4-5$/)
    await expect(active(page)).toHaveText('LLM usage')
    await expect(hosted(page, 'llm_usage').locator('[data-tile-id="model_picker"]')).toContainText('claude-haiku-4-5', { timeout: 20_000 })
    await boardSettled(page, 'llm_usage')

    await page.goForward()
    await expect(page).toHaveURL(/\/home\/?$/)
    await expect(active(page)).toHaveText('Overview')
  })

  test('a live fixture stays hidden, opens by direct route, and becomes unavailable when removed', async ({ page }) => {
    const id = 'nav_live'
    await loginAsAdmin(page)
    await navReady(page)
    await markShell(page)
    const published = await publishPage(page, fixturePage(id, '/coord/nav-live', 'Nav live check'))
    expect(published.status, published.body).toBe(200)
    // The full page list updates live, while sales navigation excludes fixtures.
    const item = dashboardsGroup(page).getByRole('button', { name: 'Nav live check', exact: true })
    await expect(item).toHaveCount(0)
    await openInShell(page, '/home/coord/nav-live')
    await expect(page).toHaveURL(/\/home\/coord\/nav-live$/)
    await expect(active(page)).toHaveCount(0)
    await expect(hosted(page, id).locator('[data-tile-id="x1"]')).toBeVisible()
    await expect.poll(() => navLabels(page)).toEqual([...OWN_ITEMS, ...DASHBOARD_ITEMS])
    await boardSettled(page, id)

    const removed = await api(page, 'DELETE', `/api/v1/dashboards/pages/${id}`)
    expect(removed.status, removed.body).toBe(200)
    await expect(item).toHaveCount(0, { timeout: 5_000 })
    await expect(shell(page).getByText('This page is no longer available')).toBeVisible()
    expect(await shellKept(page)).toBe(true)

    await shell(page).getByRole('button', { name: 'Go to Home', exact: true }).click()
    await expect(page).toHaveURL(/\/home\/?$/)
  })

  test('a path that no page owns goes Home', async ({ page }) => {
    await loginAsAdmin(page)
    await navReady(page)
    await openInShell(page, '/home/no/such/page')
    await expect(page).toHaveURL(/\/home\/?$/)
    await expect(active(page)).toHaveText('Overview')
  })

  test('each viewer sees only the pages they may open', async ({ page, browser }) => {
    // deny_check: a policy in src/dashboards/_index.yaml denies it to app.security:user.
    const id = 'deny_check'
    await loginAsAdmin(page)
    await navReady(page)
    const published = await publishPage(page, fixturePage(id, '/coord/deny-check', 'Denied check'))
    expect(published.status, published.body).toBe(200)
    await expect(dashboardsGroup(page).getByRole('button', { name: 'Denied check', exact: true })).toHaveCount(0)
    await openInShell(page, '/home/coord/deny-check')
    await expect(page).toHaveURL(/\/home\/coord\/deny-check$/)
    await expect(hosted(page, id).locator('[data-tile-id="x1"]')).toBeVisible()
    await expect(dashboardsGroup(page).getByRole('button', { name: 'Denied check', exact: true })).toHaveCount(0)
    await boardSettled(page, id)

    const viewer = await newPage(browser, 'viewer')
    await loginAs(viewer, 'viewer@wippy.local')
    await navReady(viewer)
    await expect(dashboardsGroup(viewer).getByRole('button', { name: 'Denied check', exact: true })).toHaveCount(0)
    // A direct link to the denied page finds no page for this viewer, even after a fresh read,
    // and goes Home.
    await openInShell(viewer, '/home/coord/deny-check')
    await expect(viewer).toHaveURL(/\/home\/?$/)
    await expect(active(viewer)).toHaveText('Overview')
    await expect(shell(viewer).locator(`w-artifact[id="wippy.dashboards.pages:${id}"]`)).toHaveCount(0)
  })

  test('the mobile drawer opens by keyboard, traps focus, and returns focus after Escape', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await loginAsAdmin(page)
    const menu = shell(page).getByRole('button', { name: 'Open navigation', exact: true })
    const drawer = shell(page).getByRole('dialog', { name: 'App sidebar' })
    await expect(menu).toBeVisible({ timeout: 20_000 })
    await expect(menu).toHaveAttribute('aria-expanded', 'false')
    await expect(sidebar(page)).toBeHidden()
    for (const key of ['Enter', 'Space']) {
      await menu.focus()
      await expect(menu).toBeFocused()
      await menu.press(key)
      await expect(drawer).toBeVisible()
      await expect(menu).toHaveAttribute('aria-expanded', 'true')
      const buttons = drawer.getByRole('button')
      await expect(drawer.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible()
      const first = buttons.first()
      const last = buttons.last()
      await first.focus()
      await first.press('Shift+Tab')
      await expect(last).toBeFocused()
      await last.press('Tab')
      await expect(first).toBeFocused()
      await first.press('Escape')
      await expect(drawer).toBeHidden()
      await expect(menu).toHaveAttribute('aria-expanded', 'false')
      await expect(menu).toBeFocused()
    }
  })

  test('a live tile updates inside the hosted page', async ({ page }) => {
    await loginAsAdmin(page)
    const reads: string[] = []
    page.on('request', (r) => {
      const m = new URL(r.url()).pathname.match(/\/dashboards\/pages\/app_activity\/points\/([a-z_]+)/)
      if (m)
        reads.push(m[1])
    })
    await dashboardsGroup(page).getByRole('button', { name: 'App activity', exact: true }).click()
    await expect(hosted(page, 'app_activity').locator('[data-tile-id="users"]')).toBeVisible({ timeout: 20_000 })
    await expect.poll(() => reads.filter(p => p === 'users').length).toBeGreaterThan(0)
    // Every tile has finished its first read: no tile frame is busy, and no new read
    // started for 1.5 s. Only what the signal causes counts from here.
    await boardSettled(page, 'app_activity')
    await readsSettled(page, reads)
    const before = reads.length

    const signal = await api(page, 'POST', '/api/v1/demo/signal/users')
    expect(signal.status, signal.body).toBe(200)
    // The tile that listens to dash.users.changed reads again, and no other tile does.
    await expect.poll(() => reads.slice(before)).toContain('users')
    await readsSettled(page, reads)
    expect(new Set(reads.slice(before))).toEqual(new Set(['users']))
  })
})
