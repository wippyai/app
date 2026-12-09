import type { Locator, Page, WebSocketRoute } from '@playwright/test'
import type { Capture } from './capture'
import type { Scope } from './tool-approval'
import process from 'node:process'
import { idle, sessionRead, settleBeforeReload } from './call-details'
import { test as base, expect } from './capture'
import { getHostFrame, loginAsAdmin, pageIframeSelector, signedInPages } from './login'
import { FIXTURES_ON, FIXTURES_SKIP_REASON, newTag, SEL, sendMessage, sessionCapabilities, sessionIdOf } from './tool-approval'

export { expect, idle, newTag, SEL, sendMessage, sessionIdOf, sessionRead, settleBeforeReload }
export const CELL = process.env.E2E_THINKING_CELL ?? 'live'
export const PEER = process.env.E2E_THINKING_PEER ?? 'current'
export const CELLS = {
  'live': { level: 'full', mode: 'live', stream: true },
  'after-step': { level: 'full', mode: 'after_step', stream: false },
  'summary': { level: 'summary', mode: 'live', stream: false },
  'off': { level: 'none', mode: 'live', stream: false },
} as const
if (!(CELL in CELLS))
  throw new Error(`Unknown E2E_THINKING_CELL=${CELL}`)
export const SETTINGS = CELLS[CELL as keyof typeof CELLS]
export const AGENT = { full: 'Thinking Full Fixture', summary: 'Thinking Summary Fixture', none: 'Thinking None Fixture' } as const
export const T = {
  box: 'wippy-thinking',
  header: '.wippy-thinking__header',
  text: '.wippy-thinking__text',
  label: '.wippy-thinking__label',
  timer: '.wippy-thinking__timer',
  note: '.wippy-thinking__hidden-note',
  preview: '.wippy-thinking__preview',
  caption: '.wippy-thinking__note',
  tool: '.chat-tool-row',
} as const
export const SECRET = 'b3-writeonly-41c9@example.test'
export const MASK = '[hidden: sensitive]'
export type Level = 'none' | 'summary' | 'full'
export interface ThinkingRow {
  message_id: string
  response_id: string | null
  session_id: string
  type: string
  data: string | null
  details_revision: number
  metadata: { reasoning?: { duration_ms: number | null, kind: string }, [key: string]: unknown }
  details?: { thinking?: { level: Level, availability: string, summary: string | null, preview: unknown, has_full: boolean, masked_paths: string[], text?: string } }
}
export interface ThinkingChunk {
  type: 'thinking'
  session_id: string
  response_id: string
  details_revision: number
  state?: 'started' | 'finished'
  content?: string
  kind?: string
  outcome?: string
  duration_ms?: number | null
}
interface Frame { topic?: string, data?: Record<string, unknown> }
const INTERNAL = new Set(['thinking_blocks', 'reasoning_details', 'provider_metadata', 'control_operations', 'prefix_fingerprint', 'checkpoint_summary', 'checkpoint_summaries', 'signature', 'metadata_json'])

function inspect(value: unknown, path = '$'): string[] {
  if (!value || typeof value !== 'object')
    return []
  return Object.entries(value).flatMap(([key, child]) => [
    ...(INTERNAL.has(key) || (path.endsWith('.metadata') && key === 'thinking') ? [`${path}.${key}`] : []),
    ...(key === 'type' && child === 'tool_call' ? [`${path}: raw tool_call`] : []),
    ...inspect(child, `${path}.${key}`),
  ])
}

/** Real facade traffic. Only recovery tests inject frames or hold reads. */
export class ThinkingWire {
  readonly frames: Frame[] = []
  readonly sent: string[] = []
  readonly bodies: unknown[] = []
  readonly problems: string[] = []
  readonly sessions = new Map<Page, string>()
  /** Exact network log lines of cancellations that a test caused and checked itself. */
  readonly acceptedCancellations: string[] = []
  private readonly reads: Promise<void>[] = []
  private readonly sockets = new Set<WebSocketRoute>()
  connections = 0
  holdTerminal = false
  private terminalHeld = false
  private held: Array<() => void> = []
  onFrame?: (frame: Frame) => void

