import type { Frame, Locator, Page, TestInfo, WebSocketRoute } from '@playwright/test'
import type { AcknowledgedSessionMessage, CapturedUiActionRequestEnvelope, PersistedMessage } from './attention'
import { readFile, writeFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import process from 'node:process'
import { expect } from '@playwright/test'
import {
  attentionRuntimeCell,
  bootAttentionTracer,
  enablePointingContext,
  findVisible,
  findVisibleRole,
  installAttentionWireTap,
  sendChatMessage,
  sessionMessages,
  waitForAssistantReply,
  startDeterministicAttentionChat,
} from './attention'
import { assertAttentionParentSmoke, openAttentionParent } from './attention-parent'
import { getHostRealm } from './login'

export const CELLS = ['current', 'default', 'off', 'host73', 'host72', 'session074', 'agent-old', 'upgrade-seed', 'upgrade-verify'] as const
export type Cell = typeof CELLS[number]
export const cell = process.env.ATTENTION_AVAILABILITY_CELL as Cell
if (!CELLS.includes(cell))
  throw new Error(`ATTENTION_AVAILABILITY_CELL must be one of ${CELLS.join(', ')}`)

export const GROUPS = ['reads', 'ui_actions', 'visual_capture', 'context_control'] as const
export type Group = typeof GROUPS[number]
export const READS = ['attention_find_semantic', 'attention_find_css', 'attention_get_node', 'attention_get_tree', 'attention_get_geometry', 'attention_get_cursor', 'attention_get_focus', 'attention_get_selection', 'attention_hit_test']
export const ACTIONS = ['ui_action_highlight', 'ui_action_confirm', 'ui_action_select']
export const ATTENTION = [...READS, 'attention_context_set', ...ACTIONS, 'ui_action_capture_visual']
export const ASKS = 'app.attention_e2e:asks_user_tool'
export const ON = {
  enabled: true,
  messageContext: { enabled: true, defaultInclude: false },
  agentActions: { enabled: true, requireConfirmation: true },
  visualCapture: { enabled: true },
}
export const OFF = { enabled: false }
export const NOTICE = '[data-message-part="attention-notice"]'
export const CARD = '[data-message-part="approval"]'
export const OVERLAY = '[aria-labelledby="wippy-attention-heading"]'
export const OWN_CONSENT = 'dialog[data-testid="a5-own-consent"]'
export const NOTE = 'Earlier interface observations do not show the current interface.'
export const supported = !['session074', 'upgrade-seed'].includes(cell)
export const liveHost = ['current', 'default', 'off', 'agent-old', 'upgrade-verify'].includes(cell)
export type Level = 'marked' | 'all' | 'all_strict'
const privateEventCounts = new WeakMap<Page, number>()
const mountedChatPages = new WeakSet<Page>()

export async function proxyRealm(page: Page): Promise<Frame> {
  const host = await getHostRealm(page)
  let found: Frame | undefined
  await expect.poll(async () => {
    for (const frame of page.frames()) {
      if (frame === host)
        continue
      if (await frame.evaluate(() => typeof (window as any).getWippyApi === 'function')) {
        found = frame
        return true
      }
    }
    return false
  }, { message: 'facade child proxy is ready' }).toBe(true)
  return found!
}

/** Push through the physical parent and verify the live Session declaration. */
export async function setAttention(page: Page, attention: Record<string, unknown>, themeMode?: 'light' | 'dark') {
  await expect.poll(() => page.evaluate(() => typeof (window as any).__pushAttentionConfig), {
    message: 'parent config handshake is ready after navigation',
  }).toBe('function')
  const outer = await getHostRealm(page)
  await expect(outer.locator('.wippy-host-app')).toBeVisible()
  await page.evaluate(({ attention, themeMode }) => {
    if (typeof (window as any).__pushAttentionConfig !== 'function')
      throw new Error('Runtime configuration tests must boot through the Attention parent harness')
    ;(window as any).__pushAttentionConfig({ attention, ...(themeMode ? { themeMode } : {}) })
  }, { attention, themeMode })
  const expected = Object.fromEntries(GROUPS.map(group => {
    const reason = attention.enabled !== true ? 'config_off'
      : (group === 'ui_actions' || group === 'visual_capture') && (attention.agentActions as any)?.enabled !== true ? 'actions_off'
        : group === 'visual_capture' && (attention.visualCapture as any)?.enabled !== true ? 'capture_off' : undefined
    return [group, reason ? { available: false, reason } : { available: true }]
  }))
  await expect.poll(() => outer.evaluate(() => (window as any).__availabilityLatest?.groups), {
    message: 'Host applied parent SetConfig and sent the expected availability groups and reasons',
  }).toEqual(expected)
}

export async function boot(page: Page, level: Level = 'marked', agent?: string, runtimeConfig: boolean | 'mounted' = false) {
  if (runtimeConfig === 'mounted')
    mountedChatPages.add(page)
  privateEventCounts.set(page, 0)
  page.on('websocket', socket => socket.on('framereceived', ({ payload }) => {
    let packet
    try {
      packet = JSON.parse(typeof payload === 'string' ? payload : payload.toString())
    }
    catch {
      return // Binary heartbeats contain no Session tool event.
    }
    if (!(packet.topic ?? '').startsWith('session:'))
      return
    const type = packet.data?.type
    if (!['function_call', 'function_success', 'function_error', 'tool_approval_requested', 'tool_approval_state'].includes(type))
      return
    const text = JSON.stringify(packet.data)
    if (text.includes('private_function') || /wippy\.agent\.tools:(?:attention_|ui_action_)/.test(text))
      privateEventCounts.set(page, (privateEventCounts.get(page) ?? 0) + 1)
  }))
  await page.addInitScript(() => {
    const original = WebSocket.prototype.send
    WebSocket.prototype.send = function (data) {
      if (typeof data === 'string') {
        const packet = JSON.parse(data)
        if (packet.type === 'session_command' && packet.data?.command === 'attention_availability')
          (window as any).__availabilityLatest = packet.data.availability
      }
      return original.call(this, data)
    }
  })
  await installAttentionWireTap(page)
  const runtime = attentionRuntimeCell()
  const fixture = await bootAttentionTracer(page, runtimeConfig === 'mounted' ? { ...runtime, layout: 'managed' } : runtime, runtimeConfig ? () => openAttentionParent(page, runtimeConfig === 'mounted') : undefined)
  const composer = await startDeterministicAttentionChat(page, agent ?? `app.attention_e2e:availability_${level}`)
  await assertAttentionParentSmoke(page)
  return { fixture, composer }
}

export async function hiddenInventory(page: Page, sent: AcknowledgedSessionMessage) {
  let availability: unknown
  for (const frame of page.frames()) {
    const candidate = await frame.evaluate(() => (window as any).__availabilityLatest)
    if (candidate)
      availability = candidate
  }
  expect(availability, 'hidden chat emitted a complete live declaration').toBeTruthy()
  const messageId = crypto.randomUUID()
  await socketSend(page, {
    type: 'session_message',
    session_id: sent.session_id,
    request_id: crypto.randomUUID(),
    message_id: messageId,
    data: { text: 'attention inventory', runtime_context: { attention: { ...sent.data.runtime_context?.attention, availability } } },
  })
  // The accepted server id can differ from the outbound id. The first new
  // assistant inventory is read through history rather than a synthetic reply.
  return messageId
}

export async function inventory(page: Page, composer: Locator, phrase = 'attention inventory') {
  const sent = await sendChatMessage(page, composer, phrase)
  const result = await inventoryResult(page, sent)
  return { ...result, sent }
}

export async function inventoryResult(page: Page, sent: Pick<AcknowledgedSessionMessage, 'session_id' | 'persistedMessageId'>, deadline?: number) {
  if (deadline !== undefined)
    expect(Date.now(), 'inconclusive: the held read deadline passed before waiting for its inventory reply').toBeLessThan(deadline)
  const reply = await waitForAssistantReply(page, sent.session_id, sent.persistedMessageId, row => row.data.startsWith('INVENTORY tools='), deadline === undefined ? 30_000 : Math.max(1, deadline - Date.now()))
  if (deadline !== undefined)
    expect(Date.now(), 'the inventory reply must arrive before the held read expires; normal expiry does not prove config-off settlement').toBeLessThan(deadline)
  const match = /^INVENTORY tools=(\S*) note=(yes|no)(?: read_status=(\S+) read_reason=(\S+))?$/.exec(reply.data)
  expect(match, 'deterministic inventory, with no tool-missing/provider failure').not.toBeNull()
  const tools = match![1] ? match![1].split(',') : []
  expect(tools).toEqual([...new Set(tools)].sort())
  expect(tools).not.toContain('wippy.agent.tools:attention_read_receipt')
  await expect.poll(async () => (await authRequest(page, `/api/v1/sessions/get?session_id=${sent.session_id}`)).session?.status, {
    message: 'inventory turn completed before the next browser input',
  }).toBe('idle')
  return { tools, note: match![2] === 'yes', reply, readStatus: match![3], readReason: match![4] }
}

export function expectedTools(missing: readonly Group[] = [], level: Level = 'marked', publicSurface = true) {
  const names = ATTENTION.filter((name) => {
    const group: Group = READS.includes(name)
      ? 'reads'
      : ACTIONS.includes(name)
        ? 'ui_actions'
        : name === 'attention_context_set' ? 'context_control' : 'visual_capture'
    return !missing.includes(group) && (level !== 'all_strict' || ['ui_action_confirm', 'ui_action_select', 'ui_action_capture_visual'].includes(name))
  })
  return [...names.map(name => `wippy.agent.tools:${name}`), ...(publicSurface ? [ASKS] : [])].sort()
}

export async function notices(page: Page, sessionId: string) {
  return (await sessionMessages(page, sessionId))
    .filter(row => row.metadata?.system_action === 'attention_availability')
    .map(({ message_id, session_id, type, data, metadata }) => ({ message_id, session_id, type, data, metadata }))
}

export async function expectNotices(page: Page, sessionId: string, vectors: readonly (readonly Group[])[]) {
  const rows = await notices(page, sessionId)
  expect(rows).toHaveLength(vectors.length)
  expect(new Set(rows.map(row => row.message_id)).size).toBe(rows.length)
  for (const [index, row] of rows.entries()) {
    const payload = JSON.parse(row.data)
    expect(row.type).toBe('system')
    expect(Object.keys(payload).sort()).toEqual(['reasons', 'state', 'unavailable_groups'])
    expect(payload.unavailable_groups).toEqual(vectors[index])
    expect(payload.state).toBe(vectors[index].length === 4 ? 'unavailable' : vectors[index].length ? 'partial' : 'available')
    expect(Object.keys(payload.reasons).sort()).toEqual([...vectors[index]].sort())
    expect(row.data).not.toContain(NOTE)
  }
  const host = await getHostRealm(page)
  const rendered = host.locator(NOTICE)
  if (cell === 'host72' || cell === 'host73') {
    // Contract section 12: these Hosts deliberately lack the FR-026 renderer.
    await expect(rendered).toHaveCount(0)
    return rows
  }
  await expect(rendered).toHaveCount(rows.length)
  const labels: Record<Group, string> = {
    reads: 'reading the page',
    ui_actions: 'page actions',
    visual_capture: 'screen capture',
    context_control: 'context settings',
  }
  for (let index = 0; index < rows.length; index++) {
    const notice = host.locator(`${NOTICE}[data-message-id="${rows[index].message_id}"]`)
    await expect(notice).toHaveCount(1)
    await expect(notice).not.toHaveClass(/error/)
    const text = vectors[index].length === 4
      ? 'Attention is not available. The assistant continues without reading or using this page.'
      : vectors[index].length === 0
        ? 'Attention is available again.'
        : `Some Attention features are not available: ${vectors[index].map(group => labels[group]).join(', ')}.`
    await expect(notice).toContainText(text)
    await expect(notice).not.toContainText(NOTE)
  }
  return rows
}

export async function noPrivateRows(page: Page, sessionId: string) {
  expect(privateEventCounts.get(page) ?? 0, 'private tool events on the Session topic').toBe(0)
  const rows = await sessionMessages(page, sessionId)
  expect(rows.filter(row => row.type === 'private_function')).toEqual([])
  expect(rows.filter(row => row.metadata?.registry_id?.startsWith('wippy.agent.tools:attention_')
    || row.metadata?.registry_id?.startsWith('wippy.agent.tools:ui_action_'))).toEqual([])
  for (const frame of page.frames())
    await expect(frame.locator(CARD)).toHaveCount(0)
  return rows
}

export async function prepareConfirm(page: Page, level: Level = 'marked', phrase = 'attention wait confirm', runtimeConfig: boolean | 'mounted' = false) {
  const started = await boot(page, level, undefined, runtimeConfig)
  if (phrase !== 'asks user tool') {
    await enablePointingContext(page)
    await started.fixture.leftTarget.hover()
  }
  const sent = await sendChatMessage(page, started.composer, phrase)
  const overlay = phrase === 'asks user tool'
    ? await mountOwnConsent(page, sent.session_id)
    : await findVisible(page, root => root.locator(OVERLAY), 'Attention consent UI')
  await noPrivateRows(page, sent.session_id)
  return { ...started, sent, overlay }
}

/** The public fixture's UI, backed by its owner-checked consent endpoint. */
export async function mountOwnConsent(page: Page, sessionId: string): Promise<Locator> {
  let callId: string | undefined
  await expect.poll(async () => {
    const state = await authRequest(page, `/api/v1/attention-e2e/sessions/${sessionId}/consent`)
    callId = state.call_id
    return state.pending === true && typeof callId === 'string'
  }, { message: 'public tool is waiting for its own consent UI' }).toBe(true)
  const host = await getHostRealm(page)
  await host.evaluate(({ sessionId, callId }) => {
    const dialog = document.createElement('dialog')
    dialog.dataset.testid = 'a5-own-consent'
    dialog.setAttribute('aria-labelledby', 'a5-own-consent-title')
    dialog.style.font = 'inherit'
    dialog.style.colorScheme = 'light dark'
    dialog.style.maxInlineSize = 'calc(100vw - 2rem)'
    const heading = document.createElement('h2')
    heading.id = 'a5-own-consent-title'
    heading.textContent = 'Fixture consent'
    const question = document.createElement('p')
    question.textContent = 'Run the fixture action?'
    const accept = document.createElement('button')
    accept.textContent = 'Confirm fixture action'
    accept.type = 'button'
    // Hide presentation when the chat panel is hidden; leave the tool waiting.
    const observer = new MutationObserver(() => {
      const composer = document.querySelector<HTMLElement>('textarea.chat-input__textarea')
      const visible = Boolean(composer && getComputedStyle(composer).visibility === 'visible'
        && [...composer.getClientRects()].some(rect => rect.width > 0 && rect.height > 0))
      if (visible && !dialog.open)
        dialog.showModal()
      else if (!visible && dialog.open)
        dialog.close()
    })
    accept.addEventListener('click', async () => {
      accept.disabled = true
      const token = JSON.parse(localStorage.getItem('@wippy_token_info') ?? 'null')?.token
      const response = await fetch(`/api/v1/attention-e2e/sessions/${sessionId}/consent?call_id=${encodeURIComponent(callId!)}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        dialog.dataset.error = 'consent-not-recorded'
        return
      }
      observer.disconnect()
      dialog.close()
      dialog.remove()
    })
    dialog.append(heading, question, accept)
    document.body.append(dialog)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true })
    dialog.showModal()
  }, { sessionId, callId })
  return host.locator(OWN_CONSENT)
}

export async function completeConsent(page: Page) {
  const host = await getHostRealm(page)
  if (await host.locator(OWN_CONSENT).isVisible())
    await host.getByRole('button', { name: 'Confirm fixture action', exact: true }).click()
  else
    await (await findVisibleRole(page, 'button', 'Yes, that’s it')).click()
}

export async function hideChat(page: Page) {
  if (mountedChatPages.has(page)) {
    const host = await getHostRealm(page)
    const before = await host.locator('textarea.chat-input__textarea').count()
    const proxy = await proxyRealm(page)
    await proxy.evaluate(async () => (await (window as any).getWippyApi()).host.layout.collapsePanel('attention-chat'))
    await expect(host.locator('textarea.chat-input__textarea')).toHaveCount(before)
    await expect(host.locator('textarea.chat-input__textarea')).toBeHidden()
    return
  }
  const close = await findVisible(page, root => root.locator('.panel-header').filter({ has: root.getByRole('heading', { name: 'Chat', exact: true }) }).getByRole('button').last(), 'chat panel close control')
  // The consent dialog occupies the top layer. Invoke the panel control's
  // own handler so its visibility update is tested without closing consent.
  await close.dispatchEvent('click')
  await expect.poll(async () => {
    let visible = 0
    for (const frame of page.frames())
      visible += await frame.locator('textarea.chat-input__textarea:visible').count()
    return visible
  }).toBe(0)
}

export async function showChat(page: Page) {
  if (mountedChatPages.has(page)) {
    const proxy = await proxyRealm(page)
    await proxy.evaluate(async () => (await (window as any).getWippyApi()).host.layout.expandPanel('attention-chat'))
    return findVisible(page, root => root.locator('textarea.chat-input__textarea'), 'shown mounted chat composer')
  }
  const reveal = await findVisible(page, root => root.locator('.right-flap-container button'), 'chat panel reveal control')
  await reveal.locator('..').hover()
  await reveal.click()
  return findVisible(page, root => root.locator('textarea.chat-input__textarea'), 'shown chat composer')
}

/** Send on the submitting Host connection, never through an unauthenticated socket. */
export async function socketSend(page: Page, value: Record<string, unknown>) {
  const delivered = []
  for (const frame of page.frames()) {
    delivered.push(await frame.evaluate((value) => {
      const sockets: WebSocket[] = (window as any).__wippyAttentionE2ESockets ?? []
      const socket = [...sockets].reverse().find(item => item.readyState === WebSocket.OPEN && new URL(item.url).pathname === '/api/v1/ws/join')
      if (!socket)
        return 0
      socket.send(JSON.stringify(value))
      return 1
    }, value))
  }
  expect(delivered.reduce((sum, n) => sum + n, 0), 'exactly one Host Session socket').toBe(1)
}

export async function authRequest(page: Page, path: string, data?: unknown) {
  const realm = await proxyRealm(page)
  return realm.evaluate(async ({ path, data }) => {
    const api = await (window as any).getWippyApi()
    const response = data === undefined ? await api.api.get(path) : await api.api.post(path, data)
    return response.data
  }, { path, data })
}

export async function driverInvocations(page: Page, sessionId: string, token: string) {
  const result = await authRequest(page, `/api/v1/attention-e2e/sessions/${sessionId}/driver-calls?token=${encodeURIComponent(token)}`)
  expect(result.success, 'coordinator installed the rollback driver recorder and readback fixture').toBe(true)
  expect(Number.isSafeInteger(result.invocations)).toBe(true)
  expect(result.invocations).toBeGreaterThanOrEqual(0)
  return result.invocations as number
}

export interface WarnSnapshot { total: number, session: number }
export async function warnSnapshot(sessionId = '', page?: Page): Promise<WarnSnapshot> {
  if (page) await flushAvailabilityLog(page, sessionId)
  const file = process.env.WIPPY_LOG_FILE
  if (!file || !isAbsolute(file))
    throw new Error('WIPPY_LOG_FILE must name the running cell log with an absolute path')
  // Never attach or print log lines. Only identifiers and counts leave this helper.
  const lines = (await readFile(file, 'utf8')).split(/\r?\n/).filter(line => /\bwarn\b/i.test(line) && line.includes('Attention availability changed.'))
  return { total: lines.length, session: lines.filter(line => line.includes(sessionId)).length }
}

export async function flushAvailabilityLog(page: Page, sessionId: string) {
  await expect.poll(async () => (await authRequest(page, `/api/v1/sessions/get?session_id=${sessionId}`)).session?.status, {
    message: 'the Session finished the turn before the ordered log marker',
  }).toBe('idle')
  // The completed turn precedes this endpoint's marker in the runtime log sink.
  // Seeing the marker in the file establishes that earlier log writes arrived.
  const result = await authRequest(page, `/api/v1/attention-e2e/sessions/${sessionId}/log-barrier`, {})
  expect(result.success, 'the owner-checked fixture log barrier succeeded').toBe(true)
  expect(result.marker).toMatch(/^attention-e2e-log-barrier:[0-9a-f-]{36}$/)
  const file = process.env.WIPPY_LOG_FILE
  if (!file || !isAbsolute(file))
    throw new Error('WIPPY_LOG_FILE must name the running cell log with an absolute path')
  await expect.poll(async () => (await readFile(file, 'utf8')).includes(result.marker), {
    message: 'the ordered fixture marker reached WIPPY_LOG_FILE before counting WARNs',
  }).toBe(true)
}

export async function expectWarnChange(page: Page, before: WarnSnapshot, sessionId: string, changed: boolean) {
  // The FR-017 limiter keeps its state in each Session process, so a session's
  // own first change of a key is never suppressed: a change adds exactly one
  // WARN for this session (FR-026). The runtime writes the log file after the
  // turn, so wait for the line instead of reading once.
  if (changed) {
    await expect.poll(async () => (await warnSnapshot(sessionId)).session, {
      message: 'exactly one new WARN for this session reached the log',
    }).toBe(before.session + 1)
  }
  await flushAvailabilityLog(page, sessionId)
  const after = await warnSnapshot(sessionId)
  expect(after.session, 'WARN lines of this session').toBe(before.session + (changed ? 1 : 0))
  expect(after.total - before.total).toBeGreaterThanOrEqual(changed ? 1 : 0)
}

/**
 * The server side of a routed socket is a browser WebSocket, which may close
 * only with 1000 or 3000-4999. Any other code throws and leaves the server
 * connection open, so the gateway never sees the loss.
 */
function clientCloseCode(code: number | undefined) {
  return code === 1000 || (code !== undefined && code >= 3000 && code <= 4999) ? code : 1000
}

export async function holdReads(page: Page, holdInspection = true) {
  const pending: Array<() => void> = []
  const requests: CapturedUiActionRequestEnvelope[] = []
  const connections = new Map<WebSocketRoute, WebSocketRoute>()
  let held = false
  await page.routeWebSocket('**/api/v1/ws/join*', (socket) => {
    const server = socket.connectToServer()
    connections.set(socket, server)
    socket.onClose((code, reason) => {
      connections.delete(socket)
      server.close({ code: clientCloseCode(code), reason })
    })
    server.onClose((code, reason) => {
      connections.delete(socket)
      socket.close({ code, reason })
    })
    server.onMessage((message) => {
      const text = typeof message === 'string' ? message : message.toString()
      let packet
      try {
        packet = JSON.parse(text)
      }
      catch {
        socket.send(message)
        return
      }
      if (holdInspection && packet.topic?.startsWith('session_ui_action_request') && packet.data?.mode === 'inspect' && packet.data?.message_type === 'request') {
        held = true
        requests.push(packet)
        pending.push(() => socket.send(message))
      }
      else {
        socket.send(message)
      }
    })
  })
  return {
    wait: () => expect.poll(() => held, { intervals: [10, 25, 50], message: 'real inspection request is pending' }).toBe(true),
    requests,
    pause: () => { holdInspection = true },
    release: () => { for (const send of pending.splice(0)) send() },
    drop: () => {
      expect(connections.size, 'submitting Host has a live proxied socket').toBeGreaterThan(0)
      for (const [socket, server] of connections) {
        socket.close({ code: 1011, reason: 'E2E connection loss' })
        server.close({ code: 4000, reason: 'E2E connection loss' })
      }
      connections.clear()
    },
  }
}

export interface AvailabilityState {
  schema: 'attention-availability-e2e.v1'
  baseUrl: string
  browser: string
  sessionId: string
  notices: PersistedMessage[]
  warn: WarnSnapshot
  uncertainSessionId?: string
}
export function stateFile(info: TestInfo) {
  const prefix = process.env.ATTENTION_AVAILABILITY_STATE_FILE
  if (!prefix || !isAbsolute(prefix))
    throw new Error('ATTENTION_AVAILABILITY_STATE_FILE must be an absolute path prefix')
  return `${prefix}.${info.project.name}.json`
}
export async function saveState(info: TestInfo, value: Omit<AvailabilityState, 'schema' | 'baseUrl' | 'browser'>) {
  await writeFile(stateFile(info), `${JSON.stringify({ ...value, schema: 'attention-availability-e2e.v1', baseUrl: info.project.use.baseURL, browser: info.project.name }, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
}
export async function loadState(info: TestInfo): Promise<AvailabilityState> {
  const value = JSON.parse(await readFile(stateFile(info), 'utf8')) as AvailabilityState
  expect(value.schema).toBe('attention-availability-e2e.v1')
  expect(value.browser).toBe(info.project.name)
  expect(value.baseUrl).toBe(info.project.use.baseURL)
  return value
}
