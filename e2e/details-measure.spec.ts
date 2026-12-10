import type { ElementHandle, Locator, Page } from '@playwright/test'
import { action, approvalState, assertRow, D, detailRows, expand, expect, gate, idle, injectedUnknown, injectInvalidArguments, measure, newTag, openDetailsChat, phrase, RecoveryFrames, SEL, sendMessage, sessionIdOf, setTheme, test } from './helpers/call-details'
import { AGENT, boxFor, expandThinking, openThinkingChat, openWebChat, runPhrase, T, ThinkingWire } from './helpers/thinking'
import { decideWhenArmed, settle } from './helpers/tool-approval'

gate('current')
test.describe.configure({ timeout: 180_000 })

// Spec references below are line numbers in the 2026-11-20 spec.md.
// Browser execution belongs to the coordinator. Do not predeclare source-only
// suspicions as measured failures. A confirmed mismatch needs test.fail() here
// with its row and spec line, while keeping the specification assertion intact.

const THINKING_COLOR = 'var(--wippy-host-details-muted-color, var(--_details-muted))'
const DEFAULT_ICON = 'currentcolor'
const DANGER_ICON = 'var(--p-danger-active-color)'
const SUCCESS_ICON = 'var(--p-success-active-color)'

// The theme a test chose with useTheme(). color() checks it in the measured realm,
// so a theme control that stops working cannot measure the other theme twice.
let chosenTheme: 'light' | 'dark' | undefined
test.beforeEach(() => {
  chosenTheme = undefined
})
async function useTheme(page: Page, theme: 'light' | 'dark') {
  await setTheme(page, theme)
  chosenTheme = theme
}

// A value no theme uses. A public variable set to it on the realm root must reach the property.
const OVERRIDE = 'rgb(1, 2, 3)'

/** Use the element's realm and root, including inside shadow DOM and iframes. */
async function color(element: Locator, variable: string, fallback: string, property = 'color') {
  await expect(element).toBeVisible()
  await expect.poll(() => baseline(element, variable, fallback, property), { message: `${property} uses ${variable}` }).toBe('ok')
  if (chosenTheme) {
    const dark = await element.evaluate(node => node.ownerDocument.documentElement.classList.contains('w-theme-dark'))
    expect(dark, `measured realm shows the ${chosenTheme} theme`).toBe(chosenTheme === 'dark')
  }
  // A component that ignores the variable and paints the default passes the check
  // above. Set a distinct value where a consumer sets it, then restore the root.
  const previous = await element.evaluate((node, { variable, value }) => {
    const root = node.ownerDocument.documentElement
    const old = { value: root.style.getPropertyValue(variable), priority: root.style.getPropertyPriority(variable) }
    root.style.setProperty(variable, value)
    return old
  }, { variable, value: OVERRIDE })
  try {
    await expect.poll(() => element.evaluate((node, property) => node.ownerDocument.defaultView!.getComputedStyle(node).getPropertyValue(property), property), { message: `${property} follows ${variable} set on the realm root` }).toBe(OVERRIDE)
  }
  finally {
    await element.evaluate((node, { variable, previous }) => {
      const root = node.ownerDocument.documentElement
      if (previous.value)
        root.style.setProperty(variable, previous.value, previous.priority)
      else
        root.style.removeProperty(variable)
    }, { variable, previous })
  }
  await expect.poll(() => baseline(element, variable, fallback, property), { message: `${property} returns to ${variable} after the override` }).toBe('ok')
}

async function baseline(element: Locator, variable: string, fallback: string, property: string) {
  const value = await element.evaluate((node, { variable, fallback, property }) => {
    const view = node.ownerDocument.defaultView!
    const style = view.getComputedStyle(node)
    const probe = node.ownerDocument.createElement('span')
    // Copy computed custom properties, so locally declared aliases are resolved
    // in the measured element's context, rather than at the document root.
    for (const name of Array.from(style)) {
      if (name.startsWith('--'))
        probe.style.setProperty(name, style.getPropertyValue(name))
    }
    const ownVariable = style.getPropertyValue(variable).trim()
    const parent = node.parentElement ?? (node.getRootNode() as ShadowRoot).host
    // currentcolor means the inherited row color for the default icon. Reading
    // the icon's own color as its expectation would make that check circular.
    const inherited = view.getComputedStyle(parent).color
    const expectedValue = ownVariable || fallback
    probe.style.color = expectedValue.toLowerCase() === 'currentcolor' ? inherited : `var(${variable}, ${fallback})`
    probe.style.position = 'absolute'
    probe.style.visibility = 'hidden'
    // A sibling probe stays in the same root even when node is an SVG element.
    parent.append(probe)
    try {
      return { variable, ownVariable, expected: view.getComputedStyle(probe).color, actual: style.getPropertyValue(property) }
    }
    finally { probe.remove() }
  }, { variable, fallback, property })
  return value.actual === value.expected ? 'ok' : JSON.stringify(value)
}

async function rotation(caret: Locator, opened: boolean) {
  await expect(caret).toBeVisible()
  await expect.poll(() => caret.evaluate((node, opened) => {
    const transform = node.ownerDocument.defaultView!.getComputedStyle(node).transform
    const matrix = new DOMMatrixReadOnly(transform === 'none' ? undefined : transform)
    const sign = opened ? -1 : 1
    return Math.max(Math.abs(matrix.a - sign), Math.abs(matrix.b), Math.abs(matrix.c), Math.abs(matrix.d - sign))
  }, opened), { message: opened ? 'open caret rotates 180 degrees' : 'closed caret has no rotation' }).toBeLessThan(0.001)
}

async function scrollLimit(element: Locator, rem: number, scroller = element) {
  await expect(element).toBeVisible()
  const value = await element.evaluate((node) => {
    const view = node.ownerDocument.defaultView!
    const style = view.getComputedStyle(node)
    return {
      maximum: Number.parseFloat(style.maxHeight),
      rem: Number.parseFloat(view.getComputedStyle(node.ownerDocument.documentElement).fontSize),
      // max-height applies to the box that box-sizing names.
      height: node.getBoundingClientRect().height - (style.boxSizing === 'border-box' ? 0 : ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, key) => sum + Number.parseFloat(style[key as 'paddingTop']), 0)),
      overflow: style.overflowY,
    }
  })
  expect(value.maximum, `${rem} rem maximum`).toBeCloseTo(value.rem * rem, 2)
  expect(['auto', 'scroll']).toContain(value.overflow)
  expect(value.height).toBeGreaterThan(0)
  expect(value.height, 'the region stays inside its limit').toBeLessThanOrEqual(value.rem * rem + 1)
  const region = await scroller.evaluate(node => ({ height: node.clientHeight, scroll: node.scrollHeight, overflow: getComputedStyle(node).overflowY }))
  expect(['auto', 'scroll']).toContain(region.overflow)
  expect(region.scroll, 'long content overflows the scroll region').toBeGreaterThan(region.height)
  // Computed styles do not show blocked input. Scroll with the wheel over the region.
  await scroller.hover()
  await scroller.page().mouse.wheel(0, 240)
  await expect.poll(() => scroller.evaluate(node => node.scrollTop), { message: 'wheel input scrolls the region' }).toBeGreaterThan(0)
}

