import { expect, test } from '@playwright/test'
import { installAttentionWireTap, sendChatMessage, startDeterministicAttentionChat } from './helpers/attention'
import { authRequest, boot, cell, inventory, saveState, warnSnapshot } from './helpers/attention-availability'
import { getHostFrame } from './helpers/login'
import { approveWhenArmed, cards } from './helpers/tool-approval'

test('S8.1 S8.2 seeds a private pending request and a dispatched call on Session 0.7.4', async ({ page, context }, info) => {
  test.skip(cell !== 'upgrade-seed', `${cell}: requires Session 0.7.4 before the coordinator upgrades it`)
  const { composer } = await boot(page, 'all', 'app.attention_e2e:upgrade_agent')
  const first = await inventory(page, composer)
  await sendChatMessage(page, composer, `upgrade private ${first.sent.session_id}`)
  await expect.poll(async () => (await authRequest(page, `/api/v1/attention-e2e/sessions/${first.sent.session_id}/upgrade-state`)).states?.map((row: any) => row.state)).toEqual(['pending'])
  const pending = await authRequest(page, `/api/v1/attention-e2e/sessions/${first.sent.session_id}/upgrade-state`)
  expect(pending.invocations).toBe(0)

  const second = await context.newPage()
  await installAttentionWireTap(second)
  await second.goto('/home/attention-tracer')
  const secondComposer = await startDeterministicAttentionChat(second, 'app.attention_e2e:upgrade_agent')
  const seed = await inventory(second, secondComposer)
  await sendChatMessage(second, secondComposer, `upgrade uncertain ${seed.sent.session_id}`)
  await approveWhenArmed(cards(await getHostFrame(second)))
  await expect.poll(async () => (await authRequest(second, `/api/v1/attention-e2e/sessions/${seed.sent.session_id}/upgrade-state`)).invocations).toBe(1)
  const dispatched = await authRequest(second, `/api/v1/attention-e2e/sessions/${seed.sent.session_id}/upgrade-state`)
  expect(dispatched.states).toEqual([expect.objectContaining({ disposition: 'dispatched' })])
  await saveState(info, { sessionId: first.sent.session_id, uncertainSessionId: seed.sent.session_id, notices: [], warn: await warnSnapshot(first.sent.session_id) })
  // The coordinator must stop 0.7.4 before the ten-minute fixture completes.
})
