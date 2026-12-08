import { expect, test } from '@playwright/test'
import { installAttentionWireTap, sendChatMessage, startDeterministicAttentionChat } from './helpers/attention'
import { authRequest, boot, cell, inventory, saveState, warnSnapshot } from './helpers/attention-availability'
import { getHostFrame } from './helpers/login'
import { approveWhenArmed, cards } from './helpers/tool-approval'

test('S8.1 S8.2 seeds a private pending request and a dispatched call on Session 0.7.4', async ({ page, context }, info) => {
  test.skip(cell !== 'upgrade-seed', `${cell}: requires Session 0.7.4 before the coordinator upgrades it`)
  const started = Date.now()
  const timings: Array<{ step: string, elapsedMs: number, durationMs: number, passed: boolean }> = []
  async function timed<T>(name: string, run: () => Promise<T>): Promise<T> {
    const start = Date.now()
    let passed = false
    console.log(`[upgrade-seed] start ${name} +${start - started}ms`)
    try {
      const result = await test.step(name, run)
      passed = true
      return result
    }
    finally {
      const timing = { step: name, elapsedMs: start - started, durationMs: Date.now() - start, passed }
      timings.push(timing)
      console.log(`[upgrade-seed] end ${JSON.stringify(timing)}`)
    }
  }

  try {
    const { composer } = await timed('boot first chat', () => boot(page, 'all', 'app.attention_e2e:upgrade_agent'))
    const first = await timed('first inventory', () => inventory(page, composer))
    await timed('send private request', () => sendChatMessage(page, composer, `upgrade private ${first.sent.session_id}`))
    await timed('verify private pending request', async () => {
      await expect.poll(async () => (await authRequest(page, `/api/v1/attention-e2e/sessions/${first.sent.session_id}/upgrade-state`)).states?.map((row: any) => row.state)).toEqual(['pending'])
      const pending = await authRequest(page, `/api/v1/attention-e2e/sessions/${first.sent.session_id}/upgrade-state`)
      expect(pending.invocations).toBe(0)
    })

    const second = await timed('open second page', async () => {
      const second = await context.newPage()
      await installAttentionWireTap(second)
      await second.goto('/home/attention-tracer')
      return second
    })
    const secondComposer = await timed('start second chat', () => startDeterministicAttentionChat(second, 'app.attention_e2e:upgrade_agent'))
    const seed = await timed('second inventory', () => inventory(second, secondComposer))
    await timed('send uncertain request', () => sendChatMessage(second, secondComposer, `upgrade uncertain ${seed.sent.session_id}`))
    await timed('approve uncertain request', async () => approveWhenArmed(cards(await getHostFrame(second))))
    await timed('verify dispatched call', async () => {
      await expect.poll(async () => (await authRequest(second, `/api/v1/attention-e2e/sessions/${seed.sent.session_id}/upgrade-state`)).invocations).toBe(1)
      const dispatched = await authRequest(second, `/api/v1/attention-e2e/sessions/${seed.sent.session_id}/upgrade-state`)
      expect(dispatched.states).toEqual([expect.objectContaining({ disposition: 'dispatched' })])
    })
    await timed('save upgrade state', async () => saveState(info, { sessionId: first.sent.session_id, uncertainSessionId: seed.sent.session_id, notices: [], warn: await warnSnapshot(first.sent.session_id) }))
    // The coordinator must stop 0.7.4 before the ten-minute fixture completes.
  }
  finally {
    await info.attach('upgrade-seed-step-timings', { body: JSON.stringify(timings, null, 2), contentType: 'application/json' })
  }
})
