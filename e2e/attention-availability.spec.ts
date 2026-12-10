import type { Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { assertLockedVendor } from './check-vendor.cjs'
import {
  attentionSocketDiagnostics,
  capturedApprovalSurfaceCommands,
  capturedIncomingPackets,
  capturedUiActionRequests,
  capturedWireMessages,
  findVisible,
  findVisibleRole,
  findVisibleTestId,
  installAttentionWireTap,
  openPersistedSession,
  sendChatMessage,
  sendRawSessionMessage,
  sessionMessages,
  sessionTurnMessages,
  startDeterministicAttentionChat,
  terminalResultsForAction,
  waitForAssistantReply,
  waitForPersistedMessage,
  waitForReadReport,
  waitForUiActionRequest,
  waitForUiActionResult,
} from './helpers/attention'
import {
  ACTIONS,
  ASKS,
  ATTENTION,
  authRequest,
  boot,
  CARD,
  cell,
  completeConsent,
  expectedTools,
  expectNotices,
  expectWarnChange,
  GROUPS,
  hiddenInventory,
  hideChat,
  holdReads,
  inventory,
  inventoryResult,
  mountOwnConsent,
  noPrivateRows,
  NOTE,
  notices,
  OFF,
  ON,
  OVERLAY,
  prepareConfirm,
  setAttention,
  showChat,
  socketSend,
  warnSnapshot,
} from './helpers/attention-availability'
import { expect, test } from './helpers/attention-capture'
import { openAttentionParent } from './helpers/attention-parent'
import { allowAttentionConnectionLoss } from './helpers/capture'
import { allowIsolatedWorkflowPage } from './helpers/isolated-workflow-page'
import { getHostRealm } from './helpers/login'
import { expectNoPrivateInFrames, expectNoPrivateValues, liveReplyText, subscribePrivateObserver, watchPrivateFrames } from './helpers/private-observer'
import { sessionCapabilities } from './helpers/tool-approval'

test.beforeAll(() => {
  if (cell === 'agent-old')
    assertLockedVendor('agent')
  if (cell === 'session074')
    assertLockedVendor('session')
})

function currentHost() {
  test.skip(cell !== 'current', `${cell}: this mutation scenario runs in current; boot-time and compatibility expectations have separate tests`)
}

async function confirm(page: Page) {
  await completeConsent(page)
}

async function waitForApprovalReply(page: Page, sent: { session_id: string, persistedMessageId: string }, decision: 'approve' | 'deny') {
  if (decision === 'deny') {
    // The card's Deny is a stop denial (`then: 'stop'`): the Session ends the turn
    // and runs no further model step, so the turn has no final reply.
    await expect.poll(async () => (await authRequest(page, `/api/v1/sessions/get?session_id=${sent.session_id}`)).session?.status, {
      message: 'the stop denial ended the turn and the session is idle',
    }).toBe('idle')
    // Hosts 1.0.72 and 1.0.73 render the decided row without `data-decision`; they show its text.
    await expect(await findVisible(page, root => cell === 'current'
      ? root.locator('.chat-approval-decided[data-decision="denied"]')
      : root.locator('.chat-approval-decided').filter({ hasText: /Denied|Not run/ }), 'denied public tool row')).toBeVisible()
    const replies = sessionTurnMessages(await sessionMessages(page, sent.session_id), sent.persistedMessageId)
      .filter(row => typeof row.data === 'string' && row.data !== '')
    expect(replies.map(row => row.data), 'a stop denial adds no assistant reply after the call').toEqual([])
    return
  }
  const reply = await waitForAssistantReply(page, sent.session_id, sent.persistedMessageId, row => /^Done: delete_record rec-1-\S+ ran\.$/.test(row.data))
  await expect.poll(async () => (await authRequest(page, `/api/v1/sessions/get?session_id=${sent.session_id}`)).session?.status, {
    message: 'the approval fixture has stored its final non-empty reply and the session is idle',
  }).toBe('idle')
  await expect(await findVisible(page, root => root.getByText(reply.data, { exact: true }), 'final approval fixture reply')).toBeVisible()
}

const MODEL_INSTRUCTIONS = [
  'Do not call it again',
  'Follow the user\'s feedback',
  'Continue with the other tools.',
  'This tool cannot run here.',
  'Do not continue the task.',
  NOTE,
]

async function expectNoModelInstructions(page: Page, sessionId: string, frames: string[], liveReply = true) {
  const events = frames.flatMap((text) => {
    try {
      return [JSON.parse(text)]
    }
    catch { return [] } // Non-JSON frames are still checked in full below.
  })
  const content = events.flatMap(event => event.data?.type === 'content' && typeof event.data.content === 'string' ? [event.data.content] : []).join('')
  if (liveReply)
    expect(content, 'the full-frame recorder received live assistant content').not.toBe('')
  else
    expect(events.some(event => event.data?.type === 'tool_approval'), 'the full-frame recorder received the public approval event').toBe(true)
  // Full frames cover event metadata; joined chunks cover split instructions.
  // REST rows include metadata and survive the page reload.
  expectNoPrivateValues([...frames, content, await sessionMessages(page, sessionId)], MODEL_INSTRUCTIONS)
  await expectNoPrivateInFrames(page, MODEL_INSTRUCTIONS)
}

test.afterEach(async ({ context }, info) => {
  if (info.status === info.expectedStatus)
    return
  const evidence = []
  for (const page of context.pages()) {
    const wire = await capturedWireMessages(page)
    const incoming = await capturedIncomingPackets(page)
    const sessionIds = [...new Set([...wire.map(row => row.session_id), ...incoming.map(row => row.session_id)].filter((id): id is string => Boolean(id)))]
    const histories = []
    for (const sessionId of sessionIds) {
      const rows = await sessionMessages(page, sessionId)
      histories.push({ sessionId, rows: rows.map(row => ({ message_id: row.message_id, type: row.type, data: row.type === 'assistant' || row.type === 'system' ? row.data : undefined })) })
    }
    evidence.push({ incoming, sockets: await attentionSocketDiagnostics(page), actions: await capturedUiActionRequests(page), results: wire.filter(row => row.type === 'session_ui_action_result'), histories })
  }
  await info.attach('availability-failure-wire', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' })
})

test('S7.1 inventories the declared runtime cell', async ({ page }) => {
  test.skip(cell.startsWith('upgrade-'), 'upgrade cells run only their seed or verify phase')
  const { composer } = await boot(page)
  const caps = await sessionCapabilities(page)
  const value = await inventory(page, composer)
  if (cell === 'session074') {
    expect((caps.attention as any)?.availability).toBeUndefined()
    expect(value.note).toBe(false)
    expect(value.tools).toEqual(expectedTools())
    expect(await notices(page, value.sent.session_id)).toHaveLength(0)
    return
  }
  expect((caps.attention as any)?.availability).toBeGreaterThanOrEqual(1)
  const missing = ['default', 'off', 'host72', 'host73'].includes(cell) ? GROUPS : []
  expect(value.tools).toEqual(expectedTools(missing))
  expect(value.note).toBe(missing.length > 0)
  await expectNotices(page, value.sent.session_id, missing.length ? [GROUPS] : [])
})

for (const level of ['marked', 'all', 'all_strict'] as const) {
  for (const phrase of ['attention wait confirm', 'asks user tool']) {
    test(`S5.1 ${level}: ${phrase} asks in its own UI without a card or grant`, async ({ page }) => {
      currentHost()
      const { sent } = await prepareConfirm(page, level, phrase)
      await confirm(page)
      const result = await inventoryResult(page, sent)
      expect(result.tools).toEqual(expectedTools([], level))
      expect(result.note).toBe(false)
      const state = await authRequest(page, `/api/v1/sessions/get?session_id=${sent.session_id}`)
      expect(state.session?.activity).toBeFalsy()
      for (const frame of page.frames()) {
        await expect(frame.locator(CARD)).toHaveCount(0)
        await expect(frame.locator('.chat-approval-grants')).toHaveCount(0)
      }
    })
  }
}

test('S5.2 strict private consent remains offered and has no configuration error', async ({ page }) => {
  currentHost()
  const { sent } = await prepareConfirm(page, 'all_strict')
  await confirm(page)
  expect((await inventoryResult(page, sent)).tools).toContain('wippy.agent.tools:ui_action_confirm')
  await noPrivateRows(page, sent.session_id)
  const { readFile } = await import('node:fs/promises')
  const errors = (await readFile(process.env.WIPPY_LOG_FILE!, 'utf8')).split(/\r?\n/).filter(line => /\berror\b/i.test(line) && line.includes(sent.session_id) && line.includes('wippy.agent.tools:ui_action_confirm'))
  expect(errors.length, 'configuration errors for the strict consent action').toBe(0)
})

test('S5.1 public tool consent still works when Attention is off', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'all_strict', undefined, true)
  await setAttention(page, OFF)
  const sent = await sendChatMessage(page, composer, 'asks user tool')
  await expect(await mountOwnConsent(page, sent.session_id)).toBeVisible()
  await completeConsent(page)
  const result = await inventoryResult(page, sent)
  expect(result.tools).toEqual([ASKS])
  expect(result.note).toBe(true)
  await noPrivateRows(page, sent.session_id)
  await expectNotices(page, sent.session_id, [GROUPS])
})

