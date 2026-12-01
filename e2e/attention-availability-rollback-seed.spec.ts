import { expect, test } from '@playwright/test'
import { boot, cell, expectedTools, inventory, saveState, warnSnapshot } from './helpers/attention-availability'

test('FR-034 seeds a completed all_strict session before rollback to Session 0.7.4', async ({ page }, info) => {
  test.skip(cell !== 'current', `${cell}: rollback seed requires current Session before rollback on the same database`)
  const { composer } = await boot(page, 'all_strict', 'app.attention_e2e:availability_all_strict')
  const result = await inventory(page, composer)
  expect(result.tools).toEqual(expectedTools([], 'all_strict'))
  expect(result.note).toBe(false)
  await saveState(info, { sessionId: result.sent.session_id, notices: [], warn: await warnSnapshot(result.sent.session_id) })
})
