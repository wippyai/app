import { approvalRowsSurviveReload } from './helpers/approval-reload'
import { assertRow, CELL, D, detailRows, expand, expect, gate, sessionRead, settleBeforeReload, test } from './helpers/call-details'
import { openRestartSession, readDetailsRestart, restartGate } from './helpers/call-details-restart'
import { cards } from './helpers/tool-approval'

gate(CELL)
restartGate('verify')

test(`T10-26 ${CELL}, approval interrupted: row and icon survive reload after runtime restart`, async ({ page, capture }, info) => {
  const state = await readDetailsRestart(info)
  const scope = await openRestartSession(page, capture, state.pending)
  await expect.poll(async () => (await detailRows(page)).find(row => row.message_id === state.pending.messageId)?.metadata.approval?.state, { timeout: 30_000 }).toBe('interrupted')
  await expect(scope.locator(`${D.row}[data-message-id="${state.pending.messageId}"]`)).toHaveAttribute('data-decision', 'interrupted')
  // An interrupted request is decided: no approval card asks for it any more.
  await expect(cards(scope)).toHaveCount(0)
  await approvalRowsSurviveReload(page, capture, scope, 'interrupted')
  await expect(cards(scope)).toHaveCount(0)
})

test('U73-C12 current: stored unknown outcome has a neutral help-circle row and caret after runtime restart', async ({ page, capture }, info) => {
  test.skip(CELL !== 'current', 'U73-C12 caret requires full tool details')
  const state = await readDetailsRestart(info)
  const scope = await openRestartSession(page, capture, state.running)
  // Reload the recovered session. No injected outcome or history response is used.
  await sessionRead(page, 'get')
  await settleBeforeReload(capture)
  await page.reload()
  const row = scope.locator(`${D.row}[data-message-id="${state.running.messageId}"]`)
  await expect.poll(async () => (await detailRows(page)).find(item => item.message_id === state.running.messageId)?.metadata.outcome, { timeout: 30_000 }).toBe('unknown')
  await assertRow(row, 'unknown', 'Outcome unknown', 'Outcome unknown')
  // The caret must open a panel with content, not only exist.
  await expand(row)
  await expect(row.locator(D.panel)).toContainText(/\S/)
  const stored = (await detailRows(page)).find(item => item.message_id === state.running.messageId)!
  expect(stored.metadata.outcome).toBe('unknown')
  expect(stored.metadata.status).not.toBe('pending')
  expect((await detailRows(page)).filter(item => item.message_id === state.running.messageId)).toHaveLength(1)
})