// A box holds its own text: no horizontal or vertical overflow, and every text
// rectangle inside the element box. Cut text (a height limit with hidden overflow)
// fails the overflow check, and spilled text (visible overflow) fails the rectangles.
async function expectHoldsText(element: Locator, label: string) {
  const value = await element.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const range = node.ownerDocument.createRange()
    range.selectNodeContents(node)
    const outside = Array.from(range.getClientRects())
      .filter(rect => rect.width > 0 && (rect.left < box.left - 1 || rect.right > box.right + 1 || rect.top < box.top - 1 || rect.bottom > box.bottom + 1))
      .length
    return { width: node.clientWidth, scrollWidth: node.scrollWidth, height: node.clientHeight, scrollHeight: node.scrollHeight, outside }
  })
  const text = `${label}: ${JSON.stringify(value)}`
  expect(value.width, text).toBeGreaterThan(0)
  expect(value.scrollWidth, text).toBeLessThanOrEqual(value.width)
  expect(value.scrollHeight, text).toBeLessThanOrEqual(value.height)
  expect(value.outside, text).toBe(0)
}

// The row and its line hold all of their items: nothing runs past the row edge.
async function expectRowFits(row: Locator) {
  const value = await row.evaluate((node) => {
    const line = node.querySelector('.chat-tool-row__line')!
    return { rowWidth: node.clientWidth, scroll: node.scrollWidth, lineWidth: line.clientWidth, lineScroll: line.scrollWidth }
  })
  expect(value.scroll, JSON.stringify(value)).toBeLessThanOrEqual(value.rowWidth)
  expect(value.lineScroll, JSON.stringify(value)).toBeLessThanOrEqual(value.lineWidth)
}

async function tagBox(page: Page, capture: Parameters<typeof openDetailsChat>[1]) {
  const scope = await openDetailsChat(page, capture)
  // Existing model-written <think> fixture, not provider thinking or fabricated DOM.
  await sendMessage(scope, `think demo #${newTag()}`)
  // The Host renders the answer as a text node in the same paragraph as the tag box,
  // so the paragraph text also holds "Reasoning". Match the answer as a substring.
  await expect(scope.getByText('The fixture record is ready.')).toBeVisible()
  await idle(scope)
  const box = scope.locator(T.box).filter({ hasText: 'Reasoning' })
  await expect(box).toHaveCount(1)
  return box
}

