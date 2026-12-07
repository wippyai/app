import type { ConsoleMessage, Page, Request, Response, TestInfo, WebSocket } from '@playwright/test'
import { test as base, expect } from '@playwright/test'

/**
 * Console and network capture for the tool approval specs. It keeps two things
 * for every page it watches:
 *
 *  - a full log (every console message, every HTTP response, every request
 *    that failed), which a test attaches as `console.log` and `network.log`;
 *  - a list of problems: a console error, an uncaught page error, a request
 *    that failed, or an HTTP response with status 400 or higher.
 *
 * The `capture` fixture below watches the test's own `page` from the start and
 * fails the test at its end when the list of problems is not empty. That is
 * scenario 19 of EE2-2713: no console errors and no network errors in any run.
 *
 * One kind of failed request is not a problem: a request that the browser's own
 * navigation cancelled (a reload in the middle of a fetch). Each engine names it
 * differently (`CANCELLED_REQUEST` below). Everything else is, including a 404.
 * WebKit also reports a cancelled cross-origin fetch as a page error "<url> due to
 * access control checks"; each cancelled request of the same URL covers one such error.
 *
 * The sign-in helper wraps `console.error` in an init script, so a browser can name
 * that script as the source of every `console.error` call. The capture then asks the
 * frame that logged the message for its address instead (`INIT_SCRIPT_SOURCE`).
 *
 * A test can keep a narrow allowance for a known failure with `allow()` (in force
 * until the teardown check, whenever the line arrives) or remove an already
 * captured failure with `takeExpected()`.
 *
 * `reset()` drops what the capture holds so far. A test calls it once after
 * `loginAsAdmin`, because the facade's own requests before sign-in (and the
 * errors the login helper classifies) are not part of the scenario.
 */
const ICONIFY_API = /^https:\/\/api\.(?:iconify\.design|simplesvg\.com|unisvg\.com)\//
/** A request that the browser cancelled: Chromium, Firefox and WebKit wording. */
export const CANCELLED_REQUEST = /^(?:net::ERR_ABORTED|NS_BINDING_ABORTED|Load request cancelled)$/
/** The source a browser gives to code of an init script: Firefox, then WebKit. Chromium gives none. */
const INIT_SCRIPT_SOURCE = /^(?:debugger eval code|web-inspector:\/\/bootstrap\.js)$/
/** WebKit's page error for a cross-origin fetch that did not complete. */
const ACCESS_CONTROL_ERROR = /(https?:\/\/\S+) due to access control checks\.$/m
const pageCaptures = new WeakMap<Page, Capture>()
export const captureFor = (page: Page) => pageCaptures.get(page)

export class Capture {
  private readonly problemList: string[] = []
  private readonly allowances: RegExp[] = []
  private readonly lookups: Promise<void>[] = []
  private readonly consoleLines: string[] = []
  private readonly networkLines: string[] = []
  private readonly inFlight = new Set<Request>()
  private readonly external = new Set<Request>()
  /** Cancelled requests per URL. Each covers at most one WebKit access-control error. */
  private readonly cancelledUrls = new Map<string, number>()
  /** WebKit access-control page errors, kept until the end, with the URL each one names. */
  private readonly accessControlErrors: Array<{ problem: string, url: string }> = []
  private readonly watched = new WeakSet<Page>()
  private readonly watchedSockets = new WeakSet<Page>()
  private readonly labels = new WeakMap<Page, string>()

  labelFor(page: Page) { return this.labels.get(page) }

