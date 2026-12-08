import type { Browser, Page, TestInfo } from '@playwright/test'
import type { DetailRow } from './call-details'
import type { ThinkingRow, ThinkingWire } from './thinking'
import type { Scope } from './tool-approval'
import { mkdir, readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import process from 'node:process'
import { D, expand } from './call-details'
import { Capture } from './capture'
import { getHostFrame, loginAsAdmin, pageIframeSelector } from './login'
import { AGENT, boxFor, expandThinking, expect, SEL, sessionIdOf, T } from './thinking'
import { sessionCapabilities } from './tool-approval'

export type Reader = 'admin' | 'user'

export function credentialsFor(reader: Reader) {
  if (reader === 'admin')
    return undefined
  const email = process.env.E2E_THINKING_SECOND_EMAIL
  const password = process.env.E2E_THINKING_SECOND_PASSWORD
  if (!email || !password)
    throw new Error('Set E2E_THINKING_SECOND_EMAIL and E2E_THINKING_SECOND_PASSWORD for an app.security:user account')
  return { email, password }
}

export async function assertViewerCapabilities(page: Page) {
  expect(await sessionCapabilities(page)).toMatchObject({
    details_viewer_check: true,
    thinking_stream: false,
    session_show_thinking: 'full',
    session_show_tool_details: 'full',
  })
}

const signedIn = new WeakSet<Page>()

// openThinkingChat requires thinking_stream=true in the live cell. Keep this
// opener local to the viewer check, and use the same real Demo startChat API.
export async function openViewerChat(page: Page, capture: Capture, wire: ThinkingWire, reader: Reader = 'admin', agent: string = AGENT.full): Promise<Scope> {
  if (!signedIn.has(page)) {
    await loginAsAdmin(page, credentialsFor(reader))
    await capture.settled(300, 15_000, true)
    capture.reset() // Only this page's initial facade bootstrap, before its first chat.
    signedIn.add(page)
  }
  await capture.settled(300, 15_000, true)
  await page.goto('/session-forms-demo')
  await page.waitForLoadState('networkidle')
  await page.frameLocator(pageIframeSelector('app.views:session-forms-demo')).locator('body').evaluate(async (_, title) => {
    const wippy = (window as unknown as { $W: {
      instance: () => Promise<{ api: { get: (url: string) => Promise<{ data: { agents: Array<{ title: string, start_token: string }> } }> } }>
      host: () => Promise<{ startChat: (token: string, options: { sidebar: boolean }) => void }>
    } }).$W
    const api = await wippy.instance()
    const response = await api.api.get('/api/v1/agents/list')
    const fixture = response.data.agents.find(item => item.title === title)
    if (!fixture?.start_token)
      throw new Error(`Missing ${title}; prepare the Demo thinking fixtures`)
    const host = await wippy.host()
    host.startChat(fixture.start_token, { sidebar: false })
  }, agent)
  const scope = await getHostFrame(page)
  await expect(scope.locator(SEL.textarea)).toBeVisible()
  wire.sessions.set(page, await sessionIdOf(page))
  await assertViewerCapabilities(page)
  return scope
}

export async function finishViewer(capture: Capture, wire: ThinkingWire) {
  await capture.settled(300, 15_000, true)
  await capture.idle()
  await wire.settled()
  expect(wire.problems, 'no internal keys in REST or WebSocket payloads').toEqual([])
  expect(capture.problems(), 'no console, page, network or HTTP errors').toEqual([])
  expect(capture.networkLog().split('\n').filter(line => line.includes(' FAILED '))).toEqual([])
}

// A separate capture permits the initial login reset without erasing the
// primary reader's smoke evidence. Both pages use the fixture's wire inspector.
export async function withReaderPage(browser: Browser, origin: string, wire: ThinkingWire, info: TestInfo, use: (page: Page, capture: Capture) => Promise<void>) {
  const context = await browser.newContext({ baseURL: origin, viewport: { width: 1280, height: 1000 }, reducedMotion: 'reduce' })
  const page = await context.newPage()
  const capture = new Capture()
  capture.watch(page, 'other-reader')
  await wire.watch(page)
  try {
    await use(page, capture)
  }
  finally {
    try {
      await finishViewer(capture, wire)
      await info.attach('other-reader-console.log', { body: capture.consoleLog() || '(no console messages)', contentType: 'text/plain' })
      await info.attach('other-reader-network.log', { body: capture.networkLog() || '(no requests)', contentType: 'text/plain' })
    }
    finally {
      await context.close()
    }
  }
}

export function stepTexts(tag: string) {
  return [1, 2].map(step => `P2 step ${step} for ${tag}.`)
}

export function thinkingSteps(rows: ThinkingRow[], count = 2) {
  const steps = rows.filter(row => row.type === 'assistant' && row.metadata.reasoning?.kind === 'text')
  expect(steps).toHaveLength(count)
  return steps
}

export function assertMarkers(wire: ThinkingWire, sessionId: string, rows: ThinkingRow[]) {
  const chunks = wire.chunks(sessionId)
  const steps = thinkingSteps(rows)
  expect(chunks).toHaveLength(steps.length * 2)
  for (const chunk of chunks) {
    expect(['started', 'finished']).toContain(chunk.state)
    expect(chunk).not.toHaveProperty('content')
    expect(chunk).not.toHaveProperty('text')
    if (chunk.state === 'finished')
      expect(chunk.duration_ms).toBeNull()
  }
  for (const row of steps) {
    const pair = chunks.filter(chunk => chunk.response_id === row.response_id)
    expect(pair.map(chunk => chunk.state)).toEqual(['started', 'finished'])
  }
}

export function assertLiveDetails(wire: ThinkingWire, sessionId: string, rows: ThinkingRow[]) {
  assertMarkers(wire, sessionId, rows)
  const events = wire.frames.filter(frame => frame.data?.details && (frame.data.session_id === sessionId || frame.topic?.startsWith(`session:${sessionId}:`))).map(frame => frame.data!)
  expect(events.length, 'real function detail events were received').toBeGreaterThan(0)
  for (const event of events) {
    const details = event.details as Record<string, Record<string, unknown>>
    for (const part of Object.values(details)) {
      expect(part.summary).toBeNull()
      expect(part.preview).toBeNull()
      expect(part.has_full).toBe(false)
      expect(part.masked_paths).toEqual([])
      expect(part).not.toHaveProperty('text')
    }
    expect(event.duration_ms).toBeNull()
    expect(event.error ?? null).toBeNull()
  }
  for (const row of rows.filter(row => row.type === 'function')) {
    const emitted = events.filter(event => event.message_id === row.message_id)
    expect(emitted.length, 'each stored call has live details').toBeGreaterThan(0)
    for (const event of emitted)
      expect(Object.keys(event.details as object).sort()).toEqual(['arguments', 'error', 'result', 'timing'])
  }
}

export function assertThinkingRest(rows: ThinkingRow[], texts: string[], allowed: boolean) {
  const steps = thinkingSteps(rows, texts.length)
  for (const row of rows.filter(row => row.type === 'assistant'))
    expect(row.details?.thinking?.level).toBe(allowed ? 'full' : 'none')
  if (allowed) {
    expect(steps.map(row => row.details?.thinking?.text).sort()).toEqual([...texts].sort())
    for (const row of steps) {
      expect(row.details?.thinking?.availability).toBe('available')
      expect(row.details?.thinking?.has_full).toBe(true)
    }
  }
  else {
    for (const row of steps) {
      expect(row.details?.thinking).toMatchObject({ availability: 'restricted', summary: null, preview: null, has_full: false, masked_paths: [] })
      expect(row.details?.thinking).not.toHaveProperty('text')
    }
    for (const text of texts)
      expect(JSON.stringify(rows)).not.toContain(text)
  }
}

export function assertToolsRest(rows: ThinkingRow[], tag: string) {
  const calls = rows.filter(row => row.type === 'function') as unknown as DetailRow[]
  expect(calls).toHaveLength(2)
  const records = calls.map(row => JSON.parse(row.data!).record as string)
  expect(records.sort()).toEqual([`thinking-1-${tag}`, `thinking-2-${tag}`])
  for (const row of calls) {
    const record = JSON.parse(row.data!).record as string
    expect(row.metadata.result).toEqual({ ran: true, tool: 'lookup_record', record })
    for (const part of ['arguments', 'result'] as const)
      expect(row.details[part]).toMatchObject({ level: 'full', availability: 'available', has_full: true })
    expect(row.details.arguments.preview?.value).toEqual({ record })
    expect(row.details.result.preview?.value).toEqual(row.metadata.result)
  }
  return calls
}

export async function assertThinkingUi(scope: Scope, rows: ThinkingRow[], texts: string[], allowed: boolean) {
  const steps = thinkingSteps(rows, texts.length)
  await expect(scope.locator(T.box)).toHaveCount(steps.length)
  for (const row of steps) {
    const box = boxFor(scope, row)
    // A live descriptor describes the session ceiling. A box that still has its
    // header opens to ask REST for this reader's access. A hidden box has no
    // header, because the Host has already read this reader's access.
    const header = box.locator(T.header)
    await expect(box.locator(`${T.header}, ${T.note}`).first()).toBeVisible()
    if (await header.count() && await header.isEnabled() && await header.getAttribute('aria-expanded') !== 'true')
      await header.click()
    await expect(box).toHaveAttribute('data-state', allowed ? 'done' : 'hidden')
    await expect(box).toHaveAttribute('data-availability', allowed ? 'available' : 'restricted')
    if (allowed) {
      await expandThinking(box)
      await expect(box.locator(T.text).first()).toHaveText(row.details!.thinking!.text!)
    }
    else {
      await expect(box.locator(T.note)).toHaveText('Reasoning hidden')
      await expect(box.locator(T.text)).toHaveCount(0)
    }
  }
  if (!allowed) {
    for (const text of texts)
      await expect(scope.locator('.chat-message-list')).not.toContainText(text)
  }
}

export async function assertToolsUi(scope: Scope, rows: ThinkingRow[], tag: string) {
  for (const stored of assertToolsRest(rows, tag)) {
    const row = scope.locator(`${D.row}[data-message-id="${stored.message_id}"]`)
    await expand(row)
    const values = row.locator(D.value)
    await expect(values).toHaveCount(2)
    // Flat argument objects render as a key and value list. The result renders as JSON text.
    const args = JSON.parse(stored.data!) as Record<string, unknown>
    await expect(values.nth(0).locator(D.valueKey)).toHaveText(Object.keys(args))
    await expect(values.nth(0).locator(D.valueText)).toHaveText(Object.values(args).map(value => typeof value === 'string' ? value : JSON.stringify(value)))
    expect(JSON.parse(await values.nth(1).textContent() ?? '')).toEqual(stored.metadata.result)
  }
}

export async function viewerScreenshot(page: Page, capture: Capture, info: TestInfo, reader: Reader) {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await capture.settled(300, 15_000, true)
  const directory = 'test-results/viewer-check'
  await mkdir(directory, { recursive: true })
  const path = `${directory}/${info.project.name}-${reader}.png`
  await page.screenshot({ path, fullPage: true })
  await info.attach(`viewer-check-${reader}`, { path, contentType: 'image/png' })
}

interface AuditRecord { line: string, fields: Record<string, unknown> }

async function auditRecords(sessionId: string): Promise<AuditRecord[]> {
  const file = process.env.WIPPY_LOG_FILE
  if (!file || !isAbsolute(file))
    throw new Error('WIPPY_LOG_FILE must be the absolute path of the running cell log')
  return (await readFile(file, 'utf8')).split(/\r?\n/).flatMap((line) => {
    // Wippy's console logger uses tab-separated headers and a final JSON map.
    const match = /\bINFO\b.+\bsession\.details\.audit\thistory read\t(\{.*\})\s*$/.exec(line)
    if (!match)
      return []
    // The runtime logger adds the process ID and the code location to every line.
    const { pid, location, ...fields } = JSON.parse(match[1]) as Record<string, unknown>
    if (fields.session_id !== sessionId)
      return []
    expect(typeof pid).toBe('string')
    expect(location).toMatch(/^wippy\.session\.api:session_messages:/)
    return [{ line, fields }]
  })
}

export async function historyAuditBaseline(sessionId: string) {
  // Live chat refreshes also read history. Take a baseline after they settle so
  // earlier audits cannot satisfy or inflate the controlled read's record count.
  return (await auditRecords(sessionId)).length
}

export async function assertHistoryAudit(sessionId: string, readerId: string, revision: number, rows: number, forbidden: string[], baseline: number) {
  let records: AuditRecord[] = []
  let matching: AuditRecord[] = []
  await expect.poll(async () => {
    records = await auditRecords(sessionId)
    matching = records.slice(baseline).filter(record => record.fields.reader_id === readerId && record.fields.details_revision === revision)
    return matching.length
  }, { timeout: 10_000, message: 'exactly one new owner history audit reached the running cell log' }).toBe(1)
  expect(matching[0].fields.rows).toBe(rows)
  for (const { line, fields } of records) {
    expect(Object.keys(fields).sort()).toEqual(['at', 'details_revision', 'reader_id', 'rows', 'session_id'])
    expect(fields.reader_id).toBe(readerId)
    expect(Number.isSafeInteger(fields.details_revision)).toBe(true)
    expect(Number.isSafeInteger(fields.rows)).toBe(true)
    expect(fields.rows).toBeGreaterThanOrEqual(0)
    expect(fields.at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/)
    expect(Number.isFinite(Date.parse(fields.at as string))).toBe(true)
    // Boolean assertions keep raw runtime log lines out of failure output.
    expect(forbidden.some(text => line.includes(text)), 'the audit contains no turn tag or thinking text').toBe(false)
  }
}
