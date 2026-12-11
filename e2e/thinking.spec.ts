import type { Locator, Page } from '@playwright/test'
import { Buffer } from 'node:buffer'
import { openPersistedSession } from './helpers/attention'
import { openAttentionParent } from './helpers/attention-parent'
import { getHostFrame, loginAsAdmin, pageIframeSelector } from './helpers/login'
import { AGENT, assertStoredBox, assertStream, boxFor, CELL, displayText, expandThinking, expect, gate, history, idle, MASK, newTag, openThinkingChat, openWebChat, reloadThinking, runPhrase, SECRET, SEL, sendMessage, sessionIdOf, sessionRead, SETTINGS, settleBeforeReload, T, test, ThinkingWire } from './helpers/thinking'

gate()

/** A Host page chunk that the browser cancelled: Chromium, Firefox and WebKit wording. */
// The Host login route chunk, loaded by the Components page that has the Sign out control.
const CANCELLED_HOST_CHUNK = /^\[page\] FAILED GET \S+\/@core\/index\.[\w-]+\.js \((?:net::ERR_ABORTED|NS_BINDING_ABORTED|Load request cancelled)\) in frame \S+\/home\/components\?tab=chat$/

for (const agent of ['full', 'summary', 'none'] as const) {
  for (const kind of ['text', 'summary', 'progress'] as const) {
    test(`${agent} agent, ${kind} capture: cell policy, stream and REST reload`, async ({ page, capture, thinkingWire: wire }) => {
      const scope = await openThinkingChat(page, capture, wire, AGENT[agent])
      const { tag, rows, sessionId } = await runPhrase(page, scope, `think ${kind}`)
      const row = rows.find(row => row.type === 'assistant')!
      const level = agent === 'none' || CELL === 'off' ? 'none' : agent === 'summary' || CELL === 'summary' ? 'summary' : 'full'
      expect(row.metadata.reasoning!.kind).toBe(kind)
      expect(row.details!.thinking!.level).toBe(level)
      expect(row.details!.thinking!.availability).toBe(level === 'none' ? 'restricted' : 'available')
      const text = `P2 ${kind} first ${tag}. P2 ${kind} last ${tag}.`
      if (level === 'full')
        expect(row.details!.thinking!.text).toBe(text)
      else expect(JSON.stringify(row)).not.toContain(text)
      assertStream(wire, sessionId, rows, 1, 'completed', level)
      if (SETTINGS.stream && level === 'full')
        expect(wire.chunks(sessionId).map(chunk => chunk.content ?? '').join('')).toBe(text)
      await assertStoredBox(scope, row)
      if (CELL !== 'off' && level !== 'none')
        await expect(boxFor(scope, row).locator(T.label)).toHaveText(/^Thought for /)
      if (CELL !== 'off' && level === 'full')
        await expect(boxFor(scope, row).locator(T.caption).first()).toHaveText(kind === 'summary' ? 'Reasoning summary' : kind === 'progress' ? 'Progress notes' : 'Model reasoning. It may be wrong.')
      await reloadThinking(page, capture, scope)
      const chat = await openWebChat(page, capture, sessionId)
      await assertStoredBox(chat, row)
    })
  }
}

for (const phrase of ['think withheld', 'no thinking']) {
  test(`${phrase}: distinct availability and REST reload`, async ({ page, capture, thinkingWire: wire }) => {
    const scope = await openThinkingChat(page, capture, wire)
    const { rows, sessionId } = await runPhrase(page, scope, phrase)
    const row = rows.find(row => row.type === 'assistant')!
    expect(row.metadata.reasoning!.kind).toBe(phrase === 'think withheld' ? 'withheld' : 'none')
    expect(row.details!.thinking!.availability).toBe(phrase === 'think withheld' ? 'provider_withheld' : 'not_captured')
    assertStream(wire, sessionId, rows, phrase === 'no thinking' ? 0 : 1)
    await assertStoredBox(scope, row)
    if (CELL !== 'off' && phrase === 'think withheld')
      await expect(boxFor(scope, row).locator(T.note)).toHaveText('The model provider did not share this reasoning.')
    await reloadThinking(page, capture, scope)
  })
}

