import type { Locator } from '@playwright/test'
import type { ThinkingRow } from './helpers/thinking'
import { approvalState, assertRow, D, sessionIdOf } from './helpers/call-details'
import { assertStoredBox, boxFor, CELL, expect, gate, history, openThinkingChat, SEL, settleBeforeReload, T, test } from './helpers/thinking'
import { settle } from './helpers/tool-approval'

gate()
test.skip(!['live', 'after-step', 'off'].includes(CELL), 'requires session_show_thinking=full or none')

for (const state of ['pending', 'approved', 'denied', 'denied-reason', 'expired', 'auto', 'cancelled', 'superseded'] as const) {
  test(`T10-26 thinking ${state}: approval and thinking survive reload in ${CELL}`, async ({ page, capture, thinkingWire: wire }) => {
    const scope = await openThinkingChat(page, capture, wire)
    const { row, tag } = await approvalState(page, capture, state, {
      scope,
      phrase: state === 'auto' ? 'think grant tool' : 'think approve one',
    })
    if (state === 'pending')
      await settle(row)
    const id = await row.getAttribute('data-message-id')
    expect(id, 'approval has a stored message ID').toBeTruthy()
    const decision = state === 'denied-reason' ? 'denied' : state
    const stepNumber = state === 'auto' ? 2 : 1
    const replyText = `Thinking approval request ${stepNumber} ${tag}.`
    const thinkingText = `P2 approval step ${stepNumber} first ${tag}. P2 approval step ${stepNumber} last ${tag}.`
    const before = await history(page)
    const callIndex = before.findIndex(item => item.message_id === id)
    expect(callIndex, 'the tool follows its assistant reply in REST').toBeGreaterThan(0)
    const call = before[callIndex]
    const step = before[callIndex - 1]
    expect(call.type).toBe('function')
    // The Session stores an auto-approved call as approved by a grant. The Host shows it as "auto".
    expect(call.metadata.approval).toMatchObject(state === 'auto' ? { state: 'approved', decided_via: 'grant' } : { state: decision })
    expect(step.type).toBe('assistant')
    expect(step.data).toBe(replyText)
    expect(step.metadata.reasoning?.kind).toBe('text')

    async function checkApproval(target: Locator) {
      if (state === 'pending') {
        await expect(target).toHaveAttribute('data-state', 'pending')
        await expect(target).toHaveAttribute('data-phase', 'ready')
        await expect(target.locator('.chat-approval__title')).toContainText(/\S/)
        // The Iconify component puts the class on the svg element itself.
        const icon = target.locator('svg.chat-approval__icon')
        await expect(icon).toBeVisible()
        // The Iconify component name is available only in development builds.
        const glyph = await icon.evaluate((element) => {
          interface Instance { props?: { icon?: unknown }, parent?: Instance }
          let instance = (element as unknown as { __vueParentComponent?: Instance }).__vueParentComponent
          while (instance) {
            if (typeof instance.props?.icon === 'string')
              return instance.props.icon
            instance = instance.parent
          }
          return null
        })
        if (glyph !== null)
          expect(glyph).toBe('tabler:shield-question')
        return
      }
      const label = state === 'approved' ? 'Approved, done' : state === 'auto' ? 'Done' : state.startsWith('denied') ? 'Denied' : 'Not run'
      const note = state === 'denied-reason' ? '“Use the staging record instead”' : state === 'expired' ? 'Not run: request expired' : state === 'cancelled' ? 'Not run: you stopped the assistant' : state === 'superseded' ? 'Not run: you sent a message' : undefined
      await expect(target).toHaveAttribute('data-decision', decision)
      await assertRow(target, ['approved', 'auto'].includes(state) ? 'done' : 'not_run', label, note, 'tabler:shield-off')
      if (state === 'auto')
        await expect(target.locator('.chat-tool-row__auto-text')).toHaveText('Auto-approved')
    }

    async function checkThinking(rows: ThinkingRow[], target: Locator, stored: boolean) {
      const index = rows.findIndex(item => item.message_id === id)
      expect(index).toBeGreaterThan(0)
      expect(rows[index - 1].message_id, 'thinking and approval remain in the same reply').toBe(step.message_id)
      const restoredStep = rows[index - 1]
      // A live reply keeps its live ID until the next history read gives it the stored one,
      // so before the reload the reply is found by its text.
      const reply = stored ? scope.locator(`.chat-message[data-message-id="${step.message_id}"]`) : scope.locator('.chat-message', { hasText: replyText })
      await expect(reply).toBeVisible()
      if (CELL === 'off') {
        // Include hidden text and open shadow roots, not only visible text.
        for (const frame of page.frames()) {
          await expect(frame.locator(T.box)).toHaveCount(0)
          await expect(frame.locator(T.text)).toHaveCount(0)
          const dom = await frame.locator('body').evaluate((element) => {
            const text = (node: Node): string => (node.nodeValue ?? '')
              + (node instanceof Element ? Array.from(node.attributes).map(attribute => attribute.value).join('') : '')
              + Array.from(node.childNodes).map(text).join('')
              + (node instanceof Element && node.shadowRoot ? text(node.shadowRoot) : '')
            return text(element)
          })
          expect(dom).not.toContain('P2 approval step')
        }
        expect(JSON.stringify(rows)).not.toContain('P2 approval step')
        await wire.settled()
        expect(JSON.stringify(wire.bodies), 'no thinking text in captured REST history bodies').not.toContain('P2 approval step')
        const sessionId = await sessionIdOf(page)
        expect(wire.chunks(sessionId), 'no thinking chunks on the WebSocket').toEqual([])
        expect(JSON.stringify(wire.sessionFrames(sessionId)), 'no thinking text in any WebSocket frame of this session').not.toContain('P2 approval step')
        expect(restoredStep.details?.thinking?.level).toBe('none')
        expect(restoredStep.details?.thinking).not.toHaveProperty('text')
      }
      else {
        expect(restoredStep.details?.thinking?.text).toBe(thinkingText)
        await assertStoredBox(scope, restoredStep)
        const box = boxFor(scope, restoredStep)
        await expect(box).toHaveCount(1)
        await expect(box.locator(T.text).first()).toHaveText(thinkingText)
        const thinkingBounds = await box.boundingBox()
        const approvalBounds = await target.boundingBox()
        expect(thinkingBounds).not.toBeNull()
        expect(approvalBounds).not.toBeNull()
        expect(thinkingBounds!.y + thinkingBounds!.height, 'thinking precedes this approval in the reply').toBeLessThanOrEqual(approvalBounds!.y)
      }
    }

    await checkApproval(row)
    await checkThinking(before, row, false)
    const summary = state === 'pending' ? await row.locator('.chat-approval__summary').textContent() : null
    const iconSelector = state === 'pending' ? 'svg.chat-approval__icon' : `${D.icon} svg`
    const icon = await row.locator(iconSelector).innerHTML()
    await settleBeforeReload(capture)
    await page.reload()
    await expect(scope.locator(SEL.textarea)).toBeVisible()
    const restored = scope.locator(`${state === 'pending' ? SEL.card : D.row}[data-message-id="${id}"]`)
    await checkApproval(restored)
    if (summary !== null)
      await expect(restored.locator('.chat-approval__summary')).toHaveText(summary)
    expect(await restored.locator(iconSelector).innerHTML(), 'approval icon survives reload').toBe(icon)
    const after = await history(page)
    const restoredCall = after.find(item => item.message_id === id)
    expect(restoredCall?.metadata.approval).toEqual(call.metadata.approval)
    expect(after.find(item => item.message_id === step.message_id)).toEqual(step)
    await checkThinking(after, restored, true)
  })
}