  async watch(page: Page) {
    page.on('response', (response) => {
      if (!/\/api\/v1\/sessions\/(?:messages|get)(?:\?|$)/.test(response.url()))
        return
      this.reads.push(response.json().then((body) => {
        this.bodies.push(body)
        this.problems.push(...inspect(body))
        expect(response.headers()['cache-control']).toContain('no-store')
      }).catch((error) => { this.problems.push(`History read failed: ${String(error)}`) }))
    })
    await page.routeWebSocket('**/api/v1/ws/join*', (socket) => {
      const server = socket.connectToServer()
      this.sockets.add(socket)
      this.connections++
      socket.onMessage((message) => {
        this.sent.push(message.toString())
        server.send(message)
      })
      server.onMessage((message) => {
        let frame: Frame
        try {
          frame = JSON.parse(message.toString())
        }
        catch {
          socket.send(message)
          return
        }
        this.frames.push(frame)
        this.problems.push(...inspect(frame))
        this.onFrame?.(frame)
        if (this.terminalHeld) {
          this.held.push(() => socket.send(message))
          return
        }
        socket.send(message)
        if (this.holdTerminal && frame.data?.type === 'thinking' && frame.data.state === 'finished')
          this.terminalHeld = true
      })
      socket.onClose(() => this.sockets.delete(socket))
    })
  }

  chunks(sessionId: string): ThinkingChunk[] {
    return this.frames.filter(frame => frame.data?.type === 'thinking' && frame.data.session_id === sessionId).map(frame => frame.data as unknown as ThinkingChunk)
  }

  /** Frames on this session's topics: `session:<id>` and its `session:<id>:...` sub-topics. */
  sessionFrames(sessionId: string) {
    return this.frames.filter(frame => frame.topic === `session:${sessionId}` || frame.topic?.startsWith(`session:${sessionId}:`) === true)
  }

  revision(sessionId: string, revision: number) {
    expect(this.sockets.size, 'a real facade socket is connected').toBeGreaterThan(0)
    for (const socket of this.sockets)
      socket.send(JSON.stringify({ topic: `session:${sessionId}`, data: { type: 'update', session_id: sessionId, details_revision: revision } }))
  }

  reconnect() {
    expect(this.sockets.size).toBeGreaterThan(0)
    for (const socket of this.sockets) socket.close({ code: 1012, reason: 'thinking e2e reconnect' })
  }

  releaseTerminal() {
    this.holdTerminal = false
    this.terminalHeld = false
    for (const deliver of this.held.splice(0)) deliver()
  }

  async settled() { await Promise.all(this.reads) }
}

export const test = base.extend<{ thinkingWire: ThinkingWire }>({
  thinkingWire: [async ({ page, capture }, use, info) => {
    const wire = new ThinkingWire()
    await wire.watch(page)
    await use(wire)
    if (info.status !== 'skipped') {
      // Every scenario also proves the facade's actual chat web component loaded.
      for (const [target, sessionId] of wire.sessions) {
        if (target.isClosed())
          continue
        // At phone width the Demo Components page keeps the Host side menu open, so the
        // embedded chat has no message area. This check is about loading, so use desktop width.
        if ((target.viewportSize()?.width ?? 1280) < 768)
          await target.setViewportSize({ width: 1280, height: 900 })
        await openWebChat(target, capture, sessionId)
      }
      await capture.settled(300, 15_000, true)
      await wire.settled()
      expect(wire.problems, 'no internal metadata or raw tool calls in received payloads').toEqual([])
      // Each accepted line covers one failed line with the same text, not every later one.
      const accepted = [...wire.acceptedCancellations]
      const failed = capture.networkLog().split('\n').filter((line) => {
        if (!line.includes(' FAILED '))
          return false
        const index = accepted.indexOf(line)
        if (index < 0)
          return true
        accepted.splice(index, 1)
        return false
      })
      expect(failed, 'no failed requests, including cancellations').toEqual([])
      await info.attach('thinking-wire.json', { body: JSON.stringify({ frames: wire.frames, bodies: wire.bodies }), contentType: 'application/json' })
    }
  }, { auto: true }],
})

