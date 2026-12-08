import { expect, test } from './helpers/attention-capture'
import { installAttentionWireTap, openPersistedSession, startDeterministicAttentionChat } from './helpers/attention'
import { boot, cell, expectNotices, GROUPS, inventory, loadState, warnSnapshot } from './helpers/attention-availability'

test('S7.3 Session restart retains the announcement and emits no repeated notice or WARN', async ({ page, context }, info) => {
  test.skip(cell !== 'off', `${cell}: restart verify requires the off runtime on the seeded database`)
  const state = await loadState(info)
  await boot(page)
  const composer = await openPersistedSession(page, state.sessionId)
  const result = await inventory(page, composer)
  expect(result.note).toBe(true)
  expect(result.tools).toEqual(['app.attention_e2e:asks_user_tool'])
  expect(await expectNotices(page, state.sessionId, [GROUPS])).toEqual(state.notices)

  // WIPPY_LOG_FILE is the restarted process's own log. Flush marker: a new
  // session's first off turn must log its own WARN after the verify turn. Once
  // that line is in the file, any WARN of the verify turn is in it too.
  const marker = await context.newPage()
  await installAttentionWireTap(marker)
  await marker.goto('/home/attention-tracer')
  const markerTurn = await inventory(marker, await startDeterministicAttentionChat(marker, 'app.attention_e2e:availability_marked'))
  await expect.poll(async () => (await warnSnapshot(markerTurn.sent.session_id)).session, {
    message: 'the marker session WARN reached the restarted process log',
  }).toBe(1)
  // FR-026 with the stored last state: the restarted Session repeats no WARN for the seeded session.
  expect((await warnSnapshot(state.sessionId)).session, 'WARN lines of the seeded session after the restart').toBe(0)
})
