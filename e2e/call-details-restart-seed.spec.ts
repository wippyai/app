import type { Scope } from './helpers/tool-approval'
import { approvalState, assertRow, CELL, D, detailRows, expect, gate, openDetailsChat, phrase, SEL, sessionIdOf, sessionRead, test } from './helpers/call-details'
import { reserveDetailsRestart, restartGate, saveDetailsRestart } from './helpers/call-details-restart'

gate(CELL)
restartGate('seed')

test(`T10-26 U73-C12 ${CELL}: seed pending approval and running call before runtime restart`, async ({ page, capture }, info) => {
  await reserveDetailsRestart()
  const { row: card } = await approvalState(page, capture, 'pending')
  await expect(card).toBeVisible()
  const pendingRows = await detailRows(page)
  expect(pendingRows).toHaveLength(1)
  expect(pendingRows[0].metadata.approval?.state).toBe('pending')
  const pending = { sessionId: await sessionIdOf(page), messageId: pendingRows[0].message_id }

  let scope: Scope | undefined
  try {
    scope = await openDetailsChat(page, capture)
    const row = await phrase(page, scope, 'restart slow', 'running')
    await assertRow(row, 'running', 'Running', undefined, undefined, CELL !== 'switch-off')
    const messageId = (await row.getAttribute('data-message-id'))!
    const running = { sessionId: await sessionIdOf(page), messageId }
    const stored = (await detailRows(page)).find(item => item.message_id === messageId)
    expect(stored?.metadata.status).toBe('pending')
    expect(stored?.metadata.outcome ?? null).toBeNull()
    await sessionRead(page, 'get', pending.sessionId)
    // Leaving the approval session must not decide its approval. Read it again
    // right before the handoff, so verify starts from a pending approval.
    const approval = (await sessionRead(page, 'messages', pending.sessionId)).messages.find((item: { message_id: string }) => item.message_id === pending.messageId)
    expect(approval?.metadata?.approval?.state, 'approval is still pending at the handoff').toBe('pending')
    await saveDetailsRestart(info, { pending, running })
    await expect(scope.locator(`${D.row}[data-message-id="${messageId}"]`)).toHaveAttribute('data-status', 'running')
  }
  catch (error) {
    // A failed seed must not leave the ten-minute call holding a tool worker.
    if (scope && await scope.locator(SEL.stop).isVisible())
      await scope.locator(SEL.stop).click()
    throw error
  }
  // Leave both sessions running. The coordinator stops Wippy within ten minutes
  // and restarts the same runtime configuration on the same database.
})