export function gate(peer = 'current') {
  test.skip(!FIXTURES_ON, FIXTURES_SKIP_REASON)
  test.skip(PEER !== peer, `requires E2E_THINKING_PEER=${peer}`)
}

export async function openThinkingChat(page: Page, capture: Capture, wire: ThinkingWire, agent: string = AGENT.full, credentials?: { email: string, password: string }): Promise<Scope> {
  if (!signedInPages.has(page)) {
    await loginAsAdmin(page, credentials)
    // Sign-in lands on the Demo main app. Leaving it while it still loads cancels its
    // requests, and WebKit reports them as failed. A quiet time alone can end before the
    // app starts to load. Its shell has mounted, and started its requests, when a theme
    // control shows its icon (the full control, or the cycle button of a collapsed menu).
    await expect(page.frameLocator(pageIframeSelector('app.views:main')).locator('[aria-label="Color theme"] svg, button[aria-label^="Theme:"] svg').first()).toBeVisible()
    await capture.settled(300, 15_000, true)
    if (wire.sessions.size === 0)
      capture.reset() // Existing facade bootstrap boundary, never erase an observer's evidence.
    signedInPages.add(page)
  }
  await capture.settled(300, 15_000, true)
  await page.goto('/session-forms-demo')
  await page.waitForLoadState('networkidle')
  await page.frameLocator(pageIframeSelector('app.views:session-forms-demo')).locator('body').evaluate(async (_, title) => {
    const wippy = (window as unknown as { $W: { instance: () => Promise<{ api: { get: (url: string) => Promise<{ data: { agents: Array<{ title: string, start_token: string }> } }> } }>, host: () => Promise<{ startChat: (token: string, options: { sidebar: boolean }) => void }> } }).$W
    const api = await wippy.instance()
    const response = await api.api.get('/api/v1/agents/list')
    const fixture = response.data.agents.find(item => item.title === title)
    if (!fixture?.start_token)
      throw new Error(`Missing ${title}; prepare the current Demo fixtures`)
    const host = await wippy.host()
    host.startChat(fixture.start_token, { sidebar: false })
  }, agent)
  const scope = await getHostFrame(page)
  await expect(scope.locator(SEL.textarea)).toBeVisible()
  const sessionId = await sessionIdOf(page)
  wire.sessions.set(page, sessionId)
  const caps = await sessionCapabilities(page)
  expect(caps.call_details).toBe(1)
  if (PEER === 'old-session') {
    expect(caps.session_show_thinking).toBeUndefined()
    expect(caps.thinking_stream).not.toBe(true)
  }
  else {
    expect(caps.session_show_tool_details).toBe('full')
    expect(caps.session_show_thinking).toBe(SETTINGS.level)
    expect(caps.session_thinking_stream).toBe(SETTINGS.mode)
    expect(caps.thinking_stream).toBe(SETTINGS.stream)
    const read = await sessionRead(page, 'get')
    const level = agent === AGENT.none || CELL === 'off' ? 'none' : agent === AGENT.summary || CELL === 'summary' ? 'summary' : 'full'
    expect(read.session.details.thinking).toBe(level)
    expect(read.details_revision).toBe(read.session.details_revision)
  }
  return scope
}