test('running: live text or markers only, timer, then Stop discards partial capture', async ({ page, capture, thinkingWire: wire }) => {
  const scope = await openThinkingChat(page, capture, wire)
  const tag = newTag()
  const sessionId = await sessionIdOf(page)
  wire.holdTerminal = CELL !== 'off'
  try {
    await sendMessage(scope, `think slow #${tag}`)
    await expect(scope.locator(SEL.stop)).toBeVisible()
    if (CELL === 'off') {
      await expect(scope.locator(T.box)).toHaveCount(0)
    }
    else {
      const box = scope.locator(T.box)
      await expect(box).toHaveAttribute('data-state', 'running')
      await expect(box.locator(T.label)).toHaveText('Thinking')
      await expect(box.locator(T.timer)).toBeVisible()
      const firstTimer = await box.locator(T.timer).textContent()
      await expect.poll(() => box.locator(T.timer).textContent()).not.toBe(firstTimer)
      if (SETTINGS.stream) {
        await expandThinking(box)
        await expect(box.locator(T.text).first()).toHaveText(`P2 slow first ${tag}.`)
      }
      else {
        await expect(box.locator(T.text)).toHaveCount(0)
        expect(wire.chunks(sessionId).filter(chunk => chunk.content)).toEqual([])
      }
    }
    await scope.locator(SEL.stop).click()
    if (CELL !== 'off') {
      const box = scope.locator(T.box)
      await expect(box).toHaveAttribute('data-state', 'stopped')
      await expect(box).toHaveAttribute('data-availability', 'not_captured')
      await expect(box.locator(T.label)).toHaveText('Stopped while thinking')
      await expect(box.locator(T.text)).toHaveCount(0)
    }
  }
  finally { wire.releaseTerminal() }
  await idle(scope)
  const rows = await history(page)
  expect(rows.filter(row => row.type === 'assistant')).toEqual([])
  assertStream(wire, sessionId, rows, 1, 'stopped')
  await reloadThinking(page, capture, scope)
  await expect(scope.locator(T.box)).toHaveCount(0)
})

test('provider error while thinking: error finish, no partial REST capture, reload', async ({ page, capture, thinkingWire: wire }) => {
  const scope = await openThinkingChat(page, capture, wire)
  const sessionId = await sessionIdOf(page)
  wire.holdTerminal = CELL !== 'off'
  try {
    await sendMessage(scope, `think error #${newTag()}`)
    if (CELL !== 'off') {
      await expect(scope.locator(T.box)).toHaveAttribute('data-state', 'running')
      await expect(scope.locator(T.box)).toHaveAttribute('data-state', 'stopped')
      await expect(scope.locator(T.box)).toHaveAttribute('data-availability', 'not_captured')
      await expect(scope.locator(T.text)).toHaveCount(0)
    }
  }
  finally { wire.releaseTerminal() }
  await expect.poll(() => wire.frames.some(frame => frame.data?.type === 'error')).toBe(true)
  await idle(scope)
  const rows = await history(page)
  expect(rows.filter(row => row.type === 'assistant')).toEqual([])
  assertStream(wire, sessionId, rows, 1, 'error')
  await reloadThinking(page, capture, scope)
  await expect(scope.locator(T.box)).toHaveCount(0)
})

test('summary agent runs with a label and timer and never exposes live text', async ({ page, capture, thinkingWire: wire }) => {
  test.skip(CELL === 'off', 'off suppresses all thinking UI and markers')
  const scope = await openThinkingChat(page, capture, wire, AGENT.summary)
  const sessionId = await sessionIdOf(page)
  await sendMessage(scope, `think slow #${newTag()}`)
  const box = scope.locator(T.box)
  await expect(box).toHaveAttribute('data-state', 'running')
  await expect(box.locator(T.label)).toHaveText('Thinking')
  await expect(box.locator(T.timer)).toBeVisible()
  await expect(box.locator(T.header)).toBeDisabled()
  await expect(box.locator(T.text)).toHaveCount(0)
  await scope.locator(SEL.stop).click()
  await idle(scope)
  const rows = await history(page)
  assertStream(wire, sessionId, rows, 1, 'stopped', 'summary')
  await reloadThinking(page, capture, scope)
})

