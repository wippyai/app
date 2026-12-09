import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { AGENTS, approveWhenArmed, cards, D, detailRows, expect, gate, idle, MASK, newTag, openDetailsChat, SEL, sendMessage, sessionRead, settleBeforeReload, SUMMARY_AGENT, test } from './helpers/call-details'

gate('old-host')

// Same exact top-document login stylesheet exemption as tool-approval-old-host.
const LOGIN_PAGE_PINS = new Set(['src/app/api/login.jet', 'static/login.html'].flatMap(file =>
  Array.from(readFileSync(resolve(__dirname, '..', file), 'utf8').matchAll(/href="(https:\/\/web-host\.wippy\.ai\/webcomponents-1\.0\.\d+\/[^"]+)"/g), match => match[1])))

test('C9-02 Host 1.0.72: below-full View all arguments shows no arguments or error', async ({ page, capture }) => {
  const versions = new Set<string>()
  const localBundles: string[] = []
  page.on('request', (request) => {
    if (request.frame() === page.mainFrame() && LOGIN_PAGE_PINS.has(request.url()))
      return
    const match = request.url().match(/web-host\.wippy\.ai\/webcomponents-(1\.0\.\d+)/)
    if (match)
      versions.add(match[1])
    if (/^https?:\/\/(?:localhost|127\.0\.0\.1):5173\//.test(request.url()))
      localBundles.push(request.url())
  })
  const scope = await openDetailsChat(page, capture, SUMMARY_AGENT)
  await expect.poll(() => Array.from(versions)).toEqual(['1.0.72'])
  await sendMessage(scope, `approve one #${newTag()}`)
  const card = cards(scope)
  await expect(card).toBeVisible()
  // The pending masked preview is allowed below full. The legacy action must
  // not obtain the full arguments from REST, even while the preview is visible.
  await card.getByRole('button', { name: /^Details/ }).click()
  await card.getByRole('button', { name: 'View all arguments', exact: true }).click()
  const viewer = card.locator('.chat-approval__all-arguments')
  await expect(viewer).toBeVisible()
  await expect(viewer.getByRole('status')).toHaveText('The full arguments are not available.')
  await expect(viewer.locator('pre')).toHaveCount(0)
  await expect(viewer).not.toContainText(/rec-|record|error|failed/i)
  const stored = (await detailRows(page))[0]
  expect(stored.details.arguments.level).toBe('summary')
  expect(stored.data).toBeNull()
  expect(stored.details.arguments.has_full).toBe(false)
  await expect(scope.locator(`${D.toggle},${D.panel}`)).toHaveCount(0)
  await approveWhenArmed(card)
  await idle(scope)
  await capture.idle()
  expect(capture.problems(), 'no console, page or network error from the legacy action').toEqual([])
  expect(Array.from(versions)).toEqual(['1.0.72'])
  expect(localBundles).toEqual([])
})

test('Host 1.0.72 only: legacy badges, approval cards, masked arguments and no private call', async ({ page, capture }) => {
  expect(LOGIN_PAGE_PINS.size).toBeGreaterThan(0)
  const versions = new Set<string>()
  const localBundles: string[] = []
  page.on('request', (request) => {
    if (request.frame() === page.mainFrame() && LOGIN_PAGE_PINS.has(request.url()))
      return
    const match = request.url().match(/web-host\.wippy\.ai\/webcomponents-(1\.0\.\d+)/)
    if (match)
      versions.add(match[1])
    if (/^https?:\/\/(?:localhost|127\.0\.0\.1):5173\//.test(request.url()))
      localBundles.push(request.url())
  })
  const scope = await openDetailsChat(page, capture, AGENTS.standard)
  await expect.poll(() => Array.from(versions)).toEqual(['1.0.72'])
  await sendMessage(scope, `approve one #${newTag()}`)
  await expect(cards(scope)).toHaveCount(1)
  await approveWhenArmed(cards(scope))
  await idle(scope)
  await expect(scope.locator('.chat-approval-decided')).toHaveCount(1)
  await sendMessage(scope, `masked email #${newTag()}`)
  await expect(scope.getByText('The details fixture finished.', { exact: true })).toBeVisible()
  await idle(scope)
  await expect(scope.locator(SEL.toolChip).filter({ hasText: 'Save masked email' })).toHaveCount(1)
  const rows = await detailRows(page)
  const masked = rows.find(row => row.metadata.function_name === 'masked_email')!
  expect(masked.data).toContain(MASK)
  // 1.0.72 displays masked text in its existing approval argument viewer.
  await sendMessage(scope, `masked approval #${newTag()}`)
  await expect(cards(scope)).toContainText(MASK)
  await approveWhenArmed(cards(scope))
  await idle(scope)
  const decided = scope.locator('.chat-approval-decided').filter({ hasText: 'Approve masked email' })
  // Host 1.0.72 has no data-approval-action attributes; its toggle is a button named "Details".
  await decided.getByRole('button', { name: /^Details/ }).click()
  // 1.0.72's decided Details lists tool, decision and time only; it never shows arguments.
  await expect(decided).toContainText('Approved by you')
  await expect(decided).not.toContainText('b3-writeonly-41c9@example.test')
  await expect(scope.locator(`${D.toggle},${D.panel}`)).toHaveCount(0)
  await sendMessage(scope, `private details #${newTag()}`)
  await expect.poll(async () => (await detailRows(page)).length).toBe(3)
  await idle(scope)
  await expect(scope.getByText('B3 private details sentinel')).toHaveCount(0)
  await sessionRead(page, 'get')
  await settleBeforeReload(capture)
  await page.reload()
  await expect(scope.locator(SEL.textarea)).toBeVisible()
  expect(Array.from(versions)).toEqual(['1.0.72'])
  expect(localBundles).toEqual([])
})