test('S5.3 no mounted approval surface hides a public tool_asks_user tool', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page)
  const first = await inventory(page, composer)
  await socketSend(page, { type: 'session_command', session_id: first.sent.session_id, request_id: crypto.randomUUID(), data: { command: 'tool_approval_surface', enabled: false } })
  const next = await sendRawSessionMessage(page, first.sent.session_id, 'attention inventory', undefined, { runtimeContext: first.sent.data.runtime_context })
  expect(next.reply.success).toBe(true)
  const result = await inventoryResult(page, { session_id: first.sent.session_id, persistedMessageId: next.persistedMessageId! })
  expect(result.tools).not.toContain(ASKS)
  for (const frame of page.frames()) await expect(frame.locator(CARD)).toHaveCount(0)
})

for (const name of ATTENTION) {
  test(`S6.1 ${name} runs once without a native card and stays private in history`, async ({ page }) => {
    currentHost()
    const { composer, fixture } = await boot(page)
    if (name.startsWith('ui_action_') && name !== 'ui_action_select') {
      const { enablePointingContext } = await import('./helpers/attention')
      await enablePointingContext(page)
      await fixture.leftTarget.hover()
    }
    const sent = await sendChatMessage(page, composer, `attention call ${name}`)
    if (ACTIONS.includes(name) || name === 'ui_action_capture_visual') {
      await waitForUiActionRequest(page, sent.session_id, name.slice('ui_action_'.length))
      if (name === 'ui_action_confirm')
        await confirm(page)
      else if (name === 'ui_action_highlight')
        await (await findVisibleRole(page, 'button', 'Done')).click()
      else await (await findVisibleRole(page, 'button', /Cancel|Don’t use|Don't use/)).click()
    }
    await inventoryResult(page, sent)
    await noPrivateRows(page, sent.session_id)
    const requests = (await capturedUiActionRequests(page)).filter(item => item.data.session_id === sent.session_id && item.data.message_type === 'request')
    // Context control runs in Session; every browser-served probe sends one request.
    expect(requests).toHaveLength(name === 'attention_context_set' ? 0 : ['attention_find_css', 'attention_get_node', 'attention_get_geometry'].includes(name) ? 2 : 1)
  })
}

for (const level of ['marked', 'all'] as const) {
  test(`S6.2 ${level} offers all fourteen Attention tools without cards`, async ({ page }) => {
    currentHost()
    const { composer } = await boot(page, level)
    const result = await inventory(page, composer)
    expect(result.tools).toEqual(expectedTools())
    expect(result.note).toBe(false)
    await noPrivateRows(page, result.sent.session_id)
  })
}

test('S6.3 all_strict offers only the three consent actions', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'all_strict')
  const result = await inventory(page, composer)
  expect(result.tools).toEqual(expectedTools([], 'all_strict'))
  expect(result.note).toBe(false)
  await expectNotices(page, result.sent.session_id, [])
})

test('S7.2 between-turn config off adds exactly one notice and a bounded WARN', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, true)
  await setAttention(page, ON)
  const first = await inventory(page, composer)
  const before = await warnSnapshot(first.sent.session_id, page)
  await setAttention(page, OFF)
  expect(await notices(page, first.sent.session_id)).toHaveLength(0)
  const next = await inventory(page, composer)
  expect(next.tools).toEqual([ASKS])
  expect(next.note).toBe(true)
  await expectNotices(page, first.sent.session_id, [GROUPS])
  await expectWarnChange(page, before, first.sent.session_id, true)
})

test('S7.3 repeated off turns and a page reconnect do not repeat notices', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, true)
  await setAttention(page, OFF)
  const first = await inventory(page, composer)
  const rows = await expectNotices(page, first.sent.session_id, [GROUPS])
  const before = await warnSnapshot(first.sent.session_id, page)
  for (let turn = 0; turn < 3; turn++) expect((await inventory(page, composer)).note).toBe(true)
  await page.reload()
  const reopened = await openPersistedSession(page, first.sent.session_id)
  await setAttention(page, OFF)
  expect((await inventory(page, reopened)).tools).toEqual([ASKS])
  expect(await expectNotices(page, first.sent.session_id, [GROUPS])).toEqual(rows)
  // This proves notice deduplication and no emitted WARN after the flush barrier.
  // The shared limiter can suppress duplicate log attempts, so it cannot prove their absence.
  await expectWarnChange(page, before, first.sent.session_id, false)
})

test('S7.4 the next on turn restores tools and announces recovery once', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, true)
  await setAttention(page, OFF)
  const first = await inventory(page, composer)
  await setAttention(page, ON)
  const next = await inventory(page, composer)
  expect(next.tools).toEqual(expectedTools())
  expect(next.note).toBe(false)
  await expectNotices(page, first.sent.session_id, [GROUPS, []])
})

test('S7.5 capture off removes only capture and names the missing group', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, true)
  await setAttention(page, { ...ON, visualCapture: { enabled: false } })
  const result = await inventory(page, composer)
  expect(result.tools).toEqual(expectedTools(['visual_capture']))
  expect(result.note).toBe(true)
  await expectNotices(page, result.sent.session_id, [['visual_capture']])
})

