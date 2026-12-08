import type { ConsoleMessage, Frame, FrameLocator, Page, Response } from '@playwright/test'
import process from 'node:process'

/**
 * CSS selector for an outer wippy host iframe, for a build that wraps the
 * whole Web Host in `<iframe src="...iframe.html">`. The current facade
 * mounts the Host as a top-level ESM module in the page's own `#app`, so only
 * child `view.page` content gets its own (srcdoc) iframe. `getHostFrame`
 * detects which shape is live (see also the Topology note in
 * managed-layout.spec.ts).
 */
export const HOST_IFRAME_SELECTOR = 'iframe[src*="iframe.html"]'

/**
 * CSS selector for the srcdoc iframe a routed view.page renders into
 * (w-page-iframe.vue names it `wippy:page:<registry id>`). Only matches a
 * page reached directly by its own route; the same page can also be
 * embedded as a nested `<w-artifact>` inside another app (e.g. the "main"
 * app's Iframe Theming tab embeds `app.views:iframe-demo`), which is a
 * different DOM shape this selector does not match.
 */
export function pageIframeSelector(registryId: string): string {
  return `iframe[name="wippy:page:${registryId}"]`
}

/** The srcdoc iframe `app.views:iframe-demo` renders into at its own route (`/demo`). */
export const DEMO_IFRAME_SELECTOR = pageIframeSelector('app.views:iframe-demo')

/** Same as `DEMO_IFRAME_SELECTOR`, for the themed variant (`/demo-themed`). */
export const THEMED_DEMO_IFRAME_SELECTOR = pageIframeSelector('app.views:iframe-demo-themed')

/**
 * Scope the Host chrome renders into: the outer iframe, for a build that
 * still wraps the Host (`HOST_IFRAME_SELECTOR`), or the top-level page
 * itself, for the current facade, which mounts the Host with no wrapper.
 * Checked at call time rather than hardcoded, so this keeps working if the
 * embedding changes again.
 */
export async function getHostFrame(page: Page): Promise<Page | FrameLocator> {
  const outer = page.locator(HOST_IFRAME_SELECTOR)
  return (await outer.count()) > 0 ? page.frameLocator(HOST_IFRAME_SELECTOR) : page
}

/** Host realm by embed element, even after browser history changes its URL. */
export async function getHostRealm(page: Page): Promise<Frame> {
  const outer = page.locator(HOST_IFRAME_SELECTOR)
  if (await outer.count())
    return (await (await outer.elementHandle())!.contentFrame())!
  return page.mainFrame()
}

/**
 * Chain into the iframe-demo page's own srcdoc frame. Callers must navigate
 * to its route first (`page.goto('/demo')`), because it has no sidebar entry
 * point to click in the current build (see `navigateHostTo`).
 */
export async function getDemoFrame(page: Page): Promise<FrameLocator> {
  const host = await getHostFrame(page)
  return host.frameLocator(DEMO_IFRAME_SELECTOR).first()
}

/**
 * Pages that a chat helper (`openDetailsChat`, `openThinkingChat`) has signed in.
 * One shared set lets a test use both helpers on one page without a second sign-in.
 */
export const signedInPages = new WeakSet<Page>()

/**
 * Sign in to the wippy host with the seeded admin credentials from `.env`.
 * Returns once the authenticated application shell is visible. Managed Web
 * Fragment layout may keep the outer URL at `/`, while other layouts redirect
 * to `/home`, so URL shape is not a portable authentication signal.
 *
 * `.env` is loaded by `playwright.config.ts` via `import 'dotenv/config'`. If
 * the env vars are missing this throws instead of using a default, so a broken
 * auth setup fails at once.
 */
