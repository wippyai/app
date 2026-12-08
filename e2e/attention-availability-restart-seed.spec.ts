import { expect, test } from './helpers/attention-capture'
import { boot, cell, expectNotices, GROUPS, inventory, OFF, saveState, setAttention, warnSnapshot } from './helpers/attention-availability'

test('S7.3 seeds the durable off announcement before the coordinator restarts Session', async ({ page }, info) => {
  test.skip(cell !== 'off', `${cell}: restart seed requires the off runtime and the same database as verify`)
  // setAttention pushes runtime configuration, which needs the parent-embed shape.
  const { composer } = await boot(page, 'marked', undefined, true)
  const result = await inventory(page, composer)
  expect(result.note).toBe(true)
  expect(result.tools).toEqual(['app.attention_e2e:asks_user_tool'])
  const rows = await expectNotices(page, result.sent.session_id, [GROUPS])
  await setAttention(page, OFF)
  // The runtime writes its log file after the turn ends. Wait for this
  // session's first-off WARN (FR-026) before the snapshot, or the verify
  // phase counts the late line as a repeated WARN.
  await expect.poll(async () => (await warnSnapshot(result.sent.session_id)).session, {
    message: 'first-off WARN for the seeded session reached the log',
  }).toBe(1)
  await saveState(info, { sessionId: result.sent.session_id, notices: rows, warn: await warnSnapshot(result.sent.session_id) })
})