test('S7.6 hiding during confirm retains the turn snapshot and waiting action', async ({ page }) => {
  currentHost()
  const { sent, overlay } = await prepareConfirm(page, 'marked', 'attention wait confirm', 'mounted')
  const action = await waitForUiActionRequest(page, sent.session_id, 'confirm')
  const checkpoints: unknown[] = []
  const snapshot = async (stage: string) => checkpoints.push({
    stage,
    at: new Date().toISOString(),
    host: await (await getHostRealm(page)).evaluate(() => ({
      mountedComposers: document.querySelectorAll('textarea.chat-input__textarea').length,
      visibleComposers: [...document.querySelectorAll('textarea.chat-input__textarea')].filter(element => element.getClientRects().length > 0).length,
      sessions: [...((window as any)[Symbol.for('@wippy-fe/attention/ui-action-sessions/v1')]?.entries?.values() ?? [])].map((entry: any) => ({ sessionId: entry.sessionId, visible: entry.visible })),
    })),
    sockets: await attentionSocketDiagnostics(page),
    terminalResults: await terminalResultsForAction(page, action.data.action_id),
    incoming: (await capturedIncomingPackets(page)).filter(row => row.topic.startsWith(`session:${sent.session_id}`)),
    history: sessionTurnMessages(await sessionMessages(page, sent.session_id), sent.persistedMessageId),
  })
  try {
    await snapshot('waiting-visible')
    await hideChat(page)
    await expect(overlay).toBeHidden()
    await snapshot('hidden-mounted')
    expect(await notices(page, sent.session_id)).toHaveLength(0)
    await showChat(page)
    await snapshot('shown-again')
    await expect(overlay).toBeVisible()
    expect((await capturedUiActionRequests(page)).filter(row => row.data.action_id === action.data.action_id && row.data.message_type === 'request')).toHaveLength(1)
    await confirm(page)
    expect((await inventoryResult(page, sent)).tools).toEqual(expectedTools())
    await expectNotices(page, sent.session_id, [])
  }
  finally {
    await snapshot('final')
    await test.info().attach('s7-6-consent-wire', {
      body: JSON.stringify({ sessionId: sent.session_id, userMessageId: sent.persistedMessageId, action: action.data, checkpoints }, null, 2),
      contentType: 'application/json',
    })
  }
})

test('S7.7 attachment switch and attention_context_set(false) leave reads available', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page)
  const result = await inventory(page, composer, 'attention call attention_context_set')
  expect(result.tools).toEqual(expectedTools())
  const next = await inventory(page, composer)
  expect(next.sent.data.context_attachments).toBeUndefined()
  expect(next.sent.data.context_attachments_ref).toBeUndefined()
  expect(next.tools).toEqual(expectedTools())
  await expectNotices(page, next.sent.session_id, [])
})

/**
 * The Session's log lines for the UI action results of one session, as "accepted <status>"
 * or "ignored <status>". Since Session `e44e5f73` an answer to an action that already ended
 * (settled early, or expired) is logged as ignored.
 */
async function uiActionResultLog(sessionId: string) {
  const { readFile } = await import('node:fs/promises')
  return (await readFile(process.env.WIPPY_LOG_FILE!, 'utf8')).split(/\r?\n/).flatMap((line) => {
    const match = /\tUI action result (accepted|ignored: the action already ended)\t(\{.*\})\s*$/.exec(line)
    if (!match)
      return []
    const fields = JSON.parse(match[2]) as { session_id?: string, status?: string }
    return fields.session_id === sessionId ? [`${match[1] === 'accepted' ? 'accepted' : 'ignored'} ${fields.status}`] : []
  })
}

const SELECTED = 'Attachments; pointing context selected'
const waitingReadSwitches = [
  { change: 'stopping automatic context', before: [], item: 'Stop automatically attaching pointing context', after: 'Attachments' },
  { change: 'starting automatic context', before: ['Stop automatically attaching pointing context'], item: 'Automatically attach pointing context', after: SELECTED },
  { change: 'the one-send opt-out', before: [], item: 'Skip pointing context once', after: 'Attachments' },
] as const

for (const { change, before, item, after } of waitingReadSwitches) {
  test(`FR-030 ${change} keeps a waiting read pending and offered`, async ({ page }) => {
    currentHost()
    const gate = await holdReads(page)
    const { composer, fixture } = await boot(page)
    const { enablePointingContext } = await import('./helpers/attention')
    await enablePointingContext(page)
    const attachments = await findVisibleRole(page, 'button', /^Attachments/)
    for (const label of before) {
      await attachments.click()
      await (await findVisibleRole(page, 'menuitem', label)).click()
    }
    await expect(attachments).toHaveAttribute('aria-label', before.length ? 'Attachments' : SELECTED)
    await fixture.leftTarget.hover()
    const sent = await sendChatMessage(page, composer, 'attention two step')
    await gate.wait()
    const action = gate.requests[0]
    // The Session ends a read at its `expires_at`, 2 seconds after it sends it,
    // so the switch and the release happen at once, with no other work between.
    // The composer label changes only after the Session confirms the switch.
    await attachments.click()
    await (await findVisibleRole(page, 'menuitem', item)).click()
    await expect(attachments).toHaveAttribute('aria-label', after)
    gate.release()
    const completed = await waitForUiActionResult(page, sent.session_id, 'inspected')
    expect(completed.data.in_reply_to_action_id).toBe(action.data.action_id)
    expect(completed.data).toHaveProperty('inspection')
    expect(await terminalResultsForAction(page, action.data.action_id)).toHaveLength(1)
    const result = await inventoryResult(page, sent)
    // The Session took the answer while the read still waited: the switch did not end it,
    // and it did not expire. An answer to a read that ended early or expired is logged as
    // ignored (Session `e44e5f73`).
    await expect.poll(() => uiActionResultLog(sent.session_id), { message: 'one accepted inspected result in the Session log' }).toEqual(['accepted inspected'])
    expect(result.tools).toEqual(expectedTools())
    expect(result.note).toBe(false)
    await expectNotices(page, sent.session_id, [])
    await noPrivateRows(page, sent.session_id)
  })
}

for (const value of ['default', 'off'] as const) {
  test(`S7.8 ${value} configuration refuses new and already pending reads`, async ({ page }) => {
    currentHost()
    const gate = await holdReads(page)
    const { composer } = await boot(page, 'marked', undefined, true)
    await setAttention(page, ON)
    const sent = await sendChatMessage(page, composer, 'attention two step')
    await gate.wait()
    const deadline = Date.parse(gate.requests[0].data.expires_at)
    expect(Number.isFinite(deadline), 'the held read has a valid expires_at').toBe(true)
    try {
      expect(Date.now(), 'inconclusive: the held read expired before the config switch started').toBeLessThan(deadline)
      await setAttention(page, value === 'default' ? {} : OFF)
      expect(Date.now(), 'inconclusive: configuration loss was not confirmed before the held read expired').toBeLessThan(deadline)
      const next = await inventoryResult(page, sent, deadline)
      expect(next.readStatus, 'configuration loss ended the held read, rather than normal expiry').toBe('unavailable')
      expect(next.readReason).toBe('config_off')
      expect(next.tools).toEqual([ASKS])
      expect(next.note).toBe(true)
    }
    finally { gate.release() }
    await noPrivateRows(page, sent.session_id)
    await expectNotices(page, sent.session_id, [GROUPS])
  })
}

