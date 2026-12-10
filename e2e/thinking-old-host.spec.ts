import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, gate, idle, newTag, openThinkingChat, reloadThinking, runPhrase, sendMessage, T, test } from './helpers/thinking'
import { approveWhenArmed, cards } from './helpers/tool-approval'

gate('old-host')

const LOGIN_PINS = new Set(['src/app/api/login.jet', 'static/login.html'].flatMap(file => Array.from(
  readFileSync(resolve(__dirname, '..', file), 'utf8').matchAll(/href="(https:\/\/web-host\.wippy\.ai\/webcomponents-1\.0\.\d+\/[^"]+)"/g),
  match => match[1],
)))

test('Host 1.0.74 ignores provider thinking; answers, tools, approval and model-written think tags work', async ({ page, capture, thinkingWire: wire }) => {
  const versions = new Set<string>()
  const localBundles: string[] = []
  page.on('request', (request) => {
    if (request.frame() === page.mainFrame() && LOGIN_PINS.has(request.url()))
      return
    const version = request.url().match(/web-host\.wippy\.ai\/webcomponents-(1\.0\.\d+)/)?.[1]
    if (version)
      versions.add(version)
    if (/^https?:\/\/(?:localhost|127\.0\.0\.1):5173\//.test(request.url()))
      localBundles.push(request.url())
  })
  const scope = await openThinkingChat(page, capture, wire)
  const { rows } = await runPhrase(page, scope, 'think steps')
  expect(rows.filter(row => row.type === 'function')).toHaveLength(2)
  await expect(scope.locator(T.tool)).toHaveCount(2)
  await expect(scope.locator('wippy-thinking,.w-thinking')).toHaveCount(0)
  await sendMessage(scope, `approve one #${newTag()}`)
  await expect(cards(scope)).toHaveCount(1)
  await approveWhenArmed(cards(scope))
  await idle(scope)
  await expect(scope.locator('.chat-approval-decided')).toHaveCount(1)
  await reloadThinking(page, capture, scope)
  await sendMessage(scope, `think demo #${newTag()}`)
  // The answer can share a paragraph with the tag box, so match it as a substring.
  await expect(scope.getByText('The fixture record is ready.')).toBeVisible()
  await idle(scope)
  const legacy = scope.locator('.w-thinking')
  await expect(legacy).toHaveCount(1)
  await legacy.getByText('Reasoning', { exact: true }).click()
  await expect(legacy).toContainText('I will read the fixture request.')
  await expect.poll(() => [...versions]).toEqual(['1.0.74'])
  expect(localBundles).toEqual([])
})
