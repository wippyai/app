import type { Locator, Page } from '@playwright/test'
import type { Capture } from './capture'
import type { Scope } from './tool-approval'
import { assertRow, CELL, D, detailRows, expand, expect, sessionRead, settleBeforeReload } from './call-details'

export const RELOAD_NOTES = {
  cancelled: 'Not run: you stopped the assistant',
  superseded: 'Not run: you sent a message',
  interrupted: 'Not run: the session ended',
  unavailable: 'Not run: no chat window could show this request',
  limited: 'Not run: too many approval requests in one turn',
} as const

export async function approvalRowsSurviveReload(page: Page, capture: Capture, scope: Scope, state: keyof typeof RELOAD_NOTES) {
  const rows = scope.locator(`${D.row}[data-decision="${state}"]`)
  await expect(rows.first()).toBeVisible()
  const ids = await rows.evaluateAll(elements => elements.map(element => element.getAttribute('data-message-id')))
  expect(ids.every(Boolean)).toBe(true)
  expect(new Set(ids).size).toBe(ids.length)
  const before = await detailRows(page)

  async function check(row: Locator, stored: Awaited<ReturnType<typeof detailRows>>[number] | undefined) {
    await assertRow(row, 'not_run', 'Not run', RELOAD_NOTES[state], 'tabler:shield-off', CELL !== 'switch-off')
    expect(stored?.metadata.approval?.state).toBe(state)
    if (CELL === 'switch-off') {
      await expect(scope.locator(`${D.toggle},${D.panel},.chat-tool-panel__view-all,.chat-approval-decided__details`)).toHaveCount(0)
      await expect(scope.getByRole('button', { name: 'View all arguments', exact: true })).toHaveCount(0)
      expect(stored!.data).toBeNull()
      expect(stored!.metadata.result).toBeNull()
      for (const descriptor of Object.values(stored!.details)) {
        expect(descriptor.level).toBe('none')
        expect(descriptor.summary).toBeNull()
        expect(descriptor.preview).toBeNull()
        expect(descriptor.has_full).toBe(false)
      }
      for (const key of ['arguments', 'summary', 'cut', 'numbers'])
        expect(stored!.metadata.approval?.display?.[key]).toBeUndefined()
    }
    return stored
  }

  for (const id of ids) await check(scope.locator(`${D.row}[data-message-id="${id}"]`), before.find(item => item.message_id === id))
  await sessionRead(page, 'get')
  await settleBeforeReload(capture)
  await page.reload()
  await expect(rows).toHaveCount(ids.length)
  const restored = await detailRows(page)
  for (const id of ids) {
    const after = restored.find(item => item.message_id === id)
    const row = scope.locator(`${D.row}[data-message-id="${id}"]`)
    await check(row, after)
    expect(after?.metadata).toEqual(before.find(item => item.message_id === id)?.metadata)
    if (CELL !== 'switch-off') {
      // The caret must open a panel with content, not only exist.
      await expand(row)
      await expect(row.locator(D.panel)).toContainText(/\S/)
      await row.locator(D.toggle).click()
      await expect(row.locator(D.panel)).toBeHidden()
    }
  }
}