test('S7.9 first off turn announces once and WARN names the configuration fix', async ({ page }) => {
  test.skip(!['default', 'off'].includes(cell), `${cell}: requires a cell that boots with Attention off`)
  const { composer } = await boot(page)
  const first = await inventory(page, composer)
  expect(first.tools).toEqual([ASKS])
  await expectNotices(page, first.sent.session_id, [GROUPS])
  // Read only classification counts; assertion output never contains a log line.
  // The WARN must belong to this session, and the runtime writes the log after the turn.
  const { readFile } = await import('node:fs/promises')
  await expect.poll(async () => {
    const lines = (await readFile(process.env.WIPPY_LOG_FILE!, 'utf8')).split(/\r?\n/)
    return lines.filter(line => /warn/i.test(line) && line.includes(first.sent.session_id)
      && line.includes('Set enabled: true in the app\'s attention configuration, or remove the Attention trait from the agent.')).length
  }, { message: 'exactly one WARN with the configuration fix for this session' }).toBe(1)
})

for (const loss of ['offline', 'reload', 'tab-close', 'config-off'] as const) {
  test(`S7.10 ${loss} settles waiting confirm before its timeout and ignores a late answer`, async ({ page, context }) => {
    currentHost()
    const connection = loss === 'offline' ? await holdReads(page, false) : undefined
    const { sent } = await prepareConfirm(page, 'marked', 'attention wait confirm', loss === 'config-off')
    const action = await waitForUiActionRequest(page, sent.session_id, 'confirm')
    const observer = await context.newPage()
    await installAttentionWireTap(observer)
    await observer.goto('/home/attention-tracer')
    await openPersistedSession(observer, sent.session_id)
    const start = Date.now()
    if (loss === 'offline') {
      allowAttentionConnectionLoss(page, 'forced-close')
      connection!.drop()
    }
    else if (loss === 'reload') {
      allowAttentionConnectionLoss(page, 'forced-reload')
      await page.reload()
    }
    else if (loss === 'tab-close') {
      allowAttentionConnectionLoss(page, 'forced-tab-close')
      await page.close()
    }
    else {
      await setAttention(page, OFF)
    }
    const result = await inventoryResult(observer, sent)
    // The running turn belongs to the submitting connection. Another tab's
    // consent surface cannot replace it after that connection is lost.
    expect(result.tools).toEqual(loss === 'config-off' ? [ASKS] : [])
    expect(result.note).toBe(true)
    expect(Date.now() - start).toBeLessThan(30_000)
    if (!page.isClosed()) {
      for (const frame of page.frames()) await expect(frame.locator(OVERLAY)).toBeHidden()
    }
    const before = await sessionMessages(observer, sent.session_id)
    await socketSend(loss === 'config-off' ? page : observer, { type: 'session_ui_action_result', session_id: sent.session_id, data: { in_reply_to_action_id: action.data.action_id, status: 'cancelled' } })
    const nextComposer = await openPersistedSession(observer, sent.session_id)
    // The session has automatic pointing context enabled. This new tab needs
    // its own pointer observation before it can compose an attached message.
    await (await findVisibleTestId(observer, 'attention-target-left')).hover()
    const follow = await inventory(observer, nextComposer)
    expect((await sessionMessages(observer, sent.session_id)).filter(row => row.message_id === result.reply.message_id)).toHaveLength(1)
    expect(sessionTurnMessages(before, sent.persistedMessageId).filter(row => row.data.startsWith('INVENTORY tools='))).toHaveLength(1)
    expect(follow.note).toBe(false)
    await observer.close()
  })
}

for (const loss of ['closed-connection', 'reload', 'tab-close'] as const) {
  test(`S7.10 SC-009 ${loss} settles a pending read as unavailable and ignores a late answer`, async ({ context }) => {
    currentHost()
    // The existing driver reports either the tool result or the next model
    // inventory. Exercise both probes without changing the running fixtures.
    for (const phrase of ['ATTENTION_READ cursor', 'attention two step']) {
      const source = await context.newPage()
      const gate = await holdReads(source, false)
      let composer
      if (phrase === 'ATTENTION_READ cursor') {
        ({ composer } = await boot(source))
      }
      else {
        await installAttentionWireTap(source)
        await source.goto('/home/attention-tracer')
        composer = await startDeterministicAttentionChat(source, 'app.attention_e2e:availability_marked')
      }
      const seed = await inventory(source, composer, 'attention two step')
      const normalRead = (await capturedWireMessages(source)).find(row => row.type === 'session_ui_action_result' && row.data.status === 'inspected')
      expect(normalRead, 'a real browser read result supplies the late-answer payload').toBeTruthy()
      const observer = await context.newPage()
      await installAttentionWireTap(observer)
      await observer.goto('/home/attention-tracer')
      await openPersistedSession(observer, seed.sent.session_id)
      gate.pause()
      const sent = await sendChatMessage(source, composer, phrase)
      await gate.wait()
      const action = gate.requests[0]
      const start = Date.now()
      const deadline = Date.parse(action.data.expires_at)
      expect(deadline - start, 'read is still pending before forced loss').toBeGreaterThan(0)
      let report
      let settledAt: number | undefined
      try {
        allowAttentionConnectionLoss(source, loss === 'closed-connection' ? 'forced-close' : loss === 'reload' ? 'forced-reload' : 'forced-tab-close')
        if (loss === 'closed-connection')
          gate.drop()
        else if (loss === 'reload')
          await source.reload()
        else await source.close()
        let reply
        if (phrase === 'ATTENTION_READ cursor') {
          report = await waitForReadReport(observer, sent.session_id, sent.persistedMessageId)
          settledAt = Date.now()
          expect(report.results).toHaveLength(1)
          expect(report.results[0]).toEqual({ raw: 'UI action unavailable: disconnected' })
          reply = await waitForAssistantReply(observer, sent.session_id, sent.persistedMessageId)
        }
        else {
          const result = await inventoryResult(observer, sent)
          settledAt = Date.now()
          expect(result.tools).toEqual([])
          expect(result.note).toBe(true)
          reply = result.reply
        }
        expect(settledAt! - start).toBeLessThan(30_000)
        expect(settledAt!).toBeLessThan(deadline)
        const before = await sessionMessages(observer, sent.session_id)
        const marker = phrase === 'attention two step' ? 'INVENTORY tools=' : 'ATTENTION_E2E_READ '
        expect(sessionTurnMessages(before, sent.persistedMessageId).filter(row => row.data.startsWith(marker))).toHaveLength(1)
        await socketSend(observer, { ...normalRead!, data: { ...normalRead!.data, in_reply_to_action_id: action.data.action_id } })
        const nextComposer = await openPersistedSession(observer, sent.session_id)
        const follow = await inventory(observer, nextComposer)
        const after = await sessionMessages(observer, sent.session_id)
        expect(after.filter(row => row.message_id === reply.message_id)).toEqual(before.filter(row => row.message_id === reply.message_id))
        expect(sessionTurnMessages(after, sent.persistedMessageId)).toEqual(sessionTurnMessages(before, sent.persistedMessageId))
        expect(follow.tools).toEqual(expectedTools())
        expect(follow.note).toBe(false)
        await noPrivateRows(observer, sent.session_id)
      }
      finally {
        const path = test.info().outputPath(`tmp-pending-read-${phrase === 'attention two step' ? 'inventory' : 'result'}.json`)
        await writeFile(path, JSON.stringify({ loss, phrase, sessionId: sent.session_id, userMessageId: sent.persistedMessageId, action: action.data, start, deadline, settledAt, observedAt: Date.now(), report, incoming: await capturedIncomingPackets(observer), history: await sessionMessages(observer, sent.session_id), sourceSockets: source.isClosed() ? [] : await attentionSocketDiagnostics(source) }, null, 2), 'utf8')
        await test.info().attach(`pending-read-${phrase}`, { path, contentType: 'application/json' })
        await observer.close()
        if (!source.isClosed())
          await source.close()
      }
    }
  })
}

