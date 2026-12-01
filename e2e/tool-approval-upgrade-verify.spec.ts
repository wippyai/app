import { expect, test } from '@playwright/test'
import { openPersistedSession } from './helpers/attention'
import { authRequest, boot, CARD, cell, inventory, loadState, noPrivateRows } from './helpers/attention-availability'

test('S8.1 upgrade closes the private pending request without any visible trace', async ({ page }, info) => {
  test.skip(cell !== 'upgrade-verify', `${cell}: requires the new Session on the seeded 0.7.4 database`)
  const state = await loadState(info)
  await boot(page)
  const composer = await openPersistedSession(page, state.sessionId)
  await expect.poll(async () => (await authRequest(page, `/api/v1/attention-e2e/sessions/${state.sessionId}/upgrade-state`)).states).toEqual([
    expect.objectContaining({ state: 'interrupted', disposition: 'not_run' }),
  ])
  expect((await authRequest(page, `/api/v1/attention-e2e/sessions/${state.sessionId}/upgrade-state`)).invocations).toBe(0)
  const rows = await noPrivateRows(page, state.sessionId)
  expect(JSON.stringify(rows)).not.toContain('upgrade_private')
  for (const frame of page.frames()) {
    await expect(frame.locator(CARD)).toHaveCount(0)
    await expect(frame.getByText('Approval needed', { exact: true })).toHaveCount(0)
  }
  const session = await authRequest(page, `/api/v1/sessions/get?session_id=${state.sessionId}`)
  expect(session.session?.activity).toBeFalsy()
  // An ordinary inventory proves the recovered conversation can continue.
  await inventory(page, composer)
})

test('S8.2 upgrade marks dispatched execution unknown and never replays it', async ({ page }, info) => {
  test.skip(cell !== 'upgrade-verify', `${cell}: requires the seeded dispatched call and new Session`)
  const state = await loadState(info)
  expect(state.uncertainSessionId).toBeTruthy()
  await boot(page)
  const composer = await openPersistedSession(page, state.uncertainSessionId!)
  const path = `/api/v1/attention-e2e/sessions/${state.uncertainSessionId}/upgrade-state`
  await expect.poll(async () => (await authRequest(page, path)).states).toEqual([
    expect.objectContaining({ disposition: 'dispatched', outcome: 'unknown' }),
  ])
  expect((await authRequest(page, path)).invocations).toBe(1)
  await inventory(page, composer)
  await page.reload()
  await openPersistedSession(page, state.uncertainSessionId!)
  expect((await authRequest(page, path)).invocations).toBe(1)
})