test('U71-02 U71-04 U71-12 tag box has no container, rotates its caret and has a borderless Copy icon', async ({ page, capture }) => {
  const box = await tagBox(page, capture)
  const container = await box.evaluate((host) => {
    // In light DOM the element itself is the box root; with a shadow root the root is inside it.
    const node = host.classList.contains('wippy-thinking') ? host : (host.shadowRoot ?? host).querySelector('.wippy-thinking')!
    const style = getComputedStyle(node)
    const canvas = node.ownerDocument.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = style.backgroundColor
    ctx.fillRect(0, 0, 1, 1)
    return {
      alpha: ctx.getImageData(0, 0, 1, 1).data[3],
      borders: ['Top', 'Right', 'Bottom', 'Left'].map(side => Number.parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`))),
      padding: [style.paddingTop, style.paddingRight, style.paddingBottom, style.paddingLeft].map(Number.parseFloat),
    }
  })
  expect(container.alpha).toBe(0) // U71-02, spec 7.1 line 349.
  expect(container.borders).toEqual([0, 0, 0, 0])
  expect(container.padding).toEqual([0, 0, 0, 0])
  const caret = box.locator('.wippy-thinking__caret')
  await rotation(caret, false)
  await expandThinking(box)
  await rotation(caret, true) // U71-04, spec 7.1 line 349.
  const copy = box.locator('.wippy-thinking__copy')
  await expect(copy).toBeVisible()
  await expect(copy.locator('.wippy-thinking__copy-icon svg')).toBeVisible()
  const borderless = await copy.evaluate((node) => {
    const style = getComputedStyle(node)
    const canvas = node.ownerDocument.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d')!
    return ['top', 'right', 'bottom', 'left'].every((side) => {
      if (Number.parseFloat(style.getPropertyValue(`border-${side}-width`)) === 0)
        return true
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = style.getPropertyValue(`border-${side}-color`)
      ctx.fillRect(0, 0, 1, 1)
      return ctx.getImageData(0, 0, 1, 1).data[3] === 0
    })
  })
  expect(borderless).toBe(true) // U71-12, spec 7.1 line 353.
  await box.locator(T.header).click()
  await rotation(caret, false)
})

test('U71-09 long reasoning has a computed 12 rem limit and internal scrolling', async ({ page, capture }) => {
  const wire = new ThinkingWire()
  await wire.watch(page)
  const scope = await openThinkingChat(page, capture, wire, AGENT.full)
  const { rows } = await runPhrase(page, scope, 'think big')
  const stored = rows.find(row => row.details?.thinking?.text && row.metadata.reasoning?.kind === 'text')!
  expect(stored.details!.thinking!.text!.length).toBeGreaterThan(100_000)
  const box = boxFor(scope, stored)
  await expandThinking(box)
  await scrollLimit(box.locator(T.text).first(), 12) // Spec 7.1 line 353.
})

for (const theme of ['light', 'dark'] as const) {
  test(`U71-18 thinking header, caret, preview, disclaimer and reasoning use their variables in ${theme}`, async ({ page, capture }) => {
    await openDetailsChat(page, capture)
    await useTheme(page, theme)
    const box = await tagBox(page, capture)
    await color(box.locator(T.header), '--wippy-host-thinking-color', THINKING_COLOR)
    await color(box.locator(T.label), '--wippy-host-thinking-color', THINKING_COLOR)
    await color(box.locator('.wippy-thinking__caret'), '--wippy-host-thinking-color', THINKING_COLOR)
    await color(box.locator('.wippy-thinking__caret svg'), '--wippy-host-thinking-color', THINKING_COLOR, 'stroke')
    await expandThinking(box)
    await color(box.locator(T.caption).first(), '--wippy-host-thinking-color', THINKING_COLOR)
    await color(box.locator(T.text).first(), '--wippy-host-thinking-text-color', `var(--wippy-host-thinking-color, ${THINKING_COLOR})`)
    // A preview exists only during live streaming. Reuse the slow provider fixture.
    const wire = new ThinkingWire()
    await wire.watch(page)
    const scope = await openThinkingChat(page, capture, wire)
    try {
      await sendMessage(scope, `think slow #${newTag()}`)
      await expect(scope.locator(T.box)).toHaveAttribute('data-state', 'running')
      await color(scope.locator(T.preview), '--wippy-host-thinking-color', THINKING_COLOR)
      await color(scope.locator(T.timer), '--wippy-host-thinking-color', THINKING_COLOR)
    }
    finally {
      if (await scope.locator(SEL.stop).isVisible())
        await scope.locator(SEL.stop).click()
      await idle(scope)
    }
  })

  for (const state of [
    { row: 'U72-12', phrase: 'slow one', status: 'running', label: 'Running', tone: 'default' },
    { row: 'U72-15', phrase: 'fail one', status: 'failed', label: 'Failed', tone: 'danger' },
    { row: 'U72-16', phrase: 'lookup one', status: 'not_run', label: 'Not run', tone: 'default' },
    { row: 'U72-17', phrase: 'slow one', status: 'stopped', label: 'Stopped', tone: 'default' },
    { row: 'U72-21', phrase: 'lookup one', status: 'done', label: 'Done', tone: 'default' },
  ]) {
    test(`${state.row} ${state.status} state icon uses the ${state.tone} variable in ${theme}`, async ({ page, capture }) => {
      const frames = new RecoveryFrames()
      if (state.row === 'U72-16')
        await frames.install(page)
      await openDetailsChat(page, capture)
      await useTheme(page, theme)
      const scope = await openDetailsChat(page, capture)
      const running = ['running', 'stopped'].includes(state.status)
      const row = await phrase(page, scope, state.phrase, running ? 'running' : state.row === 'U72-16' ? 'done' : state.status)
      if (state.row === 'U72-16')
        await injectInvalidArguments(page, row, frames)
      if (state.status === 'stopped') {
        await scope.locator(SEL.stop).click()
        await idle(scope)
      }
      const note = state.row === 'U72-16' ? 'Not run: invalid arguments' : undefined
      await assertRow(row, state.status, state.label, note)
      await color(row.locator(D.icon), state.tone === 'danger' ? '--wippy-host-tool-icon-danger-color' : '--wippy-host-tool-icon-color', state.tone === 'danger' ? DANGER_ICON : DEFAULT_ICON)
      await color(row.locator(`${D.icon} svg`).first(), state.tone === 'danger' ? '--wippy-host-tool-icon-danger-color' : '--wippy-host-tool-icon-color', state.tone === 'danger' ? DANGER_ICON : DEFAULT_ICON)
      if (state.status === 'running') {
        await scope.locator(SEL.stop).click()
        await idle(scope)
      }
    })
  }

  for (const state of [
    { id: 'U72-13', state: 'denied', label: 'Denied', tone: 'danger' },
    { id: 'U72-13', state: 'denied-reason', label: 'Denied', tone: 'danger' },
    { id: 'U72-14', state: 'expired', label: 'Not run', tone: 'default' },
    { id: 'U72-14', state: 'cancelled', label: 'Not run', tone: 'default' },
    { id: 'U72-14', state: 'superseded', label: 'Not run', tone: 'default' },
    { id: 'U72-20', state: 'approved', label: 'Approved, done', tone: 'success' },
  ] as const) {
    test(`${state.id} ${state.state} state icon uses the ${state.tone} variable in ${theme}`, async ({ page, capture }) => {
      await openDetailsChat(page, capture)
      await useTheme(page, theme)
      const { row } = await approvalState(page, capture, state.state)
      await expect(row.locator(D.icon)).toHaveAttribute('aria-label', state.label)
      await color(row.locator(D.icon), `--wippy-host-tool-icon-${state.tone === 'default' ? '' : `${state.tone}-`}color`, state.tone === 'success' ? SUCCESS_ICON : state.tone === 'danger' ? DANGER_ICON : DEFAULT_ICON)
    })
  }

  test(`U72-18 checking state icon uses the default variable in ${theme}`, async ({ page, capture }) => {
    const frames = new RecoveryFrames()
    await frames.install(page)
    await openDetailsChat(page, capture)
    await useTheme(page, theme)
    const scope = await openDetailsChat(page, capture)
    const row = await phrase(page, scope, 'slow one', 'running')
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    await page.route('**/api/v1/sessions/messages?*', async (route) => {
      await held
      await route.continue()
    })
    try {
      frames.idle(await sessionIdOf(page))
      await assertRow(row, 'checking', 'Checking', 'Checking…')
      await color(row.locator(D.icon), '--wippy-host-tool-icon-color', DEFAULT_ICON)
    }
    finally {
      release()
      await page.unrouteAll({ behavior: 'wait' })
    }
    await idle(scope)
  })

  test(`U72-19 unknown state icon uses the default variable in ${theme}`, async ({ page, capture }) => {
    await openDetailsChat(page, capture)
    await useTheme(page, theme)
    const { row } = await injectedUnknown(page, capture)
    await assertRow(row, 'unknown', 'Outcome unknown', 'Outcome unknown')
    await color(row.locator(D.icon), '--wippy-host-tool-icon-color', DEFAULT_ICON)
  })

  test(`U72-33 U73-C11 auto-approved shield, muted text and start edge use their variables in ${theme}`, async ({ page, capture }) => {
    await openDetailsChat(page, capture)
    await useTheme(page, theme)
    const { row } = await approvalState(page, capture, 'auto')
    await expect(row.locator('.chat-tool-row__auto-text')).toHaveText('Auto-approved')
    await color(row.locator(D.icon), '--wippy-host-tool-icon-color', DEFAULT_ICON)
    await color(row.locator('.chat-tool-row__auto-icon'), '--wippy-host-tool-icon-success-color', SUCCESS_ICON)
    await color(row.locator('.chat-tool-row__auto-text'), '--wippy-host-tool-note-color', 'var(--_details-color)')
    await color(row, '--wippy-host-tool-edge-done', 'var(--_tool-done)', 'border-inline-start-color')
    expect(await row.evaluate(node => Number.parseFloat(getComputedStyle(node).borderInlineStartWidth))).toBeGreaterThan(0)
  })
}

for (const theme of ['light', 'dark'] as const) {
  test(`U72-02 U72-04 U72-05 U72-06 tool row has the tile background, 0.5 rem radius, padding and 0.75 rem text in ${theme}`, async ({ page, capture }) => {
    await openDetailsChat(page, capture)
    await useTheme(page, theme) // Navigates to /home, so the chat opens after it.
    const scope = await openDetailsChat(page, capture)
    const row = await phrase(page, scope, 'lookup one')
    await color(row, '--wippy-host-tool-bg', 'var(--_tool-bg)', 'background-color') // U72-02, spec 7.2.
    const box = await row.evaluate((node) => {
      const view = node.ownerDocument.defaultView!
      const style = view.getComputedStyle(node)
      const px = (value: string) => Number.parseFloat(value)
      return {
        rem: px(view.getComputedStyle(node.ownerDocument.documentElement).fontSize),
        radius: [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius].map(px),
        block: [style.paddingTop, style.paddingBottom].map(px),
        inline: [style.paddingLeft, style.paddingRight].map(px),
        font: px(style.fontSize),
      }
    })
    for (const radius of box.radius)
      expect(radius, 'U72-04 0.5 rem corner radius').toBeCloseTo(box.rem * 0.5, 1)
    for (const padding of box.block)
      expect(padding, 'U72-05 0.25 rem block padding').toBeCloseTo(box.rem * 0.25, 1)
    for (const padding of box.inline)
      expect(padding, 'U72-05 0.5 rem inline padding').toBeCloseTo(box.rem * 0.5, 1)
    expect(box.font, 'U72-06 0.75 rem text').toBeCloseTo(box.rem * 0.75, 1)
  })
}

test('U71-03 tag header, preview and opened text start at the same inline edge', async ({ page, capture }) => {
  const box = await tagBox(page, capture)
  // The inline start is the left content edge in LTR and the right content edge in RTL.
  const start = (target: Locator, selector: string) => target.locator(selector).first().evaluate((node) => {
    const style = getComputedStyle(node)
    const box = node.getBoundingClientRect()
    return style.direction === 'rtl'
      ? box.right - Number.parseFloat(style.borderRightWidth) - Number.parseFloat(style.paddingRight)
      : box.left + Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft)
  })
  await expandThinking(box)
  const header = await start(box, T.header)
  const text = await start(box, T.text)
  expect(Math.abs(text - header), 'opened text starts at the header edge').toBeLessThanOrEqual(1)
  // The tag fixture ends before a preview can be measured. The same box shows a
  // preview while the slow provider fixture streams, as in U71-18.
  const wire = new ThinkingWire()
  await wire.watch(page)
  const scope = await openThinkingChat(page, capture, wire)
  try {
    await sendMessage(scope, `think slow #${newTag()}`)
    const running = scope.locator(T.box)
    await expect(running).toHaveAttribute('data-state', 'running')
    await expect(running.locator(T.preview)).toBeVisible()
    expect(Math.abs(await start(running, T.preview) - await start(running, T.header)), 'preview starts at the header edge').toBeLessThanOrEqual(1)
  }
  finally {
    if (await scope.locator(SEL.stop).isVisible())
      await scope.locator(SEL.stop).click()
    await idle(scope)
  }
})

// The part of an element that is on screen, in page coordinates: its box, cut by
// every clipping ancestor (shadow hosts included) and by the viewport of its own
// document. Page coordinates come from the offset between boundingBox() and the
// element's own client rectangle. A `position: fixed` box (the dialog mask) is not
// cut by its ancestors until one of them is its containing block (transform,
// perspective, filter or layout or paint containment). `container-type` does not
// make one, so the dialog inside a size-container tool group still escapes it.
async function visibleRect(element: ElementHandle<Node>) {
  const local = await element.evaluate((node) => {
    const target = node as Element
    const box = target.getBoundingClientRect()
    let [left, top, right, bottom] = [box.left, box.top, box.right, box.bottom]
    const up = (item: Element): Element | null => item.parentElement ?? ((item.getRootNode() as ShadowRoot).host ?? null)
    const holdsFixed = (style: CSSStyleDeclaration) => style.transform !== 'none' || style.perspective !== 'none'
      || style.filter !== 'none' || (style.backdropFilter ?? 'none') !== 'none' || /paint|layout|strict|content/.test(style.contain)
      || /transform|perspective|filter/.test(style.willChange)
    let fixed = getComputedStyle(target).position === 'fixed'
    for (let item = up(target); item; item = up(item)) {
      const style = getComputedStyle(item)
      const escaped = fixed && !holdsFixed(style)
      if (fixed && !escaped)
        fixed = false
      if (style.position === 'fixed')
        fixed = true
      if (escaped || (style.overflowX === 'visible' && style.overflowY === 'visible'))
        continue
      const clip = item.getBoundingClientRect()
      left = Math.max(left, clip.left)
      top = Math.max(top, clip.top)
      right = Math.min(right, clip.right)
      bottom = Math.min(bottom, clip.bottom)
    }
    const view = target.ownerDocument.defaultView!
    return { boxLeft: box.left, boxTop: box.top, left: Math.max(left, 0), top: Math.max(top, 0), right: Math.min(right, view.innerWidth), bottom: Math.min(bottom, view.innerHeight) }
  })
  const page = (await element.boundingBox())!
  const [dx, dy] = [page.x - local.boxLeft, page.y - local.boxTop]
  return { left: local.left + dx, top: local.top + dy, right: local.right + dx, bottom: local.bottom + dy }
}

// The part of a value that is on screen: its visible rectangle, also cut by every
// enclosing frame element and by the page viewport. Layout width is read separately.
async function room(pre: Locator) {
  await pre.scrollIntoViewIfNeeded()
  const handle = await pre.elementHandle()
  let { left, top, right, bottom } = await visibleRect(handle!)
  for (let frame = await handle!.ownerFrame(); frame?.parentFrame(); frame = frame.parentFrame()) {
    const clip = await visibleRect(await frame.frameElement())
    left = Math.max(left, clip.left)
    top = Math.max(top, clip.top)
    right = Math.min(right, clip.right)
    bottom = Math.min(bottom, clip.bottom)
  }
  const viewport = pre.page().viewportSize()!
  const width = Math.max(0, Math.min(right, viewport.width) - Math.max(left, 0))
  const height = Math.max(0, Math.min(bottom, viewport.height) - Math.max(top, 0))
  return { layoutWidth: await pre.evaluate(node => node.clientWidth), width, height, area: width * height }
}

// Opens the big result in the panel and then in the dialog, and compares the two.
// The dialog must fit the viewport of its own frame and of the page, its Close
// button must be the element under the pointer, and the wheel must scroll its value.
async function dialogRoom(page: Page, row: Locator, label: string, wider: boolean) {
  await expand(row)
  // The whole 20 KB value overflows both boxes, so each box shows as much as its limits allow.
  await row.locator(D.viewAll).click()
  await expect(row.locator(D.viewAll)).toHaveCount(0)
  const value = row.locator(`${D.panel} [part="tool-panel-result"] pre`)
  await expect(value).toContainText('0123456789abcdefghij'.repeat(1024))
  const panelText = await value.textContent()
  const panel = await room(value)
  await row.locator(D.dialogButton).click()
  const dialog = row.getByRole('dialog')
  await expect(dialog).toBeVisible()
  // PrimeVue scales and fades the dialog in. Measure after its transitions end.
  await expect.poll(() => dialog.evaluate((node) => {
    const element = node.closest<HTMLElement>('.p-dialog')
    if (!element)
      return false
    const style = element.ownerDocument.defaultView!.getComputedStyle(element)
    const transitioning = Array.from(element.classList).some(name => name.startsWith('p-dialog-enter') || name.startsWith('p-dialog-leave'))
    const unscaled = style.transform === 'none' || (style.transform.startsWith('matrix') && Math.abs(element.getBoundingClientRect().width - element.offsetWidth) <= 0.5)
    return !transitioning && unscaled && style.opacity === '1'
  }), { message: `${label}: dialog entry transition has ended` }).toBe(true)
  await dialog.evaluate(node => Promise.all(node.getAnimations({ subtree: true }).map(animation => animation.finished)))
  const dialogValue = dialog.locator('[part="tool-panel-result"] pre')
  expect(await dialogValue.textContent(), `${label}: dialog shows the same value`).toBe(panelText)
  const wide = await room(dialogValue)
  const sizes = `${label}: ${JSON.stringify({ panel, wide })}`
  // At phone width the panel already spans the chat, so only the desktop dialog is wider.
  if (wider)
    expect(wide.layoutWidth, `dialog value is wider: ${sizes}`).toBeGreaterThan(panel.layoutWidth)
  expect(wide.height, `dialog shows more lines of the value: ${sizes}`).toBeGreaterThan(panel.height)
  expect(wide.area, `dialog shows more of the value at once: ${sizes}`).toBeGreaterThan(panel.area)

  const inFrame = await dialog.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const view = node.ownerDocument.defaultView!
    return { left: box.left, top: box.top, right: box.right, bottom: box.bottom, width: view.innerWidth, height: view.innerHeight }
  })
  const frameText = `${label}: dialog inside its frame viewport: ${JSON.stringify(inFrame)}`
  expect(inFrame.left, frameText).toBeGreaterThanOrEqual(-0.5)
  expect(inFrame.top, frameText).toBeGreaterThanOrEqual(-0.5)
  expect(inFrame.right, frameText).toBeLessThanOrEqual(inFrame.width + 0.5)
  expect(inFrame.bottom, frameText).toBeLessThanOrEqual(inFrame.height + 0.5)
  const onPage = (await dialog.boundingBox())!
  const viewport = page.viewportSize()!
  const pageText = `${label}: dialog inside the page viewport: ${JSON.stringify({ onPage, viewport })}`
  expect(onPage.x, pageText).toBeGreaterThanOrEqual(-0.5)
  expect(onPage.y, pageText).toBeGreaterThanOrEqual(-0.5)
  expect(onPage.x + onPage.width, pageText).toBeLessThanOrEqual(viewport.width + 0.5)
  expect(onPage.y + onPage.height, pageText).toBeLessThanOrEqual(viewport.height + 0.5)

  const before = await dialogValue.evaluate(node => node.scrollTop)
  await dialogValue.hover()
  await page.mouse.wheel(0, 240)
  await expect.poll(() => dialogValue.evaluate(node => node.scrollTop), { message: `${label}: wheel input scrolls the dialog value` }).toBeGreaterThan(before)

  const close = dialog.getByRole('button', { name: 'Close', exact: true })
  const reachable = await close.evaluate((node) => {
    const box = node.getBoundingClientRect()
    const hit = (node.getRootNode() as Document | ShadowRoot).elementFromPoint((box.left + box.right) / 2, (box.top + box.bottom) / 2)
    return !!hit && (hit === node || node.contains(hit))
  })
  expect(reachable, `${label}: the Close button is the element under the pointer`).toBe(true)
  await close.click()
  await expect(dialog).toBeHidden()
}