test('E07 hidden mounted chat keeps its own consent question waiting', async ({ page }) => {
  currentHost()
  const { sent, overlay } = await prepareConfirm(page, 'marked', 'asks user tool', 'mounted')
  await hideChat(page)
  await expect(overlay).toBeHidden()
  expect(sessionTurnMessages(await sessionMessages(page, sent.session_id), sent.persistedMessageId).filter(row => row.data.startsWith('INVENTORY tools='))).toHaveLength(0)
  await showChat(page)
  await expect(overlay).toBeVisible()
  await confirm(page)
  await inventoryResult(page, sent)
})

test('E09 forced config off changes a running turn at its next model step', async ({ page }) => {
  currentHost()
  const { sent, overlay } = await prepareConfirm(page, 'marked', 'attention wait confirm', true)
  await setAttention(page, OFF)
  await expect(overlay).toBeHidden()
  const result = await inventoryResult(page, sent)
  expect(result.tools).toEqual([ASKS])
  expect(result.note).toBe(true)
  await expectNotices(page, sent.session_id, [GROUPS])
})

test('E10 first off turn uses the all-on baseline exactly once', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, true)
  await setAttention(page, OFF)
  const first = await inventory(page, composer)
  const rows = await expectNotices(page, first.sent.session_id, [GROUPS])
  await inventory(page, composer)
  expect(await expectNotices(page, first.sent.session_id, [GROUPS])).toEqual(rows)
})

test('E12 reconnect during a turn cannot restore the lost snapshot', async ({ page }) => {
  currentHost()
  const gate = await holdReads(page)
  const { composer } = await boot(page)
  const sent = await sendChatMessage(page, composer, 'attention two step')
  await gate.wait()
  allowAttentionConnectionLoss(page, 'forced-close')
  gate.drop()
  await page.reload()
  const reopened = await openPersistedSession(page, sent.session_id)
  expect((await inventoryResult(page, sent)).tools).toEqual([])
  gate.release()
  expect((await inventory(page, reopened)).tools).toEqual(expectedTools())
})

test('E13 a second tab cannot take over or union the running turn surface', async ({ page, context }) => {
  currentHost()
  const { sent, overlay } = await prepareConfirm(page)
  const second = await context.newPage()
  await installAttentionWireTap(second)
  await openAttentionParent(second)
  const secondComposer = await openPersistedSession(second, sent.session_id)
  await setAttention(second, OFF)
  await expect(overlay).toBeVisible()
  await confirm(page)
  expect((await inventoryResult(page, sent)).tools).toEqual(expectedTools())
  expect((await inventory(second, secondComposer)).tools).toEqual([ASKS])
  expect((await capturedUiActionRequests(second)).filter(item => item.data.message_type === 'request')).toHaveLength(0)
  await second.close()
})

test('E14 Q-b trusted non-browser turn has no Attention, notice or WARN transition', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page)
  const first = await inventory(page, composer)
  const before = await warnSnapshot(first.sent.session_id, page)
  const ids = new Set((await sessionMessages(page, first.sent.session_id)).map(row => row.message_id))
  expect((await authRequest(page, `/api/v1/attention-e2e/sessions/${first.sent.session_id}/internal-turn`, {})).success).toBe(true)
  const reply = await waitForPersistedMessage(page, first.sent.session_id, row => !ids.has(row.message_id) && row.type === 'assistant')
  expect(reply.data).toBe('INVENTORY tools= note=yes')
  await expectNotices(page, first.sent.session_id, [])
  await expectWarnChange(page, before, first.sent.session_id, false)
  expect((await inventory(page, composer)).tools).toEqual(expectedTools())
})

test('E15 a tool result keeps the original surface after another surface declares off', async ({ page, context }) => {
  currentHost()
  const gate = await holdReads(page)
  const { composer } = await boot(page)
  const first = await inventory(page, composer)
  const second = await context.newPage()
  await installAttentionWireTap(second)
  await openAttentionParent(second)
  await openPersistedSession(second, first.sent.session_id)
  const sent = await sendChatMessage(page, composer, 'attention two step')
  await gate.wait()
  await setAttention(second, OFF)
  gate.release()
  expect((await inventoryResult(page, sent)).tools).toEqual(expectedTools())
  await expectNotices(page, sent.session_id, [])
  await second.close()
})

test('E15 a delegation result keeps the submitting turn surface', async ({ page, context, capture }) => {
  currentHost()
  // The session is protected, so the delegation's Workflow state page runs isolated in both
  // tabs and cannot load its data (EE2-2915).
  allowIsolatedWorkflowPage(capture)
  const { composer } = await boot(page)
  const first = await inventory(page, composer)
  const second = await context.newPage()
  await installAttentionWireTap(second)
  await openAttentionParent(second)
  await openPersistedSession(second, first.sent.session_id)
  await setAttention(second, OFF)
  // Delegated tools run inside the workflow engine and do not request a Host
  // inspection. The continuation must retain this submitting tab's surface
  // even when the other tab's latest declaration is off.
  const sent = await sendChatMessage(page, composer, 'attention delegate')
  expect((await inventoryResult(page, sent)).tools).toEqual(expectedTools())
  expect((await sessionMessages(page, sent.session_id)).some(row => row.type === 'delegation')).toBe(true)
  await expectNotices(page, sent.session_id, [])
  await second.close()
})

test('E15 steering from an off second tab retains the running turn surface', async ({ page, context }) => {
  currentHost()
  const gate = await holdReads(page)
  const { composer } = await boot(page)
  const first = await inventory(page, composer)
  const second = await context.newPage()
  await installAttentionWireTap(second)
  await openAttentionParent(second)
  const secondComposer = await openPersistedSession(second, first.sent.session_id)
  await setAttention(second, OFF)
  const ids = new Set((await sessionMessages(page, first.sent.session_id)).map(row => row.message_id))
  await sendChatMessage(page, composer, 'attention two step')
  await gate.wait()
  await sendChatMessage(second, secondComposer, 'attention inventory')
  gate.release()
  const answer = await waitForPersistedMessage(page, first.sent.session_id, row => row.type === 'assistant' && !ids.has(row.message_id) && row.data.startsWith('INVENTORY tools='))
  expect(answer.data).toBe(`INVENTORY tools=${expectedTools().join(',')} note=no`)
  await expectNotices(page, first.sent.session_id, [])
  expect((await inventory(second, secondComposer)).note).toBe(true)
  await expectNotices(second, first.sent.session_id, [GROUPS])
  await second.close()
})

for (const mode of ['composer switch', 'one-send opt-out'] as const) {
  test(`S7.7 ${mode} stops automatic context without hiding reads`, async ({ page }) => {
    currentHost()
    const { composer, fixture } = await boot(page)
    const { enablePointingContext } = await import('./helpers/attention')
    await enablePointingContext(page)
    await fixture.leftTarget.hover()
    const attachments = await findVisibleRole(page, 'button', /^Attachments/)
    await attachments.click()
    const name = mode === 'composer switch' ? 'Stop automatically attaching pointing context' : 'Skip pointing context once'
    await (await findVisibleRole(page, 'menuitem', name)).click()
    const result = await inventory(page, composer)
    expect(result.sent.data.context_attachments).toBeUndefined()
    expect(result.sent.data.context_attachments_ref).toBeUndefined()
    expect(result.tools).toEqual(expectedTools())
    await expectNotices(page, result.sent.session_id, [])
  })
}

