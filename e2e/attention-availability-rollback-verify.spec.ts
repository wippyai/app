import type { Locator, Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'
import { findVisibleRole, installAttentionWireTap, openPersistedSession, sendChatMessage, sessionMessages, sessionTurnMessages, startDeterministicAttentionChat } from './helpers/attention'
import { authRequest, boot, cell, driverInvocations, inventory, loadState } from './helpers/attention-availability'
import { expect, test } from './helpers/capture'

test('FR-034 Session 0.7.4 rejects agent and stored all_strict before any provider call', async ({ page, context, capture }, info) => {
  test.skip(cell !== 'session074', `${cell}: rollback verify requires Session 0.7.4 on the current cell's seeded database`)
  const state = await loadState(info)
  // A positive control prevents a missing recorder from proving zero calls.
  const control = await boot(page)
  capture.reset()
  const token = crypto.randomUUID()
  const positive = await inventory(page, control.composer, `ATTENTION_ROLLBACK_PROBE:${token}\n\nattention inventory`)
  expect(await driverInvocations(page, positive.sent.session_id, token)).toBe(1)

  const evidence: unknown[] = []
  const reject = async (target: Page, label: string, composer: Locator, expectedSessionId?: string) => {
    const probe = crypto.randomUUID()
    const text = `ATTENTION_ROLLBACK_PROBE:${probe}\n\nattention inventory`
    const seededBefore = expectedSessionId ? await sessionMessages(target, expectedSessionId) : []
    // The composer shows its send button only while the session accepts a
    // message; an Enter before that only shows a warning. A reopened session
    // can take a moment to get there.
    await findVisibleRole(target, 'button', 'Send message', 30_000)
    // sendChatMessage reports the composer and socket state when nothing is sent.
    const message = await sendChatMessage(target, composer, text)
    if (expectedSessionId)
      expect(message.session_id).toBe(expectedSessionId)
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
    capture.watch(fresh, 'new-strict-session')
    await installAttentionWireTap(fresh)
    await fresh.goto('/home/attention-tracer')
    const composer = await startDeterministicAttentionChat(fresh, 'app.attention_e2e:availability_all_strict')
    await reject(fresh, 'new session first message', composer)
    const seeded = await context.newPage()
    capture.watch(seeded, 'stored-strict-session')
    await installAttentionWireTap(seeded)
    await seeded.goto('/home/attention-tracer')
    const seededComposer = await openPersistedSession(seeded, state.sessionId)
    expect((await authRequest(seeded, `/api/v1/sessions/get?session_id=${state.sessionId}`)).session?.current_agent).toBe('app.attention_e2e:availability_marked')
    await reject(seeded, 'stored all_strict with marked agent', seededComposer, state.sessionId)
  }
  finally {
    const path = info.outputPath('tmp-rollback-refusals.json')
    await writeFile(path, JSON.stringify(evidence, null, 2), 'utf8')
    await info.attach('rollback-refusals', { path, contentType: 'application/json' })
  }
})