  /** Starts watching one page. Call it for every extra tab or context page. */
  watch(page: Page, label = 'page') {
    if (this.watched.has(page)) return
    this.watched.add(page)
    this.labels.set(page, label)
    pageCaptures.set(page, this)
    page.on('request', (request: Request) => {
      // The Host loads some icons from the public Iconify API (since before 1.0.74).
      // Those requests are outside the app and can stay open in the browser for
      // seconds, so settling waits for them only when asked. Their failures are still captured.
      if (ICONIFY_API.test(request.url()))
        this.external.add(request)
      else
        this.inFlight.add(request)
    })
    page.on('requestfinished', (request: Request) => {
      this.inFlight.delete(request)
      this.external.delete(request)
    })
    page.on('console', (message: ConsoleMessage) => {
      // The browser names the script or the resource a message belongs to. It is part of the
      // line, so an allowance can name the URL and not only the text.
      const where = message.location().url
      const source = INIT_SCRIPT_SOURCE.test(where) ? '' : where
      const args = message.args()
      const expand = message.type() === 'error' && message.text().includes('JSHandle@') && args.length > 0
      if ((source || message.type() !== 'error') && !expand) {
        this.recordConsole(label, message, message.text(), source)
        return
      }
      // Firefox and WebKit print an object argument as `JSHandle@object`. Ask for its text.
      const text = expand
        ? Promise.all(args.map(arg => arg.evaluate(value => value instanceof Error
          ? `${value.name}: ${value.message}`
          : typeof value === 'object' && value !== null ? JSON.stringify(value) : String(value)).catch(() => arg.toString()))).then(parts => parts.join(' '))
        : Promise.resolve(message.text())
      if (source) {
        this.lookups.push(text.then(value => this.recordConsole(label, message, value, source)))
        return
      }
      // An error without a source (`console.error(text, error)` in a frame's own code): ask the
      // frame that logged it for its address, through the first argument's handle.
      const first = args[0]
      const lookup = Promise.all([text, first ? first.evaluate(() => location.href).catch(() => '') : Promise.resolve('')])
        .then(([value, frame]) => this.recordConsole(label, message, value, frame))
      this.lookups.push(lookup)
    })
    page.on('pageerror', (error: Error) => {
      // The stack goes to the log only: it names the code that raised the error.
      this.consoleLines.push(`[${label}] pageerror: ${error.message}${error.stack ? `\n  stack: ${error.stack}` : ''}`)
      const problem = `[${label}] page error: ${error.message}`
      const accessControl = ACCESS_CONTROL_ERROR.exec(error.stack ?? '')
      if (accessControl)
        this.accessControlErrors.push({ problem, url: accessControl[1] })
      else
        this.problemList.push(problem)
    })
    page.on('response', (response: Response) => {
      const status = response.status()
      const request = `${response.request().method()} ${response.url()}`
      this.networkLines.push(`[${label}] ${status} ${request}`)
      if (status >= 400)
        this.problemList.push(`[${label}] HTTP ${status} ${request}`)
    })
    page.on('requestfailed', (request: Request) => {
      this.inFlight.delete(request)
      this.external.delete(request)
      const failure = request.failure()?.errorText ?? 'unknown failure'
      // The frame that made the request is part of the line: a failure in the Host frame is not
      // the same as one in an isolated artifact frame (`about:srcdoc`).
      const frame = request.frame().url()
      this.networkLines.push(`[${label}] FAILED ${request.method()} ${request.url()} (${failure}) in frame ${frame}`)
      if (CANCELLED_REQUEST.test(failure))
        this.cancelledUrls.set(request.url(), (this.cancelledUrls.get(request.url()) ?? 0) + 1)
      else
        this.problemList.push(`[${label}] request failed: ${request.method()} ${request.url()} (${failure}) in frame ${frame}`)
    })
  }

  /** Opt in when a suite also asserts WebSocket transport failures. */
  watchSockets(page: Page) {
    if (this.watchedSockets.has(page)) return
    this.watchedSockets.add(page)
    const label = this.labelFor(page)
    if (!label) throw new Error('Watch the page before watching its sockets')
    page.on('websocket', socket => socket.on('socketerror', (error) => {
      const problem = `[${label}] socket error: ${socket.url()} (${error})`
      this.networkLines.push(problem)
      this.problemList.push(problem)
    }))
  }

  private recordConsole(label: string, message: ConsoleMessage, value: string, source: string) {
    const text = source ? `${value} (at ${source})` : value
    this.consoleLines.push(`[${label}] ${message.type()}: ${text}`)
    if (message.type() === 'error')
      this.problemList.push(`[${label}] console error: ${text}`)
  }

  /**
   * Resolves when every pending source lookup of a console error has put its line in the
   * capture, including lookups that start while it waits.
   */
  async idle() {
    let settled = -1
    while (settled !== this.lookups.length) {
      settled = this.lookups.length
      await Promise.all(this.lookups)
    }
  }

  /**
   * The problems so far, as one line each, without the ones an `allow()` pattern covers.
   * The teardown check of the `capture` fixture reads this list, so an allowed line that
   * arrives late (after the test body) is still covered.
   */
  problems(): string[] {
    // Each cancelled request covers one access-control error for its URL, not every later one.
    const unused = new Map(this.cancelledUrls)
    const accessControl = this.accessControlErrors.filter((item) => {
      const left = unused.get(item.url) ?? 0
      if (left === 0)
        return true
      unused.set(item.url, left - 1)
      return false
    }).map(item => item.problem)
    return [...this.problemList, ...accessControl].filter(problem => !this.allowances.some(pattern => pattern.test(problem)))
  }

  /**
   * Keeps a narrow allowance in force until the teardown check: a problem that matches any
   * of `patterns` does not fail the test, whenever it arrives. A test calls it for a known
   * failure that the scenario causes but that has no fixed time (a late console error of a
   * frame the Host owns). Every pattern must name the URL or the frame the line belongs to,
   * so a similar failure elsewhere still fails the test. The logs keep the lines. For a
   * failure the test asserts first, use `takeExpected`.
   */
  allow(...patterns: RegExp[]) {
    this.allowances.push(...patterns)
  }