test('thinking-only step: invalidated live response has no stored assistant row', async ({ page, capture, thinkingWire: wire }) => {
  const scope = await openThinkingChat(page, capture, wire)
  const sessionId = await sessionIdOf(page)
  const sent = wire.frames.length
  const text = `think only #${newTag()}`
  await sendMessage(scope, text)
  const own = () => wire.sessionFrames(sessionId).filter(frame => wire.frames.indexOf(frame) >= sent)
  if (CELL === 'off') {
    // With thinking off the Session drops the step's thinking, so it never
    // announces the step: no response_started, and nothing to invalidate.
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
  const rows = await history(page)
  // The turn ran for this message in this session.
  expect(rows.filter(row => row.type === 'user').map(row => row.data)).toContain(text)
  expect(rows.filter(row => row.type === 'assistant')).toEqual([])
  assertStream(wire, sessionId, rows)
  await expect(scope.locator(T.box)).toHaveCount(0)
  await reloadThinking(page, capture, scope)
})

test('two thinking steps keep response identity and tool order live and after reload', async ({ page, capture, thinkingWire: wire }) => {
  const scope = await openThinkingChat(page, capture, wire)
  const { rows, sessionId } = await runPhrase(page, scope, 'think steps')
  const steps = rows.filter(row => row.type === 'assistant' && row.metadata.reasoning?.kind === 'text')
  expect(steps).toHaveLength(2)
  expect(new Set(steps.map(row => row.response_id)).size).toBe(2)
  expect(rows.filter(row => row.type === 'function')).toHaveLength(2)
  await expect(scope.locator(T.box)).toHaveCount(CELL === 'off' ? 0 : 2)
  assertStream(wire, sessionId, rows, 2)
  const ordered = async () => scope.locator('.chat-message-list').evaluate(element => Array.from(element.querySelectorAll('wippy-thinking,.chat-tool-row')).sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top).flatMap((node) => {
    if (node.matches('wippy-thinking') && node.getAttribute('data-kind') !== 'text')
      return []
    return [node.matches('wippy-thinking') ? `thinking:${node.closest('[data-message-id]')?.getAttribute('data-message-id')}` : `tool:${node.getAttribute('data-message-id')}`]
  }))
  const expected = rows.flatMap(row => row.type === 'function' ? [`tool:${row.message_id}`] : steps.includes(row) && CELL !== 'off' ? [`thinking:${row.message_id}`] : [])
  expect(await ordered()).toEqual(expected)
  await reloadThinking(page, capture, scope)
  await expect(scope.locator(T.box)).toHaveCount(CELL === 'off' ? 0 : 2)
  // In the off cell the box count is 0 before the history read draws the tool rows, so wait for the order.
  // The order skips boxes that are not text, so count the boxes again once the history read is drawn.
  await expect.poll(ordered).toEqual(expected)
  await expect(scope.locator(T.box)).toHaveCount(CELL === 'off' ? 0 : 2)
})

test('sensitive argument split across thinking chunks: REST masks it and after-step sends markers only', async ({ page, capture, thinkingWire: wire }) => {
  const scope = await openThinkingChat(page, capture, wire)
  const { rows, sessionId } = await runPhrase(page, scope, 'think secret')
  const row = rows.find(row => row.metadata.reasoning?.kind === 'text')!
  expect(JSON.stringify(rows)).not.toContain(SECRET)
  if (SETTINGS.level === 'full')
    expect(row.details!.thinking!.text).toBe(`P2 private contact ${MASK} was checked.`)
  assertStream(wire, sessionId, rows)
  if (!SETTINGS.stream) {
    expect(wire.chunks(sessionId).filter(chunk => chunk.content)).toEqual([])
    expect(JSON.stringify(wire.frames)).not.toContain(SECRET)
  }
  else {
    expect(wire.chunks(sessionId).map(chunk => chunk.content ?? '').join('')).toContain(SECRET)
  }
  await assertStoredBox(scope, row)
  await reloadThinking(page, capture, scope)
})

