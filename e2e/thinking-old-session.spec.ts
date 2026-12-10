import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assertLockedVendor } from './check-vendor.cjs'
import { AGENT, assertStream, expect, gate, openThinkingChat, reloadThinking, runPhrase, T, test } from './helpers/thinking'

gate('old-session')
test.beforeAll(() => {
  expect(assertLockedVendor('session')).toBe('0.8.0')
})

test('Session 0.8.0 with thinking Host ignores provider thinking and keeps answers and tools', async ({ page, capture, thinkingWire: wire }) => {
  const lock = readFileSync(resolve(__dirname, '../wippy.lock'), 'utf8')
  expect(lock).toMatch(/name: wippy\/session\r?\n\s+version: 0\.8\.0\s/)
  const scope = await openThinkingChat(page, capture, wire, AGENT.full)
  const { rows, sessionId } = await runPhrase(page, scope, 'think steps')
  expect(rows.filter(row => row.type === 'function')).toHaveLength(2)
  await expect(scope.locator(T.tool)).toHaveCount(2)
  await expect(scope.locator(T.box)).toHaveCount(0)
  assertStream(wire, sessionId, rows, 0)
  await reloadThinking(page, capture, scope)
  await expect(scope.locator(T.tool)).toHaveCount(2)
  await expect(scope.locator(T.box)).toHaveCount(0)
})