export async function history(page: Page): Promise<ThinkingRow[]> {
  // Session caps a history page at 100 rows; size tests cross that boundary.
  const body = await page.evaluate(async (id) => {
    const token = JSON.parse(localStorage.getItem('@wippy_token_info') ?? 'null')?.token
    if (!token)
      throw new Error('No signed-in token')
    const messages: ThinkingRow[] = []
    let cursor = ''
    let revision: number | undefined
    const cursors = new Set<string>()
    for (;;) {
      const query = new URLSearchParams({ session_id: id, limit: '100', cursor })
      const response = await fetch(`/api/v1/sessions/messages?${query}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
      if (!response.ok)
        throw new Error(`messages returned ${response.status}`)
      const body = await response.json()
      if (revision !== undefined && body.details_revision !== revision)
        throw new Error('History revision changed between pages')
      revision = body.details_revision
      messages.unshift(...body.messages)
      if (!body.pagination.has_more)
        return { messages, details_revision: revision }
      cursor = body.pagination.next_cursor
      if (!cursor || cursors.has(cursor))
        throw new Error('History pagination did not advance')
      cursors.add(cursor)
    }
  }, await sessionIdOf(page))
  if (PEER !== 'old-session') {
    for (const row of body.messages as ThinkingRow[]) {
      expect(row.details_revision).toBe(body.details_revision)
      if (row.type !== 'assistant')
        continue
      expect(Object.keys(row.metadata.reasoning ?? {}).sort()).toEqual(['duration_ms', 'kind'])
      const duration = row.metadata.reasoning!.duration_ms
      expect(duration === null || (Number.isSafeInteger(duration) && duration >= 0)).toBe(true)
      const detail = row.details?.thinking
      expect(detail).toBeDefined()
      expect(detail!.masked_paths).toEqual([])
      if (detail!.level !== 'full' || detail!.availability !== 'available') {
        expect(detail).not.toHaveProperty('text')
        expect(detail!.has_full).toBe(false)
        expect(detail!.preview).toBeNull()
      }
    }
  }
  return body.messages
}

export async function runPhrase(page: Page, scope: Scope, phrase: string) {
  const tag = newTag()
  await sendMessage(scope, `${phrase} #${tag}`)
  await expect(scope.getByText(`Thinking fixture answer ${tag}.`, { exact: true })).toBeVisible({ timeout: 60_000 })
  await idle(scope)
  return { tag, rows: await history(page), sessionId: await sessionIdOf(page) }
}

export function boxFor(scope: Scope, row: ThinkingRow) {
  return scope.locator(`.chat-message[data-message-id="${row.message_id}"] ${T.box}`)
}

export async function expandThinking(box: Locator) {
  const header = box.locator(T.header)
  await expect(header).toBeEnabled()
  if (await header.getAttribute('aria-expanded') !== 'true')
    await header.click()
  await expect(header).toHaveAttribute('aria-expanded', 'true')
  await expect(box.locator(T.text).first()).toBeVisible()
}

export async function assertStoredBox(scope: Scope, row: ThinkingRow) {
  const box = boxFor(scope, row)
  const noEvidence = row.metadata.reasoning?.kind === 'none' && row.metadata.reasoning.duration_ms === null
  if (CELL === 'off' || PEER !== 'current' || noEvidence) {
    await expect(box).toHaveCount(0)
    return
  }
  const detail = row.details!.thinking!
  await expect(box).toHaveAttribute('data-state', detail.level === 'none' ? 'hidden' : 'done')
  await expect(box).toHaveAttribute('data-kind', row.metadata.reasoning!.kind)
  await expect(box).toHaveAttribute('data-availability', detail.availability)
  await expect(box).toHaveAttribute('data-wippy-attention', 'exclude')
  if (detail.level === 'full' && detail.availability === 'available') {
    await expandThinking(box)
    await expect(box.locator(T.text).first()).toHaveText(displayText(detail.text!))
  }
  else {
    await expect(box.locator(T.text)).toHaveCount(0)
    if (detail.level === 'none')
      await expect(box.locator(T.note)).toHaveText('Reasoning hidden')
    else await expect(box.locator(T.header)).toBeDisabled()
  }
}

export function displayText(text: string) {
  return text.replace(/\r\n?/g, '\n').replace(/^(?:[\t ]*\n)+|(?:\n[\t ]*)+$/g, '').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)
}

export async function reloadThinking(page: Page, capture: Capture, scope: Scope) {
  const before = (await history(page)).filter(row => row.type === 'assistant')
  await settleBeforeReload(capture)
  await page.reload()
  await expect(scope.locator(SEL.textarea)).toBeVisible()
  const after = (await history(page)).filter(row => row.type === 'assistant')
  expect(after).toEqual(before)
  // Fetch older UI pages as a reader would, before asserting a large history.
  for (const row of after) {
    if (CELL === 'off' || PEER !== 'current' || (row.metadata.reasoning?.kind === 'none' && row.metadata.reasoning.duration_ms === null))
      continue
    await expect.poll(async () => {
      if (await boxFor(scope, row).count())
        return true
      await scope.locator('.chat-message-list').evaluate((element) => {
        element.scrollTop = -element.scrollHeight
      })
      return false
    }).toBe(true)
  }
  for (const row of after) await assertStoredBox(scope, row)
}

export async function openWebChat(page: Page, capture: Capture, sessionId: string) {
  await capture.settled(300, 15_000, true)
  await page.goto('/home/components?tab=chat')
  const frame = page.frameLocator(pageIframeSelector('app.views:main'))
  const chat = frame.locator('wippy-chat')
  await expect(chat).toHaveCount(1)
  await expect.poll(() => chat.evaluate(element => !!element.ownerDocument.defaultView?.customElements.get('wippy-chat'))).toBe(true)
  await chat.evaluate((element, id) => element.setAttribute('session-id', id), sessionId)
  await expect(chat.locator('.chat-message-list')).toBeVisible()
  await expect(chat.locator(SEL.textarea)).toBeVisible()
  return chat
}

/** Assert identity and the exact marker pair, including the deliberate no-text modes. */
export function assertStream(wire: ThinkingWire, sessionId: string, rows: ThinkingRow[], expectedPairs = 1, outcome = 'completed', level: Level = SETTINGS.level) {
  const chunks = wire.chunks(sessionId)
  if (CELL === 'off' || PEER === 'old-session') {
    expect(chunks).toEqual([])
    return
  }
  const starts = chunks.filter(chunk => chunk.state === 'started')
  const finishes = chunks.filter(chunk => chunk.state === 'finished')
  expect(starts).toHaveLength(expectedPairs)
  expect(finishes).toHaveLength(expectedPairs)
  expect(new Set(starts.map(chunk => chunk.response_id)).size).toBe(expectedPairs)
  for (const start of starts) {
    expect(rows.filter(row => row.type === 'user').map(row => row.message_id)).not.toContain(start.response_id)
    // response_started takes the session relay and chunks take the stream target, so
    // delivery order between the two is not defined (protocol 9.2). One start per step.
    const announced = wire.frames.filter(frame => frame.data?.type === 'response_started' && frame.data.response_id === start.response_id)
    expect(announced).toHaveLength(1)
    const pair = chunks.filter(chunk => chunk.response_id === start.response_id)
    expect(pair[0]).toEqual(start)
    const finish = pair.find(chunk => chunk.state === 'finished')!
    expect(finish.outcome).toBe(outcome)
    expect(pair.indexOf(finish)).toBe(pair.length - 1)
    expect(Number.isSafeInteger(finish.duration_ms)).toBe(true)
    expect(finish.duration_ms).toBeGreaterThanOrEqual(0)
    for (const chunk of pair) {
      expect(wire.frames.find(frame => Object.is(frame.data, chunk))?.topic).toBe(`session:${sessionId}:message:${start.response_id}`)
      expect(chunk.session_id).toBe(sessionId)
      expect(Number.isSafeInteger(chunk.details_revision)).toBe(true)
      if (chunk.state) {
        const keys = ['type', 'session_id', 'response_id', 'details_revision', 'state']
        if (chunk.state === 'finished')
          keys.push('duration_ms', 'outcome')
        expect(Object.keys(chunk).sort()).toEqual(keys.sort())
        expect(chunk).not.toHaveProperty('content')
        expect(chunk).not.toHaveProperty('text')
      }
      else {
        expect(Object.keys(chunk).filter(key => !['type', 'session_id', 'response_id', 'details_revision', 'content', 'kind'].includes(key))).toEqual([])
        expect(chunk.content).toBeTruthy()
        expect(['text', 'summary', 'progress', undefined]).toContain(chunk.kind)
      }
    }
    const stored = rows.find(row => row.response_id === start.response_id)
    if (stored) {
      expect(start.details_revision).toBe(stored.details_revision)
      expect(stored.metadata.reasoning!.duration_ms).toBe(finish.duration_ms)
    }
  }
  if (!SETTINGS.stream || level !== 'full')
    expect(chunks.filter(chunk => chunk.content !== undefined)).toEqual([])
}