test('injection remains plain text, with visible Unicode escapes and no artifact or script execution', async ({ page, capture, thinkingWire: wire }) => {
  const scope = await openThinkingChat(page, capture, wire)
  const dialogs: string[] = []
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message())
    void dialog.dismiss()
  })
  const { rows } = await runPhrase(page, scope, 'think inject')
  const row = rows.find(row => row.type === 'assistant')!
  if (SETTINGS.level === 'full') {
    const box = boxFor(scope, row)
    await expandThinking(box)
    const text = await box.locator(T.text).first().textContent()
    expect(text).toBe(displayText(row.details!.thinking!.text!))
    for (const literal of ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '<artifact id="x">', '\\u202e', '\\u200d', '**bold**']) expect(text).toContain(literal)
    await expect(box.locator('img,script,artifact,w-artifact,a,strong,h1')).toHaveCount(0)
  }
  expect(dialogs).toEqual([])
  await reloadThinking(page, capture, scope)
  await expect(scope.locator(`${T.box} img,${T.box} script,${T.box} artifact,${T.box} w-artifact`)).toHaveCount(0)
  expect(dialogs).toEqual([])
})

test('ancestor and shadow-root preferences can lower row permission but cannot raise summary', async ({ page, capture, thinkingWire: wire }) => {
  test.skip(CELL === 'off', 'off has no thinking element; hidden state is covered separately')
  const scope = await openThinkingChat(page, capture, wire, AGENT.summary)
  const { rows, sessionId } = await runPhrase(page, scope, 'think text')
  const row = rows.find(row => row.type === 'assistant')!
  const box = boxFor(scope, row)
  // The public text property makes accidental level promotion observable.
  await box.evaluate((element) => {
    (element as HTMLElement & { text: string }).text = 'P2 permission probe must stay hidden'
    element.parentElement!.setAttribute('data-thinking-permission', 'full')
  })
  await expect(box.locator(T.header)).toBeDisabled()
  await expect(box.locator(T.text)).toHaveCount(0)
  await box.evaluate(element => element.parentElement!.setAttribute('data-thinking-permission', 'none'))
  await expect(box).toHaveAttribute('data-state', 'hidden')
  await box.evaluate(element => element.parentElement!.removeAttribute('data-thinking-permission'))
  const chat = await openWebChat(page, capture, sessionId)
  await chat.evaluate(element => element.setAttribute('data-thinking-permission', 'full'))
  const shadowBox = boxFor(chat, row)
  await shadowBox.evaluate((element) => {
    (element as HTMLElement & { text: string }).text = 'P2 shadow permission probe must stay hidden'
  })
  await expect(shadowBox.locator(T.header)).toBeDisabled()
  await expect(shadowBox.locator(T.text)).toHaveCount(0)
  await chat.evaluate(element => element.setAttribute('data-thinking-permission', 'none'))
  await expect(shadowBox).toHaveAttribute('data-state', 'hidden')
  await chat.evaluate(element => element.removeAttribute('data-thinking-permission'))
})

async function interceptClipboard(page: Page) {
  await page.evaluate(() => {
    const writes: string[] = []
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async (text: string) => {
      writes.push(text)
    } })
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async (items: ClipboardItem[]) => {
      for (const item of items) {
        for (const type of item.types) writes.push(await (await item.getType(type)).text())
      }
    } })
    ;(window as unknown as { __thinkingCopies: string[] }).__thinkingCopies = writes
  })
}

