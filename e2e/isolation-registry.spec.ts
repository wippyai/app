import process from 'node:process'
import { expect, test } from './helpers/capture'
import {
  AGENTS,
  CELL,
  cellSkipReason,
  expectRows,
  FIXTURES_ON,
  FIXTURES_SKIP_REASON,
  newTag,
  openToolApprovalChat,
  resultText,
  sendMessage,
  sessionIdOf,
} from './helpers/tool-approval'

// Protected sessions with default isolation (Web Host 1.0.78). The app registry is the trust source: registered component
// tags mount with their declared attributes, and a view_ref renders its
// registered page with the user's token. Everything else stays isolated.
const ISOLATION_OFF = process.env.E2E_ISOLATION_OFF === '1'
const REGISTERED_TAG = 'example-reaction-bar'
const UNREGISTERED_TAG = 'example-unknown-widget'
const NOTICE = 'This content cannot run isolated, so it is not shown.'
const ARTIFACT_FRAME = 'iframe[name^="wippy:artifact:"]'
// Session 0.9.11 stores component tags in protected sessions. Session 0.9.12
// refuses them again until a release that accepts them for Web Host 1.0.78.
// Set this to false when wippy.lock pins that release.
const SESSION_REFUSES_COMPONENT_TAGS = true
const COMPONENT_TAGS_SKIP_REASON = 'Session 0.9.12 to 0.9.14 refuse component tags in protected sessions'

test.skip(!FIXTURES_ON, FIXTURES_SKIP_REASON)
test.skip(CELL !== 'current', cellSkipReason('current'))
test.skip(ISOLATION_OFF, 'requires default isolation: omit E2E_ISOLATION_OFF and both off overrides (see e2e/README.md)')
test.describe.configure({ timeout: 90_000 })

async function packageTurn(page: Parameters<typeof openToolApprovalChat>[0], capture: Parameters<typeof openToolApprovalChat>[1], phrase: string) {
  const scope = await openToolApprovalChat(page, capture, AGENTS.standard)
  await sendMessage(scope, `${phrase} #${newTag()}`)
  await expect(scope.getByText('Package check finished.', { exact: true })).toBeVisible({ timeout: 30_000 })
  const sessionId = await sessionIdOf(page)
  return { scope, sessionId }
}

test('D. a registered component tag mounts in a protected session with working reaction buttons', async ({ page, capture }) => {
  test.skip(SESSION_REFUSES_COMPONENT_TAGS, COMPONENT_TAGS_SKIP_REASON)
  const { scope, sessionId } = await packageTurn(page, capture, 'make package')
  await expectRows(page, sessionId, 'the Session stored the package without a refusal', rows =>
    rows.some(row => row.metadata?.function_name === 'make_package' && !resultText(row).includes('isolation_required:')))
  const component = scope.locator(REGISTERED_TAG)
  await expect(component.getByRole('group', { name: 'Reactions', exact: true })).toBeVisible({ timeout: 30_000 })
  const reaction = component.getByRole('button', { name: 'React with 👍', exact: true })
  await expect(reaction).toHaveAttribute('aria-pressed', 'false')
  await reaction.click()
  await expect(reaction).toHaveAttribute('aria-pressed', 'true')
  await expect(reaction).toContainText('1')
  await expect(scope.getByText(NOTICE, { exact: true })).toHaveCount(0)
})

test('E. a tag that no registry entry declares shows the isolation notice', async ({ page, capture }) => {
  test.skip(SESSION_REFUSES_COMPONENT_TAGS, COMPONENT_TAGS_SKIP_REASON)
  const { scope, sessionId } = await packageTurn(page, capture, 'make unknown package')
  await expectRows(page, sessionId, 'the Session stored the package; the Host decides the tag', rows =>
    rows.some(row => row.metadata?.function_name === 'make_package' && !resultText(row).includes('isolation_required:')))
  await expect(scope.getByText(NOTICE, { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(scope.locator(UNREGISTERED_TAG)).toHaveCount(0)
})

test('F. an event-handler prop is refused by the Session', async ({ page, capture }) => {
  const { scope, sessionId } = await packageTurn(page, capture, 'make onclick package')
  await expectRows(page, sessionId, 'the package tool result contains the Session isolation refusal', rows =>
    rows.some(row => row.metadata?.function_name === 'make_package' && resultText(row).includes('isolation_required:')))
  await expect(scope.locator(REGISTERED_TAG)).toHaveCount(0)
})

test('G. a prop that the registered component does not declare shows the isolation notice', async ({ page, capture }) => {
  test.skip(SESSION_REFUSES_COMPONENT_TAGS, COMPONENT_TAGS_SKIP_REASON)
  const { scope, sessionId } = await packageTurn(page, capture, 'make extra prop package')
  await expectRows(page, sessionId, 'the Session stored the package without event props', rows =>
    rows.some(row => row.metadata?.function_name === 'make_package' && !resultText(row).includes('isolation_required:')))
  await expect(scope.getByText(NOTICE, { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(scope.locator(REGISTERED_TAG)).toHaveCount(0)
})

test('H. a view_ref renders its registered page with the user\'s token', async ({ page, capture }) => {
  const { scope } = await packageTurn(page, capture, 'make page reference')
  const frame = scope.locator(ARTIFACT_FRAME).first()
  const state = scope.frameLocator(ARTIFACT_FRAME).first().locator('#view-ref-state')
  await expect(state).toHaveAttribute('data-view-ref', 'signed-in', { timeout: 30_000 })
  await expect(frame).toHaveAttribute('sandbox', /(?:^|\s)allow-same-origin(?:\s|$)/)
})
