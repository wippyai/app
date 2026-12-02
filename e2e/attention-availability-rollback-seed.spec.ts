import { authRequest, boot, cell, expectedTools, inventory, saveState, socketSend, warnSnapshot } from './helpers/attention-availability'
import { expect, test } from './helpers/capture'

test('FR-034 stores all_strict then completes a marked-agent turn before rollback', async ({ page, capture }, info) => {
  test.skip(cell !== 'current', `${cell}: rollback seed requires current Session before rollback on the same database`)
  const { composer } = await boot(page, 'all_strict', 'app.attention_e2e:availability_all_strict')
  capture.reset()
  const result = await inventory(page, composer)
  expect(result.tools).toEqual(expectedTools([], 'all_strict'))
  expect(result.note).toBe(false)
  await socketSend(page, { type: 'session_command', session_id: result.sent.session_id, request_id: crypto.randomUUID(), data: { command: 'agent', name: 'app.attention_e2e:availability_marked' } })
  await expect.poll(async () => (await authRequest(page, `/api/v1/sessions/get?session_id=${result.sent.session_id}`)).session?.current_agent).toBe('app.attention_e2e:availability_marked')
  const marked = await inventory(page, composer)
  expect(marked.sent.session_id).toBe(result.sent.session_id)
  // The marked agent offers all Attention tools unless the stored strict setting wins.
  expect(marked.tools).toEqual(expectedTools([], 'all_strict'))
  expect(marked.note).toBe(false)
  await saveState(info, { sessionId: result.sent.session_id, notices: [], warn: await warnSnapshot(result.sent.session_id) })
})