test('answer copy, conversation copy, edited draft and next send exclude thinking; Attention excludes every box', async ({ page, capture, thinkingWire: wire }) => {
  const scope = await openThinkingChat(page, capture, wire)
  const { rows, sessionId } = await runPhrase(page, scope, 'think text')
  const row = rows.find(row => row.type === 'assistant')!
  await assertStoredBox(scope, row)
  await interceptClipboard(page)
  // Find the answer by its text: without a turn-end thinking read (the off cell)
  // the live row keeps its response ID until a reload.
  await scope.locator('.chat-message', { hasText: row.data! }).locator('.chat-message__time').click()
  // The intercepted write records its text after it reads each clipboard item.
  const readCopies = () => page.evaluate(() => (window as unknown as { __thinkingCopies: string[] }).__thinkingCopies)
  await expect.poll(async () => (await readCopies()).length).toBeGreaterThan(0)
  const copies = await readCopies()
  expect(copies.join('\n')).toContain(row.data!)
  expect(copies.join('\n')).not.toContain('P2 text')
  const input = scope.locator(SEL.textarea)
  const nextTag = newTag()
  await input.fill('draft before edit')
  await input.fill(`no thinking #${nextTag}`)
  expect(await input.inputValue()).not.toContain('P2 text')
  const sentBefore = wire.sent.length
  await input.press('Enter')
  await expect.poll(() => wire.sent.length).toBeGreaterThan(sentBefore)
  await expect(scope.getByText(`Thinking fixture answer ${nextTag}.`, { exact: true })).toBeVisible()
  await idle(scope)
  expect(wire.sent.slice(sentBefore).join('\n')).not.toContain('P2 text')
  const userMessages = (await history(page)).filter(row => row.type === 'user').map(row => row.data)
  expect(userMessages).toContain(`no thinking #${nextTag}`)
  expect(userMessages.join('\n')).not.toContain('P2 text')
  if (CELL !== 'off') {
    expect(await scope.locator(T.box).evaluateAll(boxes => boxes.every(box => box.getAttribute('data-wippy-attention') === 'exclude'))).toBe(true)
  }
  const chat = await openWebChat(page, capture, sessionId)
  const { conversation, clipboard } = await chat.evaluate(async (element) => {
    // Record clipboard writes in the chat element's realm through the public API.
    const clipboard: Array<{ type: string, text: string }> = []
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: async (text: string) => {
      clipboard.push({ type: 'text/plain', text })
    } })
    Object.defineProperty(navigator.clipboard, 'write', { configurable: true, value: async (items: ClipboardItem[]) => {
      for (const item of items) {
        for (const type of item.types)
          clipboard.push({ type, text: await (await item.getType(type)).text() })
      }
    } })
    const conversation = await (element as unknown as { copyConversation: () => Promise<unknown> }).copyConversation()
    return { conversation, clipboard }
  })
  expect(JSON.stringify(conversation)).toContain(row.data!)
  expect(JSON.stringify(conversation)).not.toContain('P2 text')
  expect(clipboard.map(write => write.type).sort()).toEqual(['text/html', 'text/plain'])
  for (const { text } of clipboard) {
    expect(text).toContain(row.data!)
    expect(text).not.toContain('P2 text')
  }
})