for (const viewport of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
  test(`U72-47 at ${viewport.width} px the dialog shows the same large value with more room than the panel, in the Host chat and in <wippy-chat>`, async ({ page, capture }) => {
    await page.setViewportSize(viewport)
    const scope = await openDetailsChat(page, capture)
    const row = await phrase(page, scope, 'big result')
    const id = await row.getAttribute('data-message-id')
    await dialogRoom(page, row, 'Host chat', viewport.width > 600)
    // The same session in an app-owned <wippy-chat>, where the dialog is in a shadow root.
    // At 390 px the Demo sidebar starts collapsed, so the embedded chat keeps a message area.
    const chat = await openWebChat(page, capture, await sessionIdOf(page))
    const list = await chat.locator('.chat-message-list').boundingBox()
    expect(list?.width ?? 0, 'the embedded message list keeps more than half of the page width').toBeGreaterThan(viewport.width / 2)
    const embedded = chat.locator(`${D.row}[data-message-id="${id}"]`)
    await expect(embedded).toBeVisible()
    await dialogRoom(page, embedded, '<wippy-chat>', viewport.width > 600)
  })
}

test('U72-26 disclosure target is 24 by 24 px and keeps the row one line high', async ({ page, capture }) => {
  const scope = await openDetailsChat(page, capture)
  const row = await phrase(page, scope, 'lookup one')
  const toggle = row.locator(D.toggle)
  const bounds = await measure(toggle)
  expect(Math.abs(bounds.bounds.width - 24)).toBeLessThanOrEqual(0.5)
  expect(Math.abs(bounds.bounds.height - 24)).toBeLessThanOrEqual(0.5)
  const layout = await row.evaluate((node) => {
    const px = (value: string) => Number.parseFloat(value)
    const style = getComputedStyle(node)
    const toggle = getComputedStyle(node.querySelector('.chat-tool-row__toggle')!)
    return {
      start: px(toggle.marginBlockStart),
      end: px(toggle.marginBlockEnd),
      height: node.getBoundingClientRect().height,
      lineBox: node.querySelector('.chat-tool-row__line')!.getBoundingClientRect().height,
      frame: px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth),
      line: px(style.lineHeight),
    }
  })
  expect(layout.start).toBeLessThan(0)
  expect(layout.end).toBeLessThan(0)
  // U72-26, spec 7.2: the 24 px toggle must not make the row line taller than one text line.
  // U72-05 puts 0.25 rem block padding around that line, so the outer row is the line plus
  // its padding and borders, and nothing else.
  expect(Math.abs(layout.lineBox - layout.line), JSON.stringify(layout)).toBeLessThanOrEqual(1)
  expect(Math.abs(layout.height - layout.frame - layout.line), JSON.stringify(layout)).toBeLessThanOrEqual(1)
})

