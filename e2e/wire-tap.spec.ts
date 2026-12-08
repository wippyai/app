import { expect, test } from '@playwright/test'
import { availabilityWireTapInit } from './helpers/availability-wire'

for (const installations of [1, 2]) {
  test(`availability wire tap forwards every frame unchanged with ${installations} installation(s)`, async ({ page }) => {
    // One init script guarantees that the stub exists before the real shared tap.
    await page.addInitScript({ content: `
      window.__wireTapCalls = []
      WebSocket.prototype.send = function (data) {
        window.__wireTapCalls.push({ socket: this, data })
      }
      const install = ${availabilityWireTapInit.toString()}
      for (let index = 0; index < ${installations}; index++)
        install()
    ` })
    await page.goto('about:blank')
    const result = await page.evaluate(() => {
      const wire = window as any
      const socket = Object.create(WebSocket.prototype) as WebSocket
      const availability = { groups: { reads: { available: true } } }
      const otherAvailability = { groups: { reads: { available: false } } }
      const frames = [
        'heartbeat',
        'null',
        JSON.stringify({ type: 'other', data: { command: 'attention_availability', availability: otherAvailability } }),
        JSON.stringify({ type: 'session_command', data: { command: 'other', availability: otherAvailability } }),
        JSON.stringify({ type: 'session_command', data: { command: 'attention_availability', availability } }),
        new ArrayBuffer(3),
        new Uint8Array([1, 2, 3]),
        new Blob(['binary']),
      ]
      const captured = []
      for (const data of frames) {
        socket.send(data)
        captured.push(structuredClone(wire.__availabilityLatest ?? null))
      }
      const calls: Array<{ socket: WebSocket, data: unknown }> = wire.__wireTapCalls
      return {
        callCount: calls.length,
        unchanged: frames.map((data, index) => calls[index]?.data === data),
        sameSocket: calls.every(call => call.socket === socket),
        captured,
      }
    })
    expect(result.callCount).toBe(8)
    expect(result.unchanged).toEqual(Array(8).fill(true))
    expect(result.sameSocket).toBe(true)
    const availability = { groups: { reads: { available: true } } }
    expect(result.captured).toEqual([null, null, null, null, availability, availability, availability, availability])
  })
}