test('E17 a new hidden-chat turn keeps reads and context but removes interactive groups', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, 'mounted')
  const first = await inventory(page, composer)
  await hideChat(page)
  const ids = new Set((await sessionMessages(page, first.sent.session_id)).map(row => row.message_id))
  await hiddenInventory(page, first.sent)
  const reply = await waitForPersistedMessage(page, first.sent.session_id, row => !ids.has(row.message_id) && row.type === 'assistant')
  expect(reply.data).toBe(`INVENTORY tools=${expectedTools(['ui_actions', 'visual_capture']).join(',')} note=yes`)
  await showChat(page)
  await expectNotices(page, first.sent.session_id, [['ui_actions', 'visual_capture']])
})

test('E18 earlier Attention evidence stays in history and the current note is prompt-only', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, true)
  const read = await inventory(page, composer, 'attention two step')
  const before = await sessionMessages(page, read.sent.session_id)
  await setAttention(page, OFF)
  const next = await inventory(page, composer)
  expect(next.note).toBe(true)
  const after = await sessionMessages(page, read.sent.session_id)
  for (const row of before) expect(after.find(item => item.message_id === row.message_id)).toEqual(row)
  expect(after.some(row => row.data.includes(NOTE))).toBe(false)
})

test('E08 child relay receives no native approval events while the Host shows the card', async ({ page }) => {
  currentHost()
  const frames = watchPrivateFrames(page)
  const { composer } = await boot(page, 'marked', 'app.tool_approval_demo:agent')
  const { proxyRealm } = await import('./helpers/attention-availability')
  const child = await proxyRealm(page)
  await child.evaluate(async () => {
    const api = await (window as any).getWippyApi()
    ;(window as any).__a5ChildTypes = []
    api.on('@message', (message: any) => {
      const type = message.data?.type
      if (typeof type === 'string')
        (window as any).__a5ChildTypes.push(type)
    })
  })
  const sent = await sendChatMessage(page, composer, `approve one #a5${Date.now()}`)
  const { findVisible } = await import('./helpers/attention')
  const card = await findVisible(page, root => root.locator(CARD), 'Host approval card')
  await expect(card).toBeVisible()
  expect(await child.evaluate(() => (window as any).__a5ChildTypes.filter((value: string) => value.startsWith('tool_approval')))).toEqual([])
  const { approveWhenArmed } = await import('./helpers/tool-approval')
  await approveWhenArmed(card)
  await waitForApprovalReply(page, sent, 'approve')
  expect(await child.evaluate(() => (window as any).__a5ChildTypes.filter((value: string) => value.startsWith('tool_approval')))).toEqual([])
  await expectNoModelInstructions(page, sent.session_id, frames)
  await page.reload()
  await openPersistedSession(page, sent.session_id)
  await expectNoModelInstructions(page, sent.session_id, frames)
})

test('E11 config off during a real provider stream preserves the answer and changes the next turn', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, true)
  const sent = await sendChatMessage(page, composer, 'attention streaming')
  const { waitForAgentText } = await import('./helpers/attention')
  const partial = await waitForAgentText(page, 'ATTENTION_STREAM_STARTED.')
  await expect(partial).not.toContainText('ATTENTION_STREAM_FINISHED.')
  await setAttention(page, OFF)
  const answer = await waitForAssistantReply(page, sent.session_id, sent.persistedMessageId)
  expect(answer.data).toBe('ATTENTION_STREAM_STARTED. ATTENTION_STREAM_FINISHED.')
  await expectNotices(page, sent.session_id, [])
  expect((await inventory(page, composer)).note).toBe(true)
  await expectNotices(page, sent.session_id, [GROUPS])
})

test('SC-006 a request that needs no Attention takes the same turns with Attention unavailable as without the trait', async ({ page, context }) => {
  test.skip(!['default', 'off'].includes(cell), `${cell}: requires Attention unavailable by configuration in the default or off cell`)
  const phrase = 'attention inventory'
  const { composer } = await boot(page, 'marked', 'app.attention_e2e:availability_marked')
  const attentionTurn = await inventory(page, composer, phrase)
  expect(attentionTurn.tools).toEqual([ASKS])
  expect(attentionTurn.note).toBe(true)

  // The second page shares the signed-in context, so it opens the tracer directly.
  const baselinePage = await context.newPage()
  await installAttentionWireTap(baselinePage)
  await baselinePage.goto('/home/attention-tracer')
  const baselineComposer = await startDeterministicAttentionChat(baselinePage, 'app.attention_e2e:agent_without_attention')
  const baselineTurn = await inventory(baselinePage, baselineComposer, phrase)
  expect(baselineTurn.sent.session_id).not.toBe(attentionTurn.sent.session_id)
  expect(baselineTurn.tools).toEqual([])
  expect(baselineTurn.note).toBe(false)

  const stepCounts = []
  for (const [turnPage, turn] of [[page, attentionTurn], [baselinePage, baselineTurn]] as const) {
    // inventory waits for a persisted answer and an idle session before counting.
    const history = await sessionMessages(turnPage, turn.sent.session_id)
    const assistants = sessionTurnMessages(history, turn.sent.persistedMessageId)
    // Stored call rows have type function (private calls leave none, FR-007).
    const tools = sessionTurnMessages(history, turn.sent.persistedMessageId, 'function')
    expect(assistants.map(row => row.data)).toEqual([turn.reply.data])
    expect(tools).toHaveLength(0)
    stepCounts.push(assistants.length + tools.length)
  }
  expect(stepCounts[0], 'model steps with Attention unavailable match the baseline without the trait').toBe(stepCounts[1])
  expect(stepCounts[0], 'the inventory probe completes in one model step without tools').toBe(1)
  await expectNotices(page, attentionTurn.sent.session_id, [GROUPS])
  await expectNotices(baselinePage, baselineTurn.sent.session_id, [])
})

test('E16 changing to an agent without Attention removes tools and note without a notice', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, true)
  await setAttention(page, OFF)
  const first = await inventory(page, composer)
  const before = await notices(page, first.sent.session_id)
  const warnings = await warnSnapshot(first.sent.session_id, page)
  await socketSend(page, { type: 'session_command', session_id: first.sent.session_id, request_id: crypto.randomUUID(), data: { command: 'agent', name: 'app.attention_e2e:agent_without_attention' } })
  await expect.poll(async () => (await authRequest(page, `/api/v1/sessions/get?session_id=${first.sent.session_id}`)).session?.current_agent).toBe('app.attention_e2e:agent_without_attention')
  const next = await inventory(page, composer)
  expect(next.tools).toEqual([])
  expect(next.note).toBe(false)
  expect(await notices(page, first.sent.session_id)).toEqual(before)
  await expectWarnChange(page, warnings, first.sent.session_id, false)
})

test('S6.3 agent-old exposes no consent action under strict until the new marks are installed', async ({ page }) => {
  test.skip(cell !== 'agent-old', `${cell}: this compatibility expectation requires the old agent module`)
  const { composer } = await boot(page, 'all_strict')
  const result = await inventory(page, composer)
  expect(result.tools).toEqual([ASKS])
  expect(result.note).toBe(false)
  await expectNotices(page, result.sent.session_id, [])
})

