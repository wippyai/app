import type { Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import {
  attentionSocketDiagnostics,
  capturedIncomingPackets,
  capturedUiActionRequests,
  capturedWireMessages,
  findVisibleTestId,
  findVisibleRole,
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
  waitForUiActionRequest,
  waitForUiActionResult,
  waitForReadReport,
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
import { sessionCapabilities } from './helpers/tool-approval'
import { openAttentionParent } from './helpers/attention-parent'
import { getHostRealm } from './helpers/login'

function currentHost() {
  test.skip(cell !== 'current', `${cell}: this mutation scenario runs in current; boot-time and compatibility expectations have separate tests`)
}

async function confirm(page: Page) {
  await completeConsent(page)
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
  const before = await warnSnapshot(first.sent.session_id)
  await setAttention(page, OFF)
  expect(await notices(page, first.sent.session_id)).toHaveLength(0)
  const next = await inventory(page, composer)
  expect(next.tools).toEqual([ASKS])
  expect(next.note).toBe(true)
  await expectNotices(page, first.sent.session_id, [GROUPS])
  await expectWarnChange(before, first.sent.session_id, true)
})

test('S7.3 repeated off turns and a page reconnect do not repeat notices or WARNs', async ({ page }) => {
  currentHost()
  const { composer } = await boot(page, 'marked', undefined, true)
  await setAttention(page, OFF)
  const first = await inventory(page, composer)
  const rows = await expectNotices(page, first.sent.session_id, [GROUPS])
  const before = await warnSnapshot(first.sent.session_id)
  for (let turn = 0; turn < 3; turn++) expect((await inventory(page, composer)).note).toBe(true)
  await page.reload()
  const reopened = await openPersistedSession(page, first.sent.session_id)
  await setAttention(page, OFF)
  expect((await inventory(page, reopened)).tools).toEqual([ASKS])
  expect(await expectNotices(page, first.sent.session_id, [GROUPS])).toEqual(rows)
  await expectWarnChange(before, first.sent.session_id, false)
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
    // so the switch and the release happen at once. The composer label changes
    // only after the Session confirms the switch.
    await attachments.click()
    await (await findVisibleRole(page, 'menuitem', item)).click()
    await expect(attachments).toHaveAttribute('aria-label', after)
    // The switch did not end the read: the turn still waits for it.
    expect(sessionTurnMessages(await sessionMessages(page, sent.session_id), sent.persistedMessageId).filter(row => row.data.startsWith('INVENTORY tools='))).toEqual([])
    gate.release()
    const completed = await waitForUiActionResult(page, sent.session_id, 'inspected')
    expect(completed.data.in_reply_to_action_id).toBe(action.data.action_id)
    expect(completed.data).toHaveProperty('inspection')
    expect(await terminalResultsForAction(page, action.data.action_id)).toHaveLength(1)
    const result = await inventoryResult(page, sent)
    // The browser's answer ended the read. A read that expires gives its result
    // at or after `expires_at`, so the next model step would start later. Both
    // times come from the Session's clock.
    expect(Date.parse(result.reply.date ?? ''), 'the read ended with the browser answer, before its deadline').toBeLessThan(Date.parse(action.data.expires_at))
    // The Session took the answer while the read waited. If the switch had ended the read
    // early, the answer would be logged as ignored.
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
    await setAttention(page, value === 'default' ? {} : OFF)
    const next = await inventoryResult(page, sent)
    expect(next.tools).toEqual([ASKS])
    expect(next.note).toBe(true)
    gate.release()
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
      connection!.drop()
    }
    else if (loss === 'reload') {
      await page.reload()
    }
    else if (loss === 'tab-close') {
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
        if (loss === 'closed-connection') gate.drop()
        else if (loss === 'reload') await source.reload()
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
        if (!source.isClosed()) await source.close()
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
  const before = await warnSnapshot(first.sent.session_id)
  const ids = new Set((await sessionMessages(page, first.sent.session_id)).map(row => row.message_id))
  expect((await authRequest(page, `/api/v1/attention-e2e/sessions/${first.sent.session_id}/internal-turn`, {})).success).toBe(true)
  const reply = await waitForPersistedMessage(page, first.sent.session_id, row => !ids.has(row.message_id) && row.type === 'assistant')
  expect(reply.data).toBe('INVENTORY tools= note=yes')
  await expectNotices(page, first.sent.session_id, [])
  await expectWarnChange(before, first.sent.session_id, false)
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

test('E15 a delegation result keeps the submitting turn surface', async ({ page, context }) => {
  currentHost()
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
  await waitForAssistantReply(page, sent.session_id, sent.persistedMessageId)
  expect(await child.evaluate(() => (window as any).__a5ChildTypes.filter((value: string) => value.startsWith('tool_approval')))).toEqual([])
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
  const warnings = await warnSnapshot(first.sent.session_id)
  await socketSend(page, { type: 'session_command', session_id: first.sent.session_id, request_id: crypto.randomUUID(), data: { command: 'agent', name: 'app.attention_e2e:agent_without_attention' } })
  await expect.poll(async () => (await authRequest(page, `/api/v1/sessions/get?session_id=${first.sent.session_id}`)).session?.current_agent).toBe('app.attention_e2e:agent_without_attention')
  const next = await inventory(page, composer)
  expect(next.tools).toEqual([])
  expect(next.note).toBe(false)
  expect(await notices(page, first.sent.session_id)).toEqual(before)
  await expectWarnChange(warnings, first.sent.session_id, false)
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
    await waitForAssistantReply(page, sent.session_id, sent.persistedMessageId)
    const decided = await findVisible(page, root => root.locator('.chat-approval-decided'), 'decided public tool row')
    if (cell === 'current') {
      await expect(decided).toHaveAttribute('data-decision', decision === 'approve' ? 'approved' : 'denied')
      await expect(decided.locator(SEL.rowIcon)).toHaveAttribute('aria-label', decision === 'approve' ? 'Approved, done' : 'Denied')
      await expect(decided.locator(SEL.rowName)).not.toBeEmpty()
    }
    else {
      await expect(decided).toContainText(decision === 'approve' ? /Approved|Ran/ : /Denied|Not run/)
    }
    for (const frame of page.frames()) {
      // The model instruction of this decision (Session events.lua) never reaches the UI;
      // the user sees only the card's own "Not run" text.
      await expect(frame.locator('body')).not.toContainText('Do not call it again with the same arguments')
      await expect(frame.locator('body')).not.toContainText('Follow the user\'s feedback')
      await expect(frame.locator('body')).not.toContainText('Do not call it again. Continue with the other tools.')
      await expect(frame.locator('body')).not.toContainText(NOTE)
    }
    await page.reload()
    await openPersistedSession(page, sent.session_id)
    await noPrivateRows(page, sent.session_id)
  })
}
