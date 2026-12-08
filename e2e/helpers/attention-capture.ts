import { test as base } from './capture'

/** Include observer tabs and the parent harness in the same teardown assertion. */
export const test = base.extend<{ attentionCapture: void }>({
  attentionCapture: [async ({ page, context, capture }, use) => {
    capture.watchSockets(page)
    let tab = 0
    const watch = (page: import('@playwright/test').Page) => {
      capture.watch(page, `attention-tab-${++tab}`)
      capture.watchSockets(page)
    }
    context.on('page', watch)
    await use()
    context.off('page', watch)
  }, { auto: true }],
})

export { expect } from './capture'