  allowNamed(name: string, ...patterns: RegExp[]) {
    this.networkLines.push(`[capture] allowance: ${name}`)
    this.allow(...patterns)
  }

  /**
   * Removes the problems captured so far that match any of `patterns` and returns them. A
   * test calls it for a failure that the scenario itself causes on purpose, after it has
   * checked that the failure happened. It does not cover a line that arrives later: use
   * `allow()` for that. The logs keep the lines.
   */
  takeExpected(...patterns: RegExp[]): string[] {
    const taken = this.problemList.filter(problem => patterns.some(pattern => pattern.test(problem)))
    for (const problem of taken)
      this.problemList.splice(this.problemList.indexOf(problem), 1)
    return taken
  }

  /**
   * Resolves once no request of a watched page has been in flight for `quietMs`. A test
   * calls it before its own reload or navigation, so the navigation cancels no fetch and a
   * strict check of failed requests stays meaningful. With `external`, it also waits for the
   * public Iconify requests, which a navigation would otherwise cancel. Throws with the pending
   * URLs when the page does not settle in `timeoutMs`.
   */
  async settled(quietMs = 300, timeoutMs = 15_000, external = false) {
    const pending = () => external ? [...this.inFlight, ...this.external] : [...this.inFlight]
    const deadline = Date.now() + timeoutMs
    let quietSince = Date.now()
    while (Date.now() < deadline) {
      if (pending().length > 0)
        quietSince = Date.now()
      else if (Date.now() - quietSince >= quietMs)
        return
      await new Promise(resolve => setTimeout(resolve, 50))
    }
    throw new Error(`Requests still in flight after ${timeoutMs} ms: ${pending().map(request => request.url()).join(', ')}`)
  }

  /** Forgets everything captured so far, problems and logs. */
  reset() {
    this.problemList.length = 0
    this.consoleLines.length = 0
    this.networkLines.length = 0
    this.accessControlErrors.length = 0
    this.cancelledUrls.clear()
  }

  consoleLog(): string {
    return this.consoleLines.join('\n')
  }

  networkLog(): string {
    return this.networkLines.join('\n')
  }
}

/** Attaches the two logs to the test report. */
async function attachLogs(testInfo: TestInfo, capture: Capture) {
  await testInfo.attach('console.log', { body: capture.consoleLog() || '(no console messages)', contentType: 'text/plain' })
  await testInfo.attach('network.log', { body: capture.networkLog() || '(no requests)', contentType: 'text/plain' })
}

/**
 * `test` with an automatic `capture` fixture. Every test that imports this
 * `test` is checked for console and network errors when it ends, and gets the
 * two logs attached. A test that opens more pages calls `capture.watch(page)`
 * for each of them.
 */
export const test = base.extend<{ capture: Capture }>({
  capture: [async ({ page }, use, testInfo) => {
    const capture = new Capture()
    capture.watch(page)
    await use(capture)
    await capture.idle()
    await attachLogs(testInfo, capture)
    expect(capture.problems(), 'console errors, page errors, failed requests and HTTP errors').toEqual([])
  }, { auto: true }],
})

/** Only the named forced-loss step may tolerate errors on its Session socket. */
export function allowAttentionConnectionLoss(page: Page, reason: 'forced-close' | 'forced-reload' | 'forced-tab-close') {
  const capture = captureFor(page)
  if (!capture) throw new Error(`${reason} requires the capture fixture`)
  const origin = new URL(page.url()).origin.replace(/^http/, 'ws').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const label = capture.labelFor(page)!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  // Keep the socket URL in each pattern. HTTP failures, unrelated console errors,
  // and sockets of another origin or path must still fail teardown.
  capture.allowNamed(`Attention ${reason} on ${capture.labelFor(page)}`,
    new RegExp(`^\\[${label}\\] socket error: ${origin}/api/v1/ws/join(?:\\?[^ ]*)? \\(.*\\)$`),
    new RegExp(`^\\[${label}\\] console error: WebSocket (?:connection to|network error:).*${origin}/api/v1/ws/join(?:[?'" :]|$)`),
  )
}

/** The text of every message a page's WebSockets sent, in order. */
export function recordSentFrames(page: Page): string[] {
  const sent: string[] = []
  page.on('websocket', (socket: WebSocket) => {
    socket.on('framesent', (frame) => {
      sent.push(typeof frame.payload === 'string' ? frame.payload : frame.payload.toString('utf8'))
    })
  })
  return sent
}

export { expect } from '@playwright/test'
