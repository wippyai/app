import type { Page, Request } from '@playwright/test'
import { expect } from '@playwright/test'
import { getHostRealm } from './login'

const PARENT_PATH = '/__e2e/attention-parent'
const HOST_PATH = '/__e2e/host/iframe.html'
const bootErrors = new WeakMap<Page, string[]>()

export async function assertAttentionParentSmoke(page: Page) {
  if (!bootErrors.has(page))
    return
  await page.waitForLoadState('networkidle')
  for (const frame of page.frames()) {
    const pending = await frame.evaluate(() => {
      const failures: string[] = []
      const visit = (root: Document | ShadowRoot) => {
        for (const element of root.querySelectorAll('*')) {
          if (element.localName.includes('-') && (!element.matches(':defined') || (!element.childNodes.length && !element.shadowRoot?.childNodes.length)))
            failures.push(element.localName)
          if (element.shadowRoot)
            visit(element.shadowRoot)
        }
      }
      visit(document)
      return failures
    })
    expect(pending, 'every embedded Host web component is defined and rendered').toEqual([])
  }
  expect(bootErrors.get(page), 'embedded Host smoke has no console errors or failed requests').toEqual([])
}

/** Real parent/embed protocol; facade login keeps the token on the gateway origin. */
export async function openAttentionParent(page: Page, mountedChat = false) {
  // Finish facade login resources before replacing that document with the parent.
  await page.waitForLoadState('networkidle')
  if (page.context().browser()?.browserType().name() === 'chromium')
    await page.context().grantPermissions(['local-network-access'])
  const errors: string[] = []
  bootErrors.set(page, errors)
  let parentStarted = false
  const requests = new WeakSet<Request>()
  page.on('request', (request) => {
    if (parentStarted)
      requests.add(request)
  })
  const recordError = (text: string) => {
    const safe = text.replace(/(?:https?|wss?):\/\/[^\s'"]+/g, (value) => {
      const url = new URL(value)
      return `${url.origin}${url.pathname}`
    })
    if (!errors.includes(safe) && errors.length < 24)
      errors.push(safe)
  }
  page.on('pageerror', error => recordError(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error')
      recordError(message.text())
  })
  page.on('websocket', socket => socket.on('socketerror', error => recordError(`socket ${new URL(socket.url()).origin}${new URL(socket.url()).pathname}: ${error}`)))
  page.on('response', (response) => {
    if (requests.has(response.request()) && response.status() >= 400)
      recordError(`${response.status()} ${new URL(response.url()).origin}${new URL(response.url()).pathname}`)
  })
  page.on('requestfailed', (request) => {
    if (requests.has(request))
      recordError(`${request.failure()?.errorText} ${new URL(request.url()).origin}${new URL(request.url()).pathname}`)
  })
  await page.route('**/__e2e/host/iframe-app.js', async (route) => {
    const configResponse = await page.request.get('/api/public/facade/config')
    expect(configResponse.ok(), 'facade config for the Host entry module').toBe(true)
    const config = await configResponse.json()
    if (mountedChat) {
      await route.fulfill({
        contentType: 'text/javascript',
        body: `await import(${JSON.stringify(`${config.facade_url}/managed-layout.js`)}); window.initWippyApp(window.WippyImportMapBootstrap.getCapturedConfig().initial, '#app');`,
      })
      return
    }
    // The built bootstrap resolves this entry from location.href. Importing the
    // built entry from the facade server keeps its relative imports there.
    // Firefox and WebKit cannot fulfill a routed request with a redirect.
    await route.fulfill({
      contentType: 'text/javascript',
      body: `import ${JSON.stringify(`${config.facade_url}/iframe-app.js`)}`,
    })
  })
  await page.route(`**${HOST_PATH}?waitForCustomConfig`, async (route) => {
    const configResponse = await page.request.get('/api/public/facade/config')
    expect(configResponse.ok(), 'facade config for the embedded Host').toBe(true)
    const config = await configResponse.json()
    const builtPage = await page.request.get(`${config.facade_url}/iframe.html`)
    expect(builtPage.ok(), 'built Host iframe page').toBe(true)
    await route.fulfill({ contentType: 'text/html', body: await builtPage.body() })
  })
  await page.route('**/vite.svg', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg"/>',
  }))
  await page.route(`**${PARENT_PATH}`, (route) => {
    parentStarted = true
    return route.fulfill({
      contentType: 'text/html; charset=utf-8',
      body: '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Attention test parent</title></head><body style="margin:0"><iframe title="Wippy Host" allow="local-network-access" style="border:0;width:100%;height:100vh"></iframe></body></html>',
    })
  })
  await page.addInitScript(({ path, hostPath, mountedChat }) => {
    const original = WebSocket.prototype.send
    WebSocket.prototype.send = function (data) {
      if (typeof data === 'string') {
        const packet = JSON.parse(data)
        if (packet.type === 'session_command' && packet.data?.command === 'attention_availability')
          (window as any).__availabilityLatest = packet.data.availability
      }
      return original.call(this, data)
    }
    if (location.pathname !== path)
      return
    document.addEventListener('DOMContentLoaded', async () => {
      const response = await fetch('/api/public/facade/config')
      if (!response.ok)
        throw new Error(`Facade config returned ${response.status}`)
      const cfg = await response.json()
      const token = JSON.parse(localStorage.getItem('@wippy_token_info') ?? 'null')?.token
      if (!token)
        throw new Error('Parent harness requires facade login')
      const frame = document.querySelector('iframe')!
      const origin = location.origin
      const schema = cfg.schema_url || `${cfg.facade_url}/schemas/wippy-context-2.0.xsd`
      const push = (config: Record<string, unknown>) => frame.contentWindow!.postMessage(JSON.stringify({ type: '@gen2-chat', action: 'set-config', $schema: schema, ...config }), origin)
      ;(window as any).__pushAttentionConfig = push
      window.addEventListener('message', (event) => {
        if (event.source !== frame.contentWindow || event.origin !== origin)
          return
        let message
        try {
          message = typeof event.data === 'string' ? JSON.parse(event.data) : event.data
        }
        catch {
          return
        }
        if (message?.type !== '@gen2-chat')
          return
        if (message.action === 'get-config') {
          push({
            $schema: cfg.schema_url || `${cfg.facade_url}/schemas/wippy-context-2.0.xsd`,
            auth: { token, expiresAt: new Date(Date.now() + 86400000).toISOString() },
            env: cfg.env,
            routePrefix: cfg.routePrefix,
            themeMode: cfg.themeMode,
            apiRoutes: cfg.apiRoutes,
            attention: cfg.attention,
            allowSelectModel: cfg.allowSelectModel,
            hideSessionSelector: cfg.hideSessionSelector,
            allowAdditionalTags: cfg.allowAdditionalTags,
            axiosDefaults: cfg.axiosDefaults,
            iconify: cfg.iconify,
            importMap: cfg.importMap,
            theming: cfg.theming,
            hostConfig: mountedChat
              ? {
                  ...cfg.hostConfig,
                  layout: {
                    layouts: { default: { direction: innerWidth < 640 ? 'vertical' : 'horizontal', children: [
                      { panel: 'attention-page', size: '1fr', main: true },
                      { panel: 'attention-chat', size: '420px', collapsible: true },
                    ] } },
                    panels: {
                      'attention-page': { kind: 'page', id: 'app.views:attention-tracer' },
                      'attention-chat': { kind: 'builtin', id: '@HOST/chat-wrapper', props: { closable: true } },
                    },
                    coordinators: {
                      compat: { kind: 'builtin', id: '@HOST/compat-coordinator', props: { chatPanel: 'attention-chat', mainPanel: 'attention-page', routeSync: true } },
                    },
                  },
                }
              : cfg.hostConfig,
            context: { resourceId: '', resourceType: 'page', route: '/home/attention-tracer' },
          })
        }
      })
      frame.src = `${origin}${hostPath}?waitForCustomConfig`
    })
  }, { path: PARENT_PATH, hostPath: HOST_PATH, mountedChat })
  await page.goto(PARENT_PATH)
  await expect(page.locator('iframe[src*="iframe.html"]')).toHaveCount(1)
  await expect(page.frameLocator('iframe[src*="iframe.html"]').locator(mountedChat ? '.managed-layout-shell' : '.wippy-host-app'), `parent Host boot; errors: ${JSON.stringify(errors)}`).toBeVisible({ timeout: 15_000 }).catch((error) => {
    throw new Error(`Parent Host did not boot: ${JSON.stringify(errors)}`, { cause: error })
  })
  const host = await getHostRealm(page)
  expect(new URL(host.url()).origin, 'embedded Host uses the gateway origin').toBe(new URL(page.url()).origin)
  await expect.poll(() => host.evaluate(() => ((window as any).__wippyAttentionE2ESockets ?? []).some((socket: WebSocket) => socket.readyState === WebSocket.OPEN)), { timeout: 5_000, message: 'embedded Host socket connected' }).toBe(true).catch((error) => {
    throw new Error(`Embedded Host socket unavailable: ${JSON.stringify(errors)}`, { cause: error })
  })
  expect(errors, 'embedded Host boot has no console errors or failed requests').toEqual([])
}