test('U72-28 tool-row caret rotates 180 degrees only while open', async ({ page, capture }) => {
  const scope = await openDetailsChat(page, capture)
  const row = await phrase(page, scope, 'lookup one')
  await rotation(row.locator('.chat-tool-row__caret'), false)
  await expand(row)
  await rotation(row.locator('.chat-tool-row__caret'), true)
  await expect(row.locator(D.panel)).toBeVisible()
  await row.locator(D.toggle).click()
  await rotation(row.locator('.chat-tool-row__caret'), false)
  await expect(row.locator(D.panel)).toBeHidden()
})

test.describe('coarse pointer', () => {
  // Playwright supports isMobile only in Chromium and WebKit, so Firefox runs with hasTouch only.
  // The test asserts (pointer: coarse) and the absence of hover styling in each browser.
  test.use({ hasTouch: true, isMobile: async ({ browserName }, use) => use(browserName !== 'firefox'), viewport: { width: 390, height: 844 } })
  test('U72-27 U72-30 coarse-pointer target is 44 px and a tap does not apply hover styling', async ({ page, capture }) => {
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true)
    expect(await page.evaluate(() => matchMedia('(hover: hover)').matches)).toBe(false)
    const scope = await openDetailsChat(page, capture)
    await phrase(page, scope, 'many tools')
    const row = scope.locator(D.row).first()
    const untouched = scope.locator(D.row).nth(1)
    const toggle = row.locator(D.toggle)
    const bounds = await measure(toggle)
    expect(Math.abs(bounds.bounds.width - 44)).toBeLessThanOrEqual(0.5)
    expect(Math.abs(bounds.bounds.height - 44)).toBeLessThanOrEqual(0.5)
    const paint = (node: Element) => {
      const style = getComputedStyle(node)
      return { background: style.backgroundColor, color: style.color }
    }
    const baseline = await untouched.locator(D.toggle).evaluate(paint)
    expect(await toggle.evaluate(paint)).toEqual(baseline)
    await toggle.tap()
    // Do not move the mouse or tap elsewhere after activation.
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(await toggle.evaluate(paint)).toEqual(await untouched.locator(D.toggle).evaluate(paint))
    expect(await toggle.evaluate(paint)).toEqual(baseline)
  })
})