for (const decision of ['approve', 'deny'] as const) {
  test(`S8.3 ${decision} renders a public card and decided row without model instructions`, async ({ page }) => {
    test.skip(!['current', 'host72', 'host73'].includes(cell), `${cell}: requires new Session and Host 1.0.72, 1.0.73 or the current Host`)
    const frames = watchPrivateFrames(page)
    const { composer } = await boot(page, 'marked', 'app.tool_approval_demo:agent')
    const sent = await sendChatMessage(page, composer, `approve one #a5${Date.now()}`)
    const { findVisible } = await import('./helpers/attention')
    const { approveWhenArmed, decideWhenArmed, SEL } = await import('./helpers/tool-approval')
    const card = await findVisible(page, root => root.locator(CARD), 'public approval card')
    if (decision === 'approve') {
      await approveWhenArmed(card)
    }
    else {
      await decideWhenArmed(card, 'deny')
    }
    await waitForApprovalReply(page, sent, decision)
    const decided = await findVisible(page, root => root.locator('.chat-approval-decided'), 'decided public tool row')
    if (cell === 'current') {
      await expect(decided).toHaveAttribute('data-decision', decision === 'approve' ? 'approved' : 'denied')
      await expect(decided.locator(SEL.rowIcon)).toHaveAttribute('aria-label', decision === 'approve' ? 'Approved, done' : 'Denied')
      await expect(decided.locator(SEL.rowName)).not.toBeEmpty()
    }
    else {
      await expect(decided).toContainText(decision === 'approve' ? /Approved|Ran/ : /Denied|Not run/)
    }
    await expectNoModelInstructions(page, sent.session_id, frames, decision === 'approve')
    await page.reload()
    await openPersistedSession(page, sent.session_id)
    await expectNoModelInstructions(page, sent.session_id, frames, decision === 'approve')
    await noPrivateRows(page, sent.session_id)
  })
}

test('S8.3 FR-033 stopping a waiting public card shows the Host not-run note', async ({ page, capture }) => {
  test.skip(!['current', 'host72', 'host73'].includes(cell), `${cell}: requires new Session and Host 1.0.72, 1.0.73 or current`)
  const { composer } = await boot(page, 'marked', 'app.tool_approval_demo:agent')
  capture.reset()
  const sent = await sendChatMessage(page, composer, `approve one #b10${Date.now()}`)
  const { findVisible } = await import('./helpers/attention')
  const { allRanRows, expectRows, SEL } = await import('./helpers/tool-approval')
  const card = await findVisible(page, root => root.locator(CARD), 'waiting public card')
  await expect(card).toBeVisible()
  await (await findVisible(page, root => root.locator(SEL.stop), 'Stop while approval waits')).click()
  const rows = await expectRows(page, sent.session_id, 'stopped approval settled as not run', rows => rows.length === 1 && rows[0].metadata?.approval?.state === 'cancelled')
  expect(rows[0].metadata?.approval?.disposition).toBe('not_run')
  expect(allRanRows(rows)).toHaveLength(0)
  // chat.toolApproval.decided.cancelled, src/i18n/default/text.json in the
  // current Host and tags webcomponents-1.0.72 and webcomponents-1.0.73.
  const note = 'Not run: you stopped the assistant'
  const decided = await findVisible(page, root => root.locator('.chat-approval-decided'), 'stopped public row')
  await expect(decided).toContainText(note)
  await expectNoPrivateInFrames(page, MODEL_INSTRUCTIONS)
  await capture.settled()
  await page.reload()
  await openPersistedSession(page, sent.session_id)
  await expect(await findVisible(page, root => root.locator('.chat-approval-decided'), 'reloaded stopped row')).toContainText(note)
  await expectNoPrivateInFrames(page, MODEL_INSTRUCTIONS)
})

test('S8.3 FR-033 one response mixes a private helper and public call without client disclosure', async ({ page, capture }) => {
  test.skip(!['current', 'host72', 'host73'].includes(cell), `${cell}: requires new Session and Host 1.0.72, 1.0.73 or current`)
  const frames = watchPrivateFrames(page)
  const { composer } = await boot(page, 'marked', 'app.tool_approval_demo:all_agent')
  capture.reset()
  const tag = `b10${Date.now()}`
  const forbidden = ['note_internal', 'Internal note', `internal-1-${tag}`, 'private_function']
  const sent = await sendChatMessage(page, composer, `internal and public #${tag}`)
  const { findVisible } = await import('./helpers/attention')
  const { approveWhenArmed, expectRows, ranRows } = await import('./helpers/tool-approval')
  const card = await findVisible(page, root => root.locator(CARD), 'public lookup card in mixed response')
  await expectNoPrivateInFrames(page, forbidden)
  expectNoPrivateValues(frames, forbidden)
  await approveWhenArmed(card)
  // The turn's first assistant row is the tool-call batch and has no text; the answer follows it.
  const reply = await waitForAssistantReply(page, sent.session_id, sent.persistedMessageId, message => message.data !== '')
  expect(reply.data).toBe('Internal helper ran. Public call ran.')
  const rows = await expectRows(page, sent.session_id, 'only the public lookup ran visibly', rows => ranRows(rows, 'lookup_record').length === 1)
  expect(rows).toHaveLength(1)
  await expectNoPrivateInFrames(page, forbidden)
  await capture.settled()
  await page.reload()
  await openPersistedSession(page, sent.session_id)
  const history = await authRequest(page, `/api/v1/sessions/messages?session_id=${sent.session_id}&limit=100&cursor=`)
  expect(history.messages.some((row: any) => row.message_id === reply.message_id), 'reloaded REST history contains the completed turn').toBe(true)
  expectNoPrivateValues([...frames, history], forbidden)
  await expectNoPrivateInFrames(page, [...forbidden, ...MODEL_INSTRUCTIONS])
})

// Observe hidden chat for withdrawals without waiting for Session's grace period.
const NO_SURFACE_WITHDRAWAL_MS = 1000

async function expectNoSurfaceWithdrawal(page: Page, sessionId: string, baseline: number) {
  const commands = (await capturedApprovalSurfaceCommands(page, sessionId)).slice(baseline)
  expect(commands.filter(packet => packet.data.enabled === false), 'approval surface must not be withdrawn while the chat is hidden').toEqual([])
}

test('E07 control detects a synthetic approval surface withdrawal', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, 'mounted')
  const { sent } = await inventory(page, composer)
  const baseline = (await capturedApprovalSurfaceCommands(page, sent.session_id)).length
  await socketSend(page, {
    type: 'session_command',
    session_id: sent.session_id,
    request_id: crypto.randomUUID(),
    data: { command: 'tool_approval_surface', enabled: false },
  })
  await expect(expectNoSurfaceWithdrawal(page, sent.session_id, baseline)).rejects.toThrow('approval surface must not be withdrawn while the chat is hidden')
})

