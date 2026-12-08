import type { Page } from '@playwright/test'
import process from 'node:process'
import { AGENT, CELL, expect, runPhrase, sessionRead, test } from './helpers/thinking'
import { assertHistoryAudit, assertLiveDetails, assertThinkingRest, assertThinkingUi, assertToolsRest, assertToolsUi, assertViewerCapabilities, finishViewer, historyAuditBaseline, openViewerChat, stepTexts, viewerScreenshot, withReaderPage } from './helpers/viewer-check'

test.beforeEach(() => {
  expect(CELL, 'viewer check runs in the live cell').toBe('live')
  expect(process.env.E2E_THINKING_PEER ?? 'current').toBe('current')
})

test('capabilities advertise viewer checking and disable thinking text streaming', async ({ page, capture, thinkingWire: wire }) => {
  await openViewerChat(page, capture, wire)
  await assertViewerCapabilities(page)
  await finishViewer(capture, wire)
})

test('admin owner loads full thinking and tool details after descriptor-only live events', async ({ page, capture, thinkingWire: wire }, info) => {
  const scope = await openViewerChat(page, capture, wire)
  const turn = await runPhrase(page, scope, 'think steps')
  const texts = stepTexts(turn.tag)
  assertLiveDetails(wire, turn.sessionId, turn.rows)
  assertThinkingRest(turn.rows, texts, true)
  // Keep the live chat mounted. Opening each box must load its REST text.
  await assertThinkingUi(scope, turn.rows, texts, true)
  await viewerScreenshot(page, capture, info, 'admin')
  await assertToolsUi(scope, turn.rows, turn.tag)
  await finishViewer(capture, wire)
})

test('user owner has restricted thinking, full tools and no access to an admin session', async ({ page, browser, capture, thinkingWire: wire }, info) => {
  const scope = await openViewerChat(page, capture, wire, 'user')
  const turn = await runPhrase(page, scope, 'think steps')
  const texts = stepTexts(turn.tag)
  assertLiveDetails(wire, turn.sessionId, turn.rows)
  assertThinkingRest(turn.rows, texts, false)
  const userSession = await sessionRead(page, 'get')
  for (const text of texts)
    expect(JSON.stringify(userSession)).not.toContain(text)
  await assertThinkingUi(scope, turn.rows, texts, false)
  await viewerScreenshot(page, capture, info, 'user')
  await assertToolsUi(scope, turn.rows, turn.tag)
  const userId = await ownerId(page)
  await withReaderPage(browser, new URL(page.url()).origin, wire, info, async (admin, adminCapture) => {
    const adminScope = await openViewerChat(admin, adminCapture, wire)
    const adminTurn = await runPhrase(admin, adminScope, 'think steps')
    assertLiveDetails(wire, adminTurn.sessionId, adminTurn.rows)
    assertThinkingRest(adminTurn.rows, stepTexts(adminTurn.tag), true)
    expect(await ownerId(admin)).not.toBe(userId)
    const token = await page.evaluate(() => JSON.parse(localStorage.getItem('@wippy_token_info') ?? 'null')?.token as string | undefined)
    expect(typeof token).toBe('string')
    for (const endpoint of ['get', 'messages']) {
      // Expected denials use APIRequestContext, so browser smoke stays strict.
      const denied = await page.request.get(`/api/v1/sessions/${endpoint}?session_id=${encodeURIComponent(adminTurn.sessionId)}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      expect([403, 404]).toContain(denied.status())
      expect(await denied.text()).not.toContain(adminTurn.tag)
    }
  })
  await finishViewer(capture, wire)
})

for (const reader of ['admin', 'user'] as const) {
  test(`${reader} cannot raise the Thinking None Fixture ceiling`, async ({ page, capture, thinkingWire: wire }) => {
    const scope = await openViewerChat(page, capture, wire, reader, AGENT.none)
    const turn = await runPhrase(page, scope, 'think text')
    const texts = [`P2 text first ${turn.tag}. P2 text last ${turn.tag}.`]
    assertThinkingRest(turn.rows, texts, false)
    expect(JSON.stringify(await sessionRead(page, 'get'))).not.toContain(texts[0])
    await assertThinkingUi(scope, turn.rows, texts, false)
    const chunks = wire.chunks(turn.sessionId)
    for (const chunk of chunks) {
      expect(['started', 'finished']).toContain(chunk.state)
      expect(chunk).not.toHaveProperty('content')
      if (chunk.state === 'finished')
        expect(chunk.duration_ms).toBeNull()
    }
    await finishViewer(capture, wire)
  })
}

test('history audit identifies both owners and contains only the required fields', async ({ page, browser, capture, thinkingWire: wire }, info) => {
  const adminScope = await openViewerChat(page, capture, wire)
  const adminTurn = await runPhrase(page, adminScope, 'think steps')
  assertLiveDetails(wire, adminTurn.sessionId, adminTurn.rows)
  assertThinkingRest(adminTurn.rows, stepTexts(adminTurn.tag), true)
  assertToolsRest(adminTurn.rows, adminTurn.tag)
  const adminId = await ownerId(page)
  await finishViewer(capture, wire)
  const adminBaseline = await historyAuditBaseline(adminTurn.sessionId)
  const adminHistory = await sessionRead(page, 'messages')
  expect(adminHistory.messages).toEqual(adminTurn.rows)
  await withReaderPage(browser, new URL(page.url()).origin, wire, info, async (user, userCapture) => {
    const userScope = await openViewerChat(user, userCapture, wire, 'user')
    const userTurn = await runPhrase(user, userScope, 'think steps')
    assertLiveDetails(wire, userTurn.sessionId, userTurn.rows)
    assertThinkingRest(userTurn.rows, stepTexts(userTurn.tag), false)
    assertToolsRest(userTurn.rows, userTurn.tag)
    const userId = await ownerId(user)
    expect(userId).not.toBe(adminId)
    await finishViewer(userCapture, wire)
    const userBaseline = await historyAuditBaseline(userTurn.sessionId)
    const userHistory = await sessionRead(user, 'messages')
    expect(userHistory.messages).toEqual(userTurn.rows)
    await finishViewer(capture, wire)
    await finishViewer(userCapture, wire)
    const forbidden = [adminTurn.tag, userTurn.tag, ...stepTexts(adminTurn.tag), ...stepTexts(userTurn.tag)]
    await assertHistoryAudit(adminTurn.sessionId, adminId, adminHistory.details_revision, adminHistory.messages.length, forbidden, adminBaseline)
    await assertHistoryAudit(userTurn.sessionId, userId, userHistory.details_revision, userHistory.messages.length, forbidden, userBaseline)
  })
  await finishViewer(capture, wire)
})

async function ownerId(page: Page): Promise<string> {
  const id = (await sessionRead(page, 'get')).session.user_id
  expect(typeof id).toBe('string')
  expect(id.length).toBeGreaterThan(0)
  return id
}