test('U72-34 a name stays on one line until it is wider than the row, then wraps inside the row', async ({ page, capture }) => {
  const frames = new RecoveryFrames()
  await frames.install(page)
  const scope = await openDetailsChat(page, capture)
  await page.setViewportSize({ width: 390, height: 844 })
  const normal = await phrase(page, scope, 'lookup one')
  const line = async (name: Locator) => name.evaluate(node => ({ height: node.getBoundingClientRect().height, line: Number.parseFloat(getComputedStyle(node).lineHeight) }))
  const ordinary = await line(normal.locator('.chat-tool-row__name'))
  expect(ordinary.height).toBeLessThanOrEqual(ordinary.line + 1)
  const stored = (await detailRows(page))[0]
  const id = `${stored.message_id}-long-name`
  const name = 'measurement_tool_name_'.repeat(60)
  // No long-name fixture exists. Inject facade frames with real descriptors,
  // through RecoveryFrames, instead of altering layout styles or adding a tool.
  const data = { function_name: name, details: stored.details, details_revision: stored.details_revision }
  frames.inject(await sessionIdOf(page), id, { ...data, type: 'function_start' })
  frames.inject(await sessionIdOf(page), id, { ...data, type: 'function_success', duration_ms: 1 })
  const row = scope.locator(`${D.row}[data-message-id="${id}"]`)
  await expect(row.locator('.chat-tool-row__name')).toHaveText(name)
  const lines = await row.locator('.chat-tool-row__name').evaluate((node) => {
    const range = node.ownerDocument.createRange()
    range.selectNodeContents(node)
    return new Set(Array.from(range.getClientRects()).map(rect => Math.round(rect.top))).size
  })
  // Spec 7.2: the name may wrap only because it is wider than the whole row. The row and its
  // line must not overflow, and the name box must hold all of its text (nothing is cut off).
  await expectRowFits(row)
  await expectHoldsText(row.locator('.chat-tool-row__name'), 'over-wide name')
  expect(lines, 'the over-wide name wraps').toBeGreaterThan(1)

  // The same name on a row with a note ("Outcome unknown"). The name wraps beside the note,
  // and the note keeps at least 4em of its own, so it is never pushed to zero width.
  const noted = `${stored.message_id}-long-name-note`
  frames.inject(await sessionIdOf(page), noted, { ...data, type: 'function_start' })
  frames.inject(await sessionIdOf(page), noted, { ...data, type: 'function_error', outcome: 'unknown', error: 'Details are not available for this step.', duration_ms: null })
  const notedRow = scope.locator(`${D.row}[data-message-id="${noted}"]`)
  await expect(notedRow).toHaveAttribute('data-status', 'unknown')
  await expect(notedRow.locator(D.note)).toBeVisible()
  const note = await notedRow.locator(D.note).evaluate(node => ({ width: node.getBoundingClientRect().width, em: Number.parseFloat(getComputedStyle(node).fontSize) }))
  expect(note.width, `the note keeps 4em beside an over-wide name: ${JSON.stringify(note)}`).toBeGreaterThanOrEqual(4 * note.em - 1)
  await expectRowFits(notedRow)
  await expectHoldsText(notedRow.locator('.chat-tool-row__name'), 'over-wide name beside a note')
  await expectHoldsText(notedRow.locator(D.note), 'note beside an over-wide name')
})

