import type { Locator } from '@playwright/test'
import { setTheme } from './helpers/call-details'
import { AGENT, assertStoredBox, boxFor, CELL, expandThinking, expect, gate, idle, newTag, openThinkingChat, runPhrase, SEL, sendMessage, sessionIdOf, SETTINGS, T, test } from './helpers/thinking'

gate()
test.describe.configure({ timeout: 600_000 })

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`thinking state captures, ${theme}, ${width}px, ${CELL}`, async ({ page, capture, thinkingWire: wire }, info) => {
      await openThinkingChat(page, capture, wire)
      await setTheme(page, theme)
      await page.setViewportSize({ width, height: 900 })
      const take = async (state: string, element: Locator) => {
        await expect(element).toBeVisible()
        await element.scrollIntoViewIfNeeded()
        const path = info.outputPath(`${CELL}-${state}-${theme}-${width}.png`)
        await element.screenshot({ path, animations: 'disabled', mask: [element.locator(T.timer), element.locator(T.label).filter({ hasText: /^Thought for / }), element.locator('.chat-message__time')] })
        await info.attach(state, { path, contentType: 'image/png' })
      }
      for (const item of [
        { phrase: 'think text', state: 'full-text', agent: AGENT.full },
        { phrase: 'think summary', state: 'provider-summary', agent: AGENT.full },
        { phrase: 'think progress', state: 'progress', agent: AGENT.full },
        { phrase: 'think text', state: 'summary-level', agent: AGENT.summary },
        { phrase: 'think text', state: 'hidden-agent-none', agent: AGENT.none },
        { phrase: 'think withheld', state: 'provider-withheld', agent: AGENT.full },
        { phrase: 'no thinking', state: 'not-captured', agent: AGENT.full },
        { phrase: 'think secret', state: 'masked-after-step', agent: AGENT.full },
      ]) {
        const scope = await openThinkingChat(page, capture, wire, item.agent)
        const { rows } = await runPhrase(page, scope, item.phrase)
        const row = rows.find(row => row.metadata.reasoning?.kind === 'text') ?? rows.find(row => row.type === 'assistant')!
        const box = boxFor(scope, row)
        if (CELL !== 'off' && item.phrase !== 'no thinking')
          await expect(box).toHaveAttribute('data-state', row.details!.thinking!.level === 'none' ? 'hidden' : 'done')
        // A live answer without thinking keeps its stream ID (response_id) until a history read
        // replaces it with the stored message_id. A thinking read does that at once.
        const ids = [row.message_id, row.response_id].filter(Boolean).map(id => `[data-message-id="${id}"]`).join(', ')
        await take(`${item.state}-collapsed`, scope.locator(`.chat-message:is(${ids})`))
        await assertStoredBox(scope, row)
        if (row.details!.thinking!.text && CELL !== 'off') {
          await expandThinking(box)
          await take(`${item.state}-opened`, box)
        }
      }
      let scope = await openThinkingChat(page, capture, wire)
      wire.holdTerminal = CELL !== 'off'
      try {
        await sendMessage(scope, `think slow #${newTag()}`)
        await expect(scope.locator(SEL.stop)).toBeVisible()
        const root = CELL === 'off' ? scope.locator('.chat-message-list') : scope.locator(T.box)
        if (CELL !== 'off') {
          await expect(root).toHaveAttribute('data-state', 'running')
          await expect(root.locator(T.timer)).toBeVisible()
          if (SETTINGS.stream)
            await expect(root.locator(T.preview)).toBeVisible()
          else await expect(root.locator(T.text)).toHaveCount(0)
        }
        await take('running', root)
        await scope.locator(SEL.stop).click()
        if (CELL !== 'off')
          await expect(root).toHaveAttribute('data-state', 'stopped')
        await take('stopped-not-captured', root)
      }
      finally { wire.releaseTerminal() }
      await idle(scope)

      scope = await openThinkingChat(page, capture, wire)
      wire.holdTerminal = CELL !== 'off'
      const errors = wire.frames.filter(frame => frame.data?.type === 'error').length
      try {
        await sendMessage(scope, `think error #${newTag()}`)
        if (CELL !== 'off') {
          await expect(scope.locator(T.box)).toHaveAttribute('data-state', 'stopped')
          await take('provider-error-not-captured', scope.locator(T.box))
        }
        else {
          await expect.poll(() => wire.frames.filter(frame => frame.data?.type === 'error').length).toBeGreaterThan(errors)
          await take('provider-error-feature-off', scope.locator('.chat-message-list'))
        }
      }
      finally { wire.releaseTerminal() }
      await idle(scope)
      scope = await openThinkingChat(page, capture, wire)
      const sessionId = await sessionIdOf(page)
      const sent = wire.frames.length
      await sendMessage(scope, `think only #${newTag()}`)
      const own = () => wire.sessionFrames(sessionId).filter(frame => wire.frames.indexOf(frame) >= sent)
      if (CELL === 'off') {
        // With thinking off the Session never announces a thinking-only step, so
        // there is nothing to invalidate. Wait for the turn to end instead.
        await expect.poll(() => {
          const states = own().map(frame => frame.data?.type === 'update' ? frame.data.status : undefined)
          return states.includes('running') && states.lastIndexOf('idle') > states.indexOf('running')
        }).toBe(true)
        const kinds = own().map(frame => frame.data?.type)
        expect(kinds).not.toContain('response_started')
        expect(kinds).not.toContain('invalidate')
      }
      else {
        await expect.poll(() => own().some(frame => frame.data?.type === 'invalidate')).toBe(true)
      }
      await idle(scope)
      await expect(scope.locator(T.box)).toHaveCount(0)
      await take('thinking-only-no-stored-row', scope.locator('.chat-message-list'))
    })
  }
}
