import { expect, test } from '@playwright/test'
import { boot, cell, expectNotices, GROUPS, inventory, OFF, saveState, setAttention, warnSnapshot } from './helpers/attention-availability'

test('S7.3 seeds the durable off announcement before the coordinator restarts Session', async ({ page }, info) => {
  test.skip(cell !== 'off', `${cell}: restart seed requires the off runtime and the same database as verify`)
  const { composer } = await boot(page)
  const result = await inventory(page, composer)
  expect(result.note).toBe(true)
  expect(result.tools).toEqual(['app.attention_e2e:asks_user_tool'])
  const rows = await expectNotices(page, result.sent.session_id, [GROUPS])
  await setAttention(page, OFF)
  await saveState(info, { sessionId: result.sent.session_id, notices: rows, warn: await warnSnapshot(result.sent.session_id) })
})