test('U72-34 U72-35 a wrapped note keeps a fitting name on one line and the caret in the first line box', async ({ page, capture }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const { scope, row: card } = await approvalState(page, capture, 'pending')
  await settle(card)
  await action(card, 'reason').click()
  const reason = 'Use the staging record instead. Verify the record owner and compare all available fields before requesting approval again. '.repeat(3)
  await card.locator(SEL.reasonInput).fill(reason)
  await decideWhenArmed(card, 'send-reason')
  await idle(scope)
  const row = scope.locator(`${D.row}[data-decision="denied"]`).last()
  await expect(row.locator(D.note)).toBeVisible()
  const value = await row.evaluate((node) => {
    const note = node.querySelector('.chat-tool-row__note')!
    const range = node.ownerDocument.createRange()
    range.selectNodeContents(note)
    const rects = Array.from(range.getClientRects())
    const top = Math.min(...rects.map(rect => rect.top))
    const caret = node.querySelector('.chat-tool-row__caret')!.getBoundingClientRect()
    const name = node.ownerDocument.createRange()
    name.selectNodeContents(node.querySelector('.chat-tool-row__name')!)
    return { lines: new Set(rects.map(rect => Math.round(rect.top))).size, nameLines: new Set(Array.from(name.getClientRects()).map(rect => Math.round(rect.top))).size, top, bottom: top + Number.parseFloat(getComputedStyle(note).lineHeight), centre: (caret.top + caret.bottom) / 2 }
  })
  expect(value.lines, 'the fixture must actually exercise a wrapped note').toBeGreaterThanOrEqual(2)
  // U72-34, spec 7.2: the note wraps inside its own box. The name fits the row, so it stays on one line.
  expect(value.nameLines, `the name stays on one line: ${JSON.stringify(value)}`).toBe(1)
  expect(value.centre, `caret centre is in the first line box: ${JSON.stringify(value)}`).toBeGreaterThanOrEqual(value.top)
  expect(value.centre, `caret centre is in the first line box: ${JSON.stringify(value)}`).toBeLessThanOrEqual(value.bottom)
  await expectRowFits(row)
  await expectHoldsText(row.locator('.chat-tool-row__name'), 'name beside a wrapped note')
  await expectHoldsText(row.locator(D.note), 'wrapped note')
})

test('U72-33 U72-34 the auto-approved label keeps its room beside an over-wide name', async ({ page, capture }) => {
  const frames = new RecoveryFrames()
  await frames.install(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const { row } = await approvalState(page, capture, 'auto')
  await expect(row.locator('.chat-tool-row__auto-text')).toHaveText('Auto-approved')
  const id = (await row.getAttribute('data-message-id'))!
  const stored = (await detailRows(page)).find(item => item.message_id === id)!
  // The real auto-approved call, renamed by a facade frame with its stored descriptors.
  const name = 'measurement_tool_name_'.repeat(60)
  frames.inject(await sessionIdOf(page), id, { type: 'function_success', function_name: name, outcome: null, details: stored.details, details_revision: stored.details_revision, duration_ms: stored.metadata.duration_ms ?? null })
  await expect(row.locator('.chat-tool-row__name')).toHaveText(name)
  await expect(row.locator('.chat-tool-row__auto-text')).toHaveText('Auto-approved')
  const value = await row.evaluate((node) => {
    const auto = node.querySelector('.chat-tool-row__auto')!.getBoundingClientRect()
    const toggle = node.querySelector('.chat-tool-row__toggle')!.getBoundingClientRect()
    return { autoLeft: auto.left, autoRight: auto.right, width: auto.width, toggleLeft: toggle.left, toggleRight: toggle.right, em: Number.parseFloat(getComputedStyle(node.querySelector('.chat-tool-row__auto')!).fontSize), rtl: getComputedStyle(node).direction === 'rtl' }
  })
  const text = JSON.stringify(value)
  expect(value.width, `the label keeps 4em beside an over-wide name: ${text}`).toBeGreaterThanOrEqual(4 * value.em - 1)
  // The label ends before the toggle starts: it never runs under the toggle.
  if (value.rtl)
    expect(value.autoLeft, `the label does not overlap the toggle: ${text}`).toBeGreaterThanOrEqual(value.toggleRight - 0.5)
  else
    expect(value.autoRight, `the label does not overlap the toggle: ${text}`).toBeLessThanOrEqual(value.toggleLeft + 0.5)
  await expectRowFits(row)
  await expectHoldsText(row.locator('.chat-tool-row__name'), 'over-wide name beside the auto label')
  await expectHoldsText(row.locator('.chat-tool-row__auto-text'), 'auto label beside an over-wide name')
})

test('U72-36 opened panel is below the row line and spans the tile content width', async ({ page, capture }) => {
  const scope = await openDetailsChat(page, capture)
  const row = await phrase(page, scope, 'lookup one')
  await expand(row)
  const value = await row.evaluate((node) => {
    const style = getComputedStyle(node)
    const line = node.querySelector('.chat-tool-row__line')!.getBoundingClientRect()
    const panel = node.querySelector('.chat-tool-row__panel')!.getBoundingClientRect()
    const tile = node.getBoundingClientRect()
    const contentLeft = tile.left + node.clientLeft + Number.parseFloat(style.paddingLeft)
    const contentWidth = node.clientWidth - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
    return { lineBottom: line.bottom, panelTop: panel.top, panelWidth: panel.width, contentWidth, panelLeft: panel.left, panelRight: panel.right, contentLeft, contentRight: contentLeft + contentWidth }
  })
  // The tile contains both the row line and the panel; its bottom is not the
  // header's bottom. Spec 7.2 line 412 places the panel below that row line.
  expect(value.panelTop).toBeGreaterThanOrEqual(value.lineBottom)
  expect(Math.abs(value.panelWidth - value.contentWidth)).toBeLessThanOrEqual(1)
  expect(Math.abs(value.panelLeft - value.contentLeft), 'panel starts at the tile content edge').toBeLessThanOrEqual(1)
  expect(Math.abs(value.panelRight - value.contentRight), 'panel ends at the tile content edge').toBeLessThanOrEqual(1)
})

test('U72-46 opened panel has a computed 32 rem limit and internal scrolling', async ({ page, capture }) => {
  const scope = await openDetailsChat(page, capture)
  const row = await phrase(page, scope, 'big result')
  await expand(row)
  await row.locator(D.viewAll).click()
  await expect(row.locator(D.viewAll)).toHaveCount(0)
  await expect(row.locator('[part="tool-panel-result"] pre')).toContainText('0123456789abcdefghij'.repeat(1024))
  // Spec 7.2 line 412: the panel stops at 32 rem. The long result scrolls inside it, in its own
  // value box, so the headings and actions around the value stay in view.
  await scrollLimit(row.locator(`${D.panel} > .chat-tool-panel`), 32, row.locator('[part="tool-panel-result"] pre'))
})

for (const theme of ['light', 'dark'] as const) {
  test(`U72-65 forced colors expose a 1 px solid key-hint border in ${theme}`, async ({ page, capture, browserName }) => {
    // Under emulation WebKit matches (forced-colors: active) but does not force colors, so the
    // transparent border stays transparent (alpha 0 in light and dark). Safari has no forced
    // colors mode.
    test.skip(browserName === 'webkit', 'WebKit does not force colors under forced-colors emulation')
    await openDetailsChat(page, capture)
    await useTheme(page, theme)
    await page.emulateMedia({ forcedColors: 'active' })
    expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true)
    const { scope, row } = await approvalState(page, capture, 'pending')
    try {
      const key = row.locator('.chat-approval-key').first()
      await expect(key).toBeVisible()
      const borders = await key.evaluate((node) => {
        const style = getComputedStyle(node)
        const canvas = node.ownerDocument.createElement('canvas')
        canvas.width = canvas.height = 1
        const ctx = canvas.getContext('2d')!
        return ['top', 'right', 'bottom', 'left'].map((side) => {
          ctx.clearRect(0, 0, 1, 1)
          ctx.fillStyle = style.getPropertyValue(`border-${side}-color`)
          ctx.fillRect(0, 0, 1, 1)
          return { width: style.getPropertyValue(`border-${side}-width`), style: style.getPropertyValue(`border-${side}-style`), alpha: ctx.getImageData(0, 0, 1, 1).data[3] }
        })
      })
      for (const border of borders) {
        expect(border.width).toBe('1px')
        expect(border.style).toBe('solid')
        expect(border.alpha).toBeGreaterThan(0) // U72-65, spec 7.2 line 420.
      }
    }
    finally {
      await scope.locator(SEL.stop).click()
      await idle(scope)
      await page.emulateMedia({ forcedColors: 'none' })
    }
  })
}