test('100 KiB thinking with 50 tool rows preserves focused reader, scroll and responsiveness', async ({ page, capture, thinkingWire: wire }, info) => {
  test.skip(SETTINGS.level !== 'full', 'full thinking size assertion needs live or after-step cell')
  const scope = await openThinkingChat(page, capture, wire)
  // A prior completed box provides a stable reader while another turn arrives.
  const first = await runPhrase(page, scope, 'think big')
  const row = first.rows.find(row => row.metadata.reasoning?.kind === 'text')!
  expect(Buffer.byteLength(row.details!.thinking!.text!, 'utf8')).toBe(102400)
  await expect(scope.locator(T.tool)).toHaveCount(50)
  const reader = boxFor(scope, row)
  await expandThinking(reader)
  const region = reader.locator(T.text).first()
  await sendMessage(scope, `think big #${newTag()}`)
  await expect(scope.locator(SEL.stop)).toBeVisible()
  await region.focus()
  await region.evaluate((element) => {
    element.scrollTop = 100
    element.dispatchEvent(new Event('scroll'))
  })
  const initial = await region.evaluate(element => ({ top: element.scrollTop, node: element.isConnected }))
  expect(initial.top).toBeGreaterThan(0)
  const anchor = await scope.locator('.chat-message-list').evaluate((element) => {
    element.scrollTop = -(element.scrollHeight - element.clientHeight) / 2
    const offset = () => element.scrollHeight - element.clientHeight + element.scrollTop
    const sample = () => ({ offset: offset(), composerY: document.querySelector('textarea.chat-input__textarea')!.getBoundingClientRect().y })
    const before = sample()
    const samples: Array<ReturnType<typeof sample> & { delay: number }> = []
    let previous = performance.now()
    let active = true
    const tick = () => {
      if (!active)
        return
      const now = performance.now()
      samples.push({ ...sample(), delay: now - previous })
      previous = now
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    ;(window as unknown as { __thinkingReader: { finish: () => typeof samples } }).__thinkingReader = { finish: () => {
      active = false
      return samples
    } }
    return before
  })
  let samples: Array<{ offset: number, composerY: number, delay: number }>
  try {
    await expect(scope.locator(T.tool)).toHaveCount(100, { timeout: 60_000 })
    await idle(scope)
  }
  finally {
    samples = await page.evaluate(() => (window as unknown as { __thinkingReader: { finish: () => Array<{ offset: number, composerY: number, delay: number }> } }).__thinkingReader.finish())
  }
  await expect(region).toBeFocused()
  expect(await region.evaluate(element => element.scrollTop)).toBe(initial.top)
  expect(samples.length).toBeGreaterThan(1)
  for (const sample of samples) {
    expect(Math.abs(sample.offset - anchor.offset)).toBeLessThanOrEqual(2)
    expect(Math.abs(sample.composerY - anchor.composerY)).toBeLessThanOrEqual(2)
    expect(sample.delay).toBeLessThan(1000)
  }
  await info.attach('reader-samples.json', { body: JSON.stringify(samples), contentType: 'application/json' })
  const rows = await history(page)
  const tools = rows.filter(row => row.type === 'function')
  expect(tools).toHaveLength(100)
  expect(new Set(tools.map(row => row.message_id)).size).toBe(100)
  expect(rows.filter(row => row.details?.thinking?.text && Buffer.byteLength(row.details.thinking.text) === 102400)).toHaveLength(2)
  assertStream(wire, first.sessionId, rows, 2)
  await reloadThinking(page, capture, scope)
})

/** Hold one real history response; newer responses may pass normally. */
async function holdHistory(page: Page) {
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let requested = false
  let used = false
  await page.route('**/api/v1/sessions/messages?*', async (route) => {
    if (used)
      return route.fallback()
    used = true
    const response = await route.fetch({ headers: { ...route.request().headers(), 'accept-encoding': 'identity' } })
    requested = true
    await gate
    await route.fulfill({ response })
  })
  return { release, requested: () => requested }
}

async function noThinkingText(box: Locator) {
  await expect(box.locator(T.text)).toHaveCount(0)
}

test('newer details_revision clears thinking and a late REST response cannot restore it', async ({ page, capture, thinkingWire: wire }) => {
  test.skip(SETTINGS.level !== 'full', 'revision text invalidation needs a full cell')
  const scope = await openThinkingChat(page, capture, wire)
  const { rows, sessionId } = await runPhrase(page, scope, 'think text')
  const row = rows.find(row => row.type === 'assistant')!
  const box = boxFor(scope, row)
  await expandThinking(box)
  await box.locator('.wippy-thinking__dialog-button').click()
  await expect(box.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  const held = await holdHistory(page)
  const nextTag = newTag()
  try {
    // Hold a real refresh from the next successful turn before changing revision.
    await sendMessage(scope, `think text #${nextTag}`)
    await expect.poll(held.requested).toBe(true)
    await box.locator('.wippy-thinking__dialog-button').click()
    await expect(box.getByRole('dialog')).toBeVisible()
    wire.revision(sessionId, row.details_revision + 1)
    await expect(box.getByRole('dialog')).toHaveCount(0)
    await noThinkingText(box)
    held.release()
    await capture.settled(300, 15_000, true)
    await noThinkingText(box)
  }
  finally {
    held.release()
    await page.unrouteAll({ behavior: 'wait' })
  }
  // The reload compares stored history before and after, so the second turn must be stored first.
  await expect.poll(async () => (await history(page)).some(item => item.type === 'assistant' && String(item.data).includes(nextTag)), { timeout: 30_000 }).toBe(true)
  // The actual server still has the old revision. A fresh page can read it.
  await reloadThinking(page, capture, scope)
})

test('token rotation clears loaded text until the new authentication generation reads REST', async ({ page, capture, thinkingWire: wire }) => {
  test.skip(SETTINGS.level !== 'full', 'token text invalidation needs a full cell')
  test.fixme(true, 'Accepted Host limit (owner decision of 2026-12-10): the full Host applies only the token of the first config. A later parent set-config token does not reach the auth store (setup-app.ts), and the chat store keeps one session manager for the page.')
  const scope = await openThinkingChat(page, capture, wire)
  const { rows, sessionId } = await runPhrase(page, scope, 'think text')
  const row = rows.find(row => row.type === 'assistant')!
  await settleBeforeReload(capture)
  // Reuse the existing same-origin parent and its supported set-config protocol.
  // The thinking wire, not the Attention wire tap, observes this page's sockets.
  const connections = wire.connections
  await openAttentionParent(page, false, () => wire.connections > connections)
  await openPersistedSession(page, sessionId)
  const embedded = await getHostFrame(page)
  const box = boxFor(embedded, row)
  await expandThinking(box)
  const response = await page.request.post('/api/public/user/token', {
    data: { email: process.env.USERSPACE_USER_DEFAULT_ADMIN_EMAIL, password: process.env.USERSPACE_USER_DEFAULT_ADMIN_PASSWORD },
  })
  expect(response.ok()).toBe(true)
  const next = await response.json()
  expect(next.success).toBe(true)
  const changed = await page.evaluate(token => JSON.parse(localStorage.getItem('@wippy_token_info') ?? 'null')?.token !== token, next.token)
  expect(changed, 'the fixture must issue a different valid token').toBe(true)
  let release!: () => void
  const blocked = new Promise<void>((resolve) => {
    release = resolve
  })
  let pending = 0
  await page.route(/\/api\/v1\/sessions\/(?:get|messages)\?/, async (route) => {
    pending++
    await blocked
    await route.continue()
  })
  try {
    await page.evaluate((token) => {
      const push = (window as unknown as { __pushAttentionConfig: (config: unknown) => void }).__pushAttentionConfig
      push({ auth: { token, expiresAt: new Date(Date.now() + 86400000).toISOString() } })
    }, next.token)
    await noThinkingText(box)
    await expect.poll(() => pending).toBeGreaterThan(0)
  }
  finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
  await assertStoredBox(embedded, row)
})

test('a separately signed-in second user never receives the first user thinking', async ({ page, browser, capture, thinkingWire: wire }) => {
  test.skip(SETTINGS.level !== 'full', 'cross-user text isolation needs a full cell')
  const email = process.env.E2E_THINKING_SECOND_EMAIL
  const password = process.env.E2E_THINKING_SECOND_PASSWORD
  if (!email || !password)
    throw new Error('Seed a second local user and set E2E_THINKING_SECOND_EMAIL and E2E_THINKING_SECOND_PASSWORD')
  const scope = await openThinkingChat(page, capture, wire)
  const first = await runPhrase(page, scope, 'think text')
  const firstUser = (await sessionRead(page, 'get')).session.user_id
  const otherContext = await browser.newContext({ baseURL: new URL(page.url()).origin })
  const other = await otherContext.newPage()
  capture.watch(other, 'second-user')
  const otherWire = new ThinkingWire()
  await otherWire.watch(other)
  try {
    const otherScope = await openThinkingChat(other, capture, otherWire, AGENT.full, { email, password })
    const second = await runPhrase(other, otherScope, 'think progress')
    const secondUser = (await sessionRead(other, 'get')).session.user_id
    expect(typeof firstUser).toBe('string')
    expect(typeof secondUser).toBe('string')
    expect(firstUser === secondUser, 'separate contexts must authenticate different users').toBe(false)
    const token = await other.evaluate(() => JSON.parse(localStorage.getItem('@wippy_token_info') ?? 'null').token)
    for (const endpoint of ['get', 'messages']) {
      // Expected denial uses the request client, so browser smoke permits no HTTP failures.
      const denied = await other.request.get(`/api/v1/sessions/${endpoint}?session_id=${encodeURIComponent(first.sessionId)}`, { headers: { Authorization: `Bearer ${token}` } })
      expect([403, 404]).toContain(denied.status())
      expect(await denied.text()).not.toContain(`P2 text first ${first.tag}`)
    }
    expect(JSON.stringify([...otherWire.frames, ...otherWire.bodies, ...second.rows])).not.toContain(first.tag)
    for (const row of second.rows.filter(row => row.type === 'assistant')) await assertStoredBox(otherScope, row)
    await reloadThinking(other, capture, otherScope)
    const chat = await openWebChat(other, capture, second.sessionId)
    await expect(chat).not.toContainText(`P2 text first ${first.tag}`)
    await otherWire.settled()
    expect(otherWire.problems).toEqual([])
    await capture.settled(300, 15_000, true)
  }
  finally { await otherContext.close() }
})

test('reconnect clears loaded thinking until fresh REST returns', async ({ page, capture, thinkingWire: wire }) => {
  test.skip(SETTINGS.level !== 'full', 'reconnect text invalidation needs a full cell')
  const scope = await openThinkingChat(page, capture, wire)
  const { rows } = await runPhrase(page, scope, 'think text')
  const row = rows.find(row => row.type === 'assistant')!
  const box = boxFor(scope, row)
  await expandThinking(box)
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route(/\/api\/v1\/sessions\/(?:get|messages)\?/, async (route) => {
    await gate
    await route.continue()
  })
  const connections = wire.connections
  try {
    wire.reconnect()
    await noThinkingText(box)
    await expect.poll(() => wire.connections).toBeGreaterThan(connections)
  }
  finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
  await assertStoredBox(scope, row)
  await reloadThinking(page, capture, scope)
})

test('logout and sign-in remove rendered thinking before REST restores the same owner', async ({ page, capture, thinkingWire: wire }) => {
  const scope = await openThinkingChat(page, capture, wire)
  const { sessionId, rows } = await runPhrase(page, scope, 'think text')
  await settleBeforeReload(capture)
  // The user's own sign-out control is in the main app's sidebar, which the
  // full-screen chat covers. The Components page shows that sidebar and the
  // same session in the app's <wippy-chat>. Opening the /logout URL instead
  // boots the whole shell and then leaves it, which cancels that boot's requests.
  const chat = await openWebChat(page, capture, sessionId)
  for (const row of rows.filter(row => row.type === 'assistant')) await assertStoredBox(chat, row)
  // Sign out leaves the page: let the page finish its requests first.
  await settleBeforeReload(capture)
  const beforeSignOut = capture.networkLog().split('\n').length
  await page.frameLocator(pageIframeSelector('app.views:main')).getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByLabel('Email')).toBeVisible()
  // A deliberate sign-out runs the Host's auth-failure flow, as in the released 1.0.74:
  // the Host routes to its own login page while the facade leaves the page, so the
  // browser can cancel that page's Host chunk. Only cancelled Host chunks of this window pass.
  await capture.settled(300, 15_000, true)
  wire.acceptedCancellations.push(...capture.networkLog().split('\n').slice(beforeSignOut).filter(line => CANCELLED_HOST_CHUNK.test(line)))
  // The sign-in page replaced the app page and its chat, with the rendered thinking.
  await expect(page.locator(pageIframeSelector('app.views:main'))).toHaveCount(0)
  await expect(page.locator(T.box)).toHaveCount(0)
  await loginAsAdmin(page)
  await capture.settled(300, 15_000, true)
  // Hold the history reads: nothing kept from before the sign-out may show thinking.
  let release!: () => void
  const gate = new Promise<void>((resolve) => {
    release = resolve
  })
  let held = 0
  await page.route(/\/api\/v1\/sessions\/(?:get|messages)\?/, async (route) => {
    held++
    await gate
    await route.continue()
  })
  try {
    await page.goto(`/chat/${sessionId}`)
    await expect.poll(() => held, { message: 'the chat asks for its history' }).toBeGreaterThan(0)
    await expect(scope.locator(T.box)).toHaveCount(0)
  }
  finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
  }
  await expect(scope.locator(SEL.textarea)).toBeVisible()
  const restored = (await history(page)).filter(row => row.type === 'assistant')
  const original = rows.filter(row => row.type === 'assistant')
  expect(restored.map(row => [row.message_id, row.details?.thinking?.text ?? null]), 'REST restores the same rows and thinking').toEqual(original.map(row => [row.message_id, row.details?.thinking?.text ?? null]))
  for (const row of restored) await assertStoredBox(scope, row)
})
