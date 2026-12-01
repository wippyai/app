import type { Locator, Page } from '@playwright/test'
import type { CapturedSessionMessage } from './helpers/attention'
import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { capturedWireMessages, installAttentionWireTap, openPersistedSession, sessionMessages, sessionTurnMessages, startDeterministicAttentionChat } from './helpers/attention'
import { boot, cell, driverInvocations, inventory, loadState } from './helpers/attention-availability'

test('FR-034 Session 0.7.4 refuses new and seeded all_strict messages before any model call', async ({ page, context }, info) => {
  test.skip(cell !== 'session074', `${cell}: rollback verify requires Session 0.7.4 on the current cell's seeded database`)
  const state = await loadState(info)
  // A positive control prevents a missing recorder from proving zero calls.
  const control = await boot(page)
  const token = crypto.randomUUID()
  const positive = await inventory(page, control.composer, `ATTENTION_ROLLBACK_PROBE:${token}\n\nattention inventory`)
  expect(await driverInvocations(page, positive.sent.session_id, token)).toBe(1)

  const evidence: unknown[] = []
  const reject = async (target: Page, label: string, composer: Locator, expectedSessionId?: string) => {
    const probe = crypto.randomUUID()
    const text = `ATTENTION_ROLLBACK_PROBE:${probe}\n\nattention inventory`
    const seededBefore = expectedSessionId ? await sessionMessages(target, expectedSessionId) : []
    await composer.fill(text)
    await composer.press('Enter')
    let sent: Awaited<ReturnType<typeof capturedWireMessages>>[number] | undefined
    await expect.poll(async () => {
      sent = (await capturedWireMessages(target)).find(row => row.type === 'session_message' && row.data.text === text)
      return Boolean(sent)
    }).toBe(true)
    const message = sent! as CapturedSessionMessage
    if (expectedSessionId) expect(message.session_id).toBe(expectedSessionId)
    // Session 0.7.4 accepts the message and fails the turn at its agent step,
    // before the model call, with a stored turn_failed row (FR-034).
    let failure: Awaited<ReturnType<typeof sessionMessages>>[number] | undefined
    await expect.poll(async () => {
      const history = await sessionMessages(target, message.session_id)
      const user = history.find(row => row.type === 'user' && row.data === text)
      failure = user
        ? sessionTurnMessages(history, user.message_id, 'system').find(row => row.metadata?.system_action === 'turn_failed')
        : undefined
      return Boolean(failure)
    }, { message: `${label}: the turn fails with a stored turn_failed row` }).toBe(true)
    const after = await sessionMessages(target, message.session_id)
    const modelCalls = await driverInvocations(target, message.session_id, probe)
    evidence.push({ label, sessionId: message.session_id, requestId: message.request_id, failure, modelCalls, beforeAssistantIds: seededBefore.filter(row => row.type === 'assistant').map(row => row.message_id), afterAssistantIds: after.filter(row => row.type === 'assistant').map(row => row.message_id) })
    expect.soft(failure?.metadata?.error_code, label).toBe('tool_approval_config_invalid')
    expect.soft(after.filter(row => row.type === 'assistant').map(row => row.message_id), `${label}: no assistant row is stored`).toEqual(seededBefore.filter(row => row.type === 'assistant').map(row => row.message_id))
    expect.soft(modelCalls, `${label}: deterministic driver was not called for the refused message`).toBe(0)
  }
  try {
    // Each first message starts in an empty chat surface with the shared login.
    const fresh = await context.newPage()
    await installAttentionWireTap(fresh)
    await fresh.goto('/home/attention-tracer')
    const composer = await startDeterministicAttentionChat(fresh, 'app.attention_e2e:availability_all_strict')
    await reject(fresh, 'new session first message', composer)
    const seeded = await context.newPage()
    await installAttentionWireTap(seeded)
    await seeded.goto('/home/attention-tracer')
    await reject(seeded, 'seeded session next message', await openPersistedSession(seeded, state.sessionId), state.sessionId)
  }
  finally {
    const path = info.outputPath('tmp-rollback-refusals.json')
    await writeFile(path, JSON.stringify(evidence, null, 2), 'utf8')
    await info.attach('rollback-refusals', { path, contentType: 'application/json' })
  }
})