test('T10-28 fifty arriving tool rows retain composer focus and reader position after every batch', async ({ page, capture }, info) => {
  await page.setViewportSize({ width: 390, height: 800 })
  // Preserve the existing fixture and serialize its real function frames, as
  // the existing 50-row test does. Function frames wait until the monitor is in
  // place, then arrive 300 ms apart. No row or batch is generated by this test.
  const frames = new RecoveryFrames(300)
  await frames.install(page)
  const scope = await openDetailsChat(page, capture)
  for (let n = 0; n < 5; n++) await phrase(page, scope, 'many tools')
  const previous = await scope.locator(D.row).count()
  const list = scope.locator('.chat-message-list')
  const composer = scope.locator(SEL.textarea)
  frames.hold()
  try {
    await sendMessage(scope, `fifty calls #${newTag()}`)
    await composer.focus()
    await expect(composer).toBeFocused()
  }
  catch (error) {
    frames.release()
    throw error
  }
  const monitor = await list.evaluateHandle((node, composerSelector) => {
    const parent = (element: Element): Element | null => {
      if (element.parentElement)
        return element.parentElement
      const root = element.getRootNode()
      return 'host' in root ? (root as ShadowRoot).host : element.ownerDocument.defaultView?.frameElement ?? null
    }
    let scroll: Element | null = node
    while (scroll && !(/auto|scroll/.test(scroll.ownerDocument.defaultView!.getComputedStyle(scroll).overflowY) && scroll.scrollHeight > scroll.clientHeight)) scroll = parent(scroll)
    if (!scroll)
      throw new Error('No overflowing reader container')
    const scroller = scroll
    const reversed = scroller.ownerDocument.defaultView!.getComputedStyle(scroller).flexDirection === 'column-reverse'
    const distance = (scroller.scrollHeight - scroller.clientHeight) / 3
    scroller.scrollTop = reversed ? -distance : distance
    scroller.dispatchEvent(new Event('scroll'))
    const find = (root: Document | ShadowRoot): Element | null => {
      const local = root.querySelector(composerSelector)
      if (local)
        return local
      for (const element of root.querySelectorAll('*')) {
        if (element.shadowRoot) {
          const result = find(element.shadowRoot)
          if (result)
            return result
        }
        if (element.tagName === 'IFRAME') {
          const document = (element as HTMLIFrameElement).contentDocument
          if (document) {
            const result = find(document)
            if (result)
              return result
          }
        }
      }
      return null
    }
    const composer = find(node.ownerDocument)
    if (!composer)
      throw new Error('Composer is not in the reader realm')
    const sample = () => {
      let active = composer.ownerDocument.activeElement
      while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement
      return { count: node.querySelectorAll('.chat-tool-row').length, top: scroller.scrollTop, offset: reversed ? scroller.scrollHeight - scroller.clientHeight + scroller.scrollTop : scroller.scrollTop, focused: active === composer || (!!active && composer.contains(active)) }
    }
    const before = sample()
    const batches: ReturnType<typeof sample>[] = []
    const observer = new MutationObserver(() => {
      batches.push(sample())
    })
    observer.observe(node, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-status'] })
    // Focus can leave and return between two mutation samples. Count every loss.
    let blurs = 0
    const lost = () => {
      blurs++
    }
    composer.addEventListener('focusout', lost)
    return { before, finish: () => {
      observer.disconnect()
      composer.removeEventListener('focusout', lost)
      return { before, batches, blurs, after: sample() }
    } }
  }, SEL.textarea).finally(() => frames.release())
  interface Sample { count: number, top: number, offset: number, focused: boolean }
  let samples!: { before: Sample, batches: Sample[], blurs: number, after: Sample }
  try {
    await expect(scope.locator(D.row)).toHaveCount(previous + 50, { timeout: 60_000 })
    await idle(scope)
  }
  finally {
    samples = await monitor.evaluate(value => value.finish())
    await monitor.dispose()
    await info.attach('focus-and-scroll-batches.json', { body: JSON.stringify(samples, null, 2), contentType: 'application/json' })
  }
  expect(samples.before.focused).toBe(true)
  expect(Math.abs(samples.before.top), 'reader starts away from latest messages').toBeGreaterThan(2)
  expect(samples.before.count, 'monitor starts before any of the 50 rows arrives').toBe(previous)
  expect(samples.batches.some(sample => sample.count > previous && sample.count < previous + 50), 'measure intermediate arrival batches').toBe(true)
  expect(samples.after.count).toBe(previous + 50)
  expect(samples.blurs, 'composer never lost focus while the rows arrived').toBe(0)
  for (const sample of [...samples.batches, samples.after]) {
    expect(sample.focused, `composer focus at ${sample.count} rows`).toBe(true)
    expect(Math.abs(sample.offset - samples.before.offset), `reader offset at ${sample.count} rows`).toBeLessThanOrEqual(2)
  }
  await expect(composer).toBeFocused()
})
