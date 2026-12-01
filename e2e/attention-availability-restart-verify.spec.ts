import { expect, test } from '@playwright/test'
import { openPersistedSession } from './helpers/attention'
import { boot, cell, expectNotices, expectWarnChange, GROUPS, inventory, loadState } from './helpers/attention-availability'

test('S7.3 Session restart retains the announcement and emits no repeated notice or WARN', async ({ page }, info) => {
  test.skip(cell !== 'off', `${cell}: restart verify requires the off runtime on the seeded database`)
  const state = await loadState(info)
  await boot(page)
  const composer = await openPersistedSession(page, state.sessionId)
  const result = await inventory(page, composer)
  expect(result.note).toBe(true)
  expect(result.tools).toEqual(['app.attention_e2e:asks_user_tool'])
  expect(await expectNotices(page, state.sessionId, [GROUPS])).toEqual(state.notices)
  await expectWarnChange(state.warn, state.sessionId, false)
})