test('E07 hiding mounted chat preserves the pending native card until approval', async ({ page, capture }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', 'app.tool_approval_demo:agent', 'mounted')
  capture.reset()
  const { findVisible } = await import('./helpers/attention')
  const { approveWhenArmed, expectRows, ranRows } = await import('./helpers/tool-approval')
  const sent = await sendChatMessage(page, composer, `approve one #b10${Date.now()}`)
  const card = await findVisible(page, root => root.locator(CARD), 'native approval card')
  const before = await expectRows(page, sent.session_id, 'one native request is pending', rows => rows.length === 1 && rows[0].metadata?.approval?.state === 'pending')
  const approvalId = before[0].metadata!.approval!.approval_id!
  await card.evaluate((element) => {
    (window as any).__b10PendingCard = element
  })
  const host = await getHostRealm(page)
  const mounted = await host.locator('textarea.chat-input__textarea').count()
  const surfaces = await capturedApprovalSurfaceCommands(page, sent.session_id)
  expect(surfaces.some(packet => packet.data.enabled === true), 'wire tap captured the mounted approval surface declaration').toBe(true)
  const baseline = surfaces.length
  // The actual built-in panel Close button collapses the slot without unmounting.
  await host.locator('.layout-chat-wrapper__close').click()
  await expect(host.locator('textarea.chat-input__textarea')).toHaveCount(mounted)
  await expect(composer).toBeHidden()
  await expect(card).toBeHidden()
  await page.waitForTimeout(NO_SURFACE_WITHDRAWAL_MS)
  const pending = await authRequest(page, `/api/v1/sessions/get?session_id=${sent.session_id}`)
  expect(pending.session.activity).toEqual({ kind: 'awaiting_tool_approval', approval_ids: [approvalId] })
  await expectRows(page, sent.session_id, 'hidden request is still pending in REST', rows => rows.length === 1 && rows[0].metadata?.approval?.approval_id === approvalId && rows[0].metadata?.approval?.state === 'pending')
  await showChat(page)
  await expect(card).toBeVisible()
  await expectNoSurfaceWithdrawal(page, sent.session_id, baseline)
  expect(await card.evaluate(element => element === (window as any).__b10PendingCard), 'the same card stayed mounted').toBe(true)
  await approveWhenArmed(card)
  await waitForAssistantReply(page, sent.session_id, sent.persistedMessageId)
  const after = await expectRows(page, sent.session_id, 'approved tool ran once', rows => ranRows(rows, 'delete_record').length === 1)
  expect(after.map(row => row.message_id)).toEqual(before.map(row => row.message_id))
  expect(after[0].metadata?.approval?.approval_id).toBe(approvalId)
  expect(ranRows(after, 'delete_record')).toHaveLength(1)
})

test('FR-007 SC-001 a second tab and child subscriber receive no private call or timing', async ({ page, context, capture }) => {
  currentHost()
  const frames = watchPrivateFrames(page)
  const { composer } = await boot(page, 'marked', 'app.attention_e2e:privacy_observer_agent')
  capture.reset()
  const first = await inventory(page, composer)
  // The same context reuses the first window's storageState and relay hub.
  const second = await context.newPage()
  capture.watch(second, 'private-observer-tab')
  const secondFrames = watchPrivateFrames(second)
  await installAttentionWireTap(second)
  await second.goto('/home/attention-tracer')
  await openPersistedSession(second, first.sent.session_id)
  const observer = await subscribePrivateObserver(second, first.sent.session_id)
  const forbidden = ['private_observer_tool', 'b10_private_observer', 'B10 private observer sentinel', 'B10_PRIVATE_ARGUMENT_61ad', 'B10_PRIVATE_RESULT_49a7', '817263', 'private_function']
  // This agent has no public tools. Even unnamed tool events and timing fields
  // would disclose its private execution, so scan for them in every payload.
  // The empty `reasoning` object of a step without thinking is allowed: its
  // `duration_ms` is thinking time, and this fixture model never thinks.
  const privatePayloadFields = ['function_call', 'function_success', 'function_error', '"duration_ms"', '"execution_ms"', '"queue_ms"']
  const scan = { allowEmptyReasoning: true }
  try {
    // A public inventory answer proves the child subscription is active before the call.
    // Live events name a reply by its response_id, so match the turn by its user message id.
    const control = await inventory(page, composer)
    await expect.poll(async () => liveReplyText(await observer.payloads(), control.sent.persistedMessageId), {
      message: 'the child subscriber received the control reply live',
    }).toBe(control.reply.data)
    const baseline = (await observer.payloads()).length
    const sent = await sendChatMessage(page, composer, 'privacy hold')
    let callId = ''
    await expect.poll(async () => {
      const state = await authRequest(page, `/api/v1/attention-e2e/sessions/${sent.session_id}/consent`)
      callId = state.call_id ?? ''
      return state.pending === true && Boolean(callId)
    }, { message: 'private tool entered and waits at its fixture gate' }).toBe(true)
    forbidden.push(callId)
    await expect.poll(async () => (await observer.payloads()).length).toBeGreaterThan(baseline)
    const assertPrivate = async () => {
      expectNoPrivateValues([...frames, ...secondFrames, ...await observer.payloads()], [...forbidden, ...privatePayloadFields], scan)
      for (const target of [page, second]) {
        const history = await authRequest(target, `/api/v1/sessions/messages?session_id=${sent.session_id}&limit=100&cursor=`)
        expectNoPrivateValues([history], [...forbidden, ...privatePayloadFields], scan)
        expect(history.messages.filter((row: any) => ['function', 'private_function', 'delegation'].includes(row.type))).toEqual([])
        await expectNoPrivateInFrames(target, forbidden)
        for (const frame of target.frames()) {
          await expect(frame.locator(CARD)).toHaveCount(0)
          await expect(frame.locator('.chat-tool-row,.chat-approval-grants')).toHaveCount(0)
        }
      }
    }
    await assertPrivate()
    expect((await authRequest(page, `/api/v1/attention-e2e/sessions/${sent.session_id}/consent?call_id=${encodeURIComponent(callId)}`, {})).success).toBe(true)
    const reply = await waitForAssistantReply(page, sent.session_id, sent.persistedMessageId, message => message.data !== '')
    expect(reply.data).toBe('The private fixture finished.')
    await expect.poll(async () => liveReplyText(await observer.payloads(), sent.persistedMessageId), {
      message: 'the child subscriber received the final reply live',
    }).toBe(reply.data)
    await assertPrivate()
    await capture.settled()
    for (const [source, payloads] of [
      ['first tab', async () => frames],
      ['second tab', async () => secondFrames],
      ['child subscriber', () => observer.payloads()],
    ] as const) {
      await expect.poll(async () => liveReplyText(await payloads(), sent.persistedMessageId), {
        message: `${source} received the final answer in the turn's response`,
      }).toBe(reply.data)
      const starts = (await payloads())
        .map(value => JSON.parse(value) as { data?: { type?: string, message_id?: string } })
        .filter(event => event.data?.type === 'response_started' && event.data.message_id === sent.persistedMessageId)
      expect(starts, `${source} received exactly one response start for the turn`).toHaveLength(1)
    }
    await page.reload()
    await openPersistedSession(page, sent.session_id)
    await assertPrivate()
    for (const target of [page, second]) {
      const history = await sessionMessages(target, sent.session_id)
      const start = history.findIndex(row => row.message_id === sent.persistedMessageId)
      expect(start, 'reloaded REST history contains the turn user message').toBeGreaterThanOrEqual(0)
      const turn = history.slice(start).map(({ message_id, type, data }) => ({ message_id, type, data }))
      expect(turn, 'the turn contains only its user row and final answer, with no empty assistant or private row').toEqual([
        { message_id: sent.persistedMessageId, type: 'user', data: 'privacy hold' },
        { message_id: reply.message_id, type: 'assistant', data: reply.data },
      ])
    }
  }
  finally {
    await observer.stop()
    await second.close()
  }
})
