import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'
import { proxyRealm } from './attention-availability'

/** Record complete payloads, including messages whose type is not recognized. */
export function watchPrivateFrames(page: Page) {
  const frames: string[] = []
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => frames.push(payload.toString()))
    socket.on('framesent', ({ payload }) => frames.push(payload.toString()))
  })
  return frames
}

export function expectNoPrivateValues(payloads: unknown[], forbidden: string[]) {
  for (const [index, payload] of payloads.entries()) {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload)
    for (const value of forbidden)
      expect(text, `complete payload ${index} excludes ${value}`).not.toContain(value)
  }
}

export async function expectNoPrivateInFrames(page: Page, forbidden: string[]) {
  for (const frame of page.frames()) {
    for (const value of forbidden)
      await expect(frame.locator('body')).not.toContainText(value)
  }
}

/** Subscribe before submitting the private call; positive controls prove delivery. */
export async function subscribePrivateObserver(page: Page, sessionId: string) {
  const child = await proxyRealm(page)
  await child.evaluate(async (id) => {
    const api = await (window as any).getWippyApi()
    ;(window as any).__b10SessionPayloads = []
    const record = (message: unknown) => (window as any).__b10SessionPayloads.push(JSON.stringify(message))
    const off = [api.on(`session:${id}`, record), api.on(`session:${id}:message:*`, record)]
    ;(window as any).__b10StopObserver = () => off.forEach(unsubscribe => unsubscribe())
  }, sessionId)
  return {
    payloads: () => child.evaluate(() => (window as any).__b10SessionPayloads as string[]),
    stop: () => child.evaluate(() => (window as any).__b10StopObserver()),
  }
}
