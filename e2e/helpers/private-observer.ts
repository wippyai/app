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

/**
 * The `reasoning` object of an assistant step without thinking, as JSON text: exactly the
 * members `"duration_ms": null` and `"kind": "none"`, in either order. The match works on the
 * raw text, so a payload is never parsed: parsing would drop the earlier of two duplicate keys
 * and could hide a private value from the scan. The name must start a member: only `{` or `,`
 * (and spaces) may come before its quote, so an escaped quote inside another name or inside a
 * string value cannot start a match.
 */
const EMPTY_REASONING = /(?<=[{,]\s*)"reasoning"\s*:\s*\{\s*(?:"duration_ms"\s*:\s*null\s*,\s*"kind"\s*:\s*"none"|"kind"\s*:\s*"none"\s*,\s*"duration_ms"\s*:\s*null)\s*\}/g

/**
 * Fail when a complete payload contains a forbidden value. With `allowEmptyReasoning`, an
 * empty `reasoning` object (see `EMPTY_REASONING`) is replaced before the scan. Session 0.9.0
 * adds that content-free object to assistant rows, and its `duration_ms` is thinking time,
 * not tool time. Any other `"duration_ms"` still fails.
 */
export function expectNoPrivateValues(payloads: unknown[], forbidden: string[], options: { allowEmptyReasoning?: boolean } = {}) {
  for (const [index, payload] of payloads.entries()) {
    const raw = typeof payload === 'string' ? payload : JSON.stringify(payload)
    const text = options.allowEmptyReasoning ? raw.replace(EMPTY_REASONING, '"reasoning":"none"') : raw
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

/**
 * The live reply text of one turn, rebuilt from complete topic payloads. Live events name the
 * reply by the `response_id` of `response_started` (the topic's message segment), not by the
 * persisted assistant row's `message_id`, so the turn is found through its user message id.
 */
export function liveReplyText(payloads: string[], userMessageId: string) {
  const events = payloads.map(value => JSON.parse(value) as { topic?: string, data?: Record<string, any> })
  const responses = new Set(events
    .filter(event => event.data?.type === 'response_started' && event.data.message_id === userMessageId)
    .map(event => `:message:${event.data!.response_id}`))
  return events
    .filter(event => event.data?.type === 'content' && [...responses].some(suffix => event.topic?.endsWith(suffix)))
    .map(event => String(event.data!.content ?? ''))
    .join('')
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