export async function loginAsAdmin(page: Page, credentials?: { email: string, password: string }) {
  const email = credentials?.email ?? process.env.USERSPACE_USER_DEFAULT_ADMIN_EMAIL
  const password = credentials?.password ?? process.env.USERSPACE_USER_DEFAULT_ADMIN_PASSWORD
  if (!email || !password) {
    throw new Error(
      'Missing USERSPACE_USER_DEFAULT_ADMIN_EMAIL / _PASSWORD env vars. '
      + 'Copy app-template-raw/.env.example to .env and run the suite from '
      + 'the project root so playwright.config.ts (which imports '
      + '"dotenv/config") can load them.',
    )
  }

  const consoleSignals: string[] = []
  const failedResponses: string[] = []
  const onConsole = (message: ConsoleMessage) => {
    const text = message.text()
    if (text.startsWith('Facade initialization failed:')) {
      consoleSignals.push('facade_initialization_failed')
    }
    else if (text.startsWith('Wippy critical error:')) {
      consoleSignals.push('wippy_critical_error')
    }
    else if (text.startsWith('Failed to load extra script:')) {
      consoleSignals.push('extra_script_failed')
    }
    else if (message.type() === 'error') {
      consoleSignals.push('unclassified_console_error')
    }
  }
  const onResponse = (response: Response) => {
    if (response.status() < 400)
      return
    try {
      failedResponses.push(`${response.status()}:${new URL(response.url()).pathname}`)
    }
    catch {
      failedResponses.push(`${response.status()}:invalid-url`)
    }
  }
  page.on('console', onConsole)
  page.on('response', onResponse)

  await page.addInitScript(() => {
    const storageKey = '__wippy_e2e_bootstrap_classifications'
    const originalConsoleError = console.error.bind(console)
    console.error = (...args: unknown[]) => {
      if (args[0] === 'Wippy critical error:') {
        const candidate = args[1] as { name?: unknown, code?: unknown, issue?: { kind?: unknown } } | undefined
        const allowedNames = new Set([
          'AxiosError',
          'DOMException',
          'MountRouteConflictError',
          'ReferenceError',
          'SyntaxError',
          'TypeError',
        ])
        const allowedCodes = new Set([
          'ECONNABORTED',
          'ERR_BAD_REQUEST',
          'ERR_BAD_RESPONSE',
          'ERR_CANCELED',
          'ERR_NETWORK',
          'ETIMEDOUT',
        ])
        const allowedIssueKinds = new Set(['duplicate', 'syntax', 'system-conflict'])
        const name = typeof candidate?.name === 'string' && allowedNames.has(candidate.name)
          ? candidate.name
          : 'Other'
        const code = typeof candidate?.code === 'string' && allowedCodes.has(candidate.code)
          ? candidate.code
          : 'UNCLASSIFIED'
        const issueKind = typeof candidate?.issue?.kind === 'string'
          && allowedIssueKinds.has(candidate.issue.kind)
          ? candidate.issue.kind
          : undefined
        const classification = [name, code, issueKind].filter(Boolean).join(':')
        let existing: string[] = []
        try {
          const parsed = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]')
          if (Array.isArray(parsed))
            existing = parsed.filter(value => typeof value === 'string')
        }
        catch {
          existing = []
        }
        sessionStorage.setItem(storageKey, JSON.stringify([...existing, classification].slice(-4)))
      }
      originalConsoleError(...args)
    }
  })

  await page.goto('/')
  // The sign-in page attaches its submit handler in an inline script at the end
  // of the page. Firefox can show the form before that script runs, and a click
  // then submits the form natively. Wait for the sign-in page to finish loading.
  await page.getByLabel('Email').waitFor()
  await page.waitForLoadState('load')
  const emailField = page.getByLabel('Email')
  const passwordField = page.getByLabel('Password')
  await emailField.fill(email)
  await passwordField.fill(password)
  // WebKit can apply the email field's `autofocus` late, after the password field got focus.
  // The password text then lands in front of the email. Autofocus applies once, so a second
  // fill is safe. The check runs in the page and prints no value.
  const filled = () => page.evaluate(([expectedEmail, expectedPassword]) =>
    (document.getElementById('email') as HTMLInputElement | null)?.value === expectedEmail
    && (document.getElementById('password') as HTMLInputElement | null)?.value === expectedPassword, [email, password])
  if (!await filled()) {
    await emailField.fill(email)
    await passwordField.fill(password)
    if (!await filled())
      throw new Error('The sign-in fields did not keep their values after a second fill')
  }
  await page.getByRole('button', { name: /sign in/i }).click()
  try {
    await page.locator('.managed-layout-shell, .wippy-host-app').first().waitFor({
      state: 'visible',
      timeout: 15_000,
    })
  }
  catch (cause) {
    const browserState = await page.evaluate(() => {
      let tokenPresent = false
      const stored = localStorage.getItem('@wippy_token_info')
      if (stored) {
        try {
          const parsed = JSON.parse(stored)
          tokenPresent = typeof parsed?.token === 'string' && parsed.token.length > 0
        }
        catch {
          tokenPresent = false
        }
      }
      return {
        bootstrapClassifications: (() => {
          try {
            const parsed = JSON.parse(sessionStorage.getItem('__wippy_e2e_bootstrap_classifications') ?? '[]')
            return Array.isArray(parsed) ? parsed.filter(value => typeof value === 'string').slice(-4) : []
          }
          catch {
            return []
          }
        })(),
        pathname: window.location.pathname,
        tokenPresent,
      }
    })
    const pageState = {
      ...browserState,
      consoleSignals: consoleSignals.slice(-8),
      failedResponses: failedResponses.slice(-8),
      hostIframeCount: await page.locator(HOST_IFRAME_SELECTOR).count(),
      loginFormVisible: await page.getByRole('form', { name: 'Sign in' }).isVisible().catch(() => false),
      loginErrorVisible: await page.locator('#error').isVisible().catch(() => false),
    }
    page.off('console', onConsole)
    page.off('response', onResponse)
    throw new Error(`Post-login application shell was not visible: ${JSON.stringify(pageState)}`, { cause })
  }
  page.off('console', onConsole)
  page.off('response', onResponse)
}

/**
 * Click a Host chrome nav item by its accessible name, in whichever scope
 * the Host actually renders into (see `getHostFrame`). Sidebar entries may
 * render as links or buttons depending on the host build, and `Locator.or()`
 * handles either without a count-then-branch race.
 *
 * Only useful for pages the Host's own sidebar links to. The current build
 * boots with the sidebar closed and the navbar hidden
 * (`layout--sidebar_closed layout--navbar_hidden`), so it renders no nav
 * items at all; a page without another way in (`app.views:iframe-demo`,
 * `app.views:session-forms-demo`) must be reached with `page.goto()` on its
 * registered mountRoute instead.
 */
export async function navigateHostTo(page: Page, label: string) {
  const host = await getHostFrame(page)
  await host
    .getByRole('button', { name: label, exact: true })
    .or(host.getByRole('link', { name: label, exact: true }))
    .first()
    .click()
}
