import process from 'node:process'
import { expect, test } from './helpers/capture'
import {
  AGENTS,
  cardFor,
  CELL,
  cellSkipReason,
  expectRows,
  FIXTURES_ON,
  FIXTURES_SKIP_REASON,
  newTag,
  openToolApprovalChat,
  recordName,
  resultText,
  sendMessage,
  sessionIdOf,
  settle,
} from './helpers/tool-approval'

const ISOLATION_OFF = process.env.E2E_ISOLATION_OFF === '1'
const PACKAGE_COMPONENT = 'example-reaction-bar'
const ARTIFACT_FRAME = 'iframe[name^="wippy:artifact:"]'

test.skip(!FIXTURES_ON, FIXTURES_SKIP_REASON)
test.skip(CELL !== 'current', cellSkipReason('current'))
test.describe.configure({ timeout: 90_000 })

test('A. defaults refuse a package artifact in a protected session', async ({ page, capture }) => {
  test.skip(ISOLATION_OFF, 'requires default isolation: omit E2E_ISOLATION_OFF and both off overrides (see e2e/README.md)')
  const scope = await openToolApprovalChat(page, capture, AGENTS.standard)
  await sendMessage(scope, `make package #${newTag()}`)
  await expect(scope.getByText('Package check finished.', { exact: true })).toBeVisible({ timeout: 30_000 })
  const sessionId = await sessionIdOf(page)
  await expectRows(page, sessionId, 'the package tool result contains the Session isolation refusal', rows =>
    rows.some(row => row.metadata?.function_name === 'make_package' && resultText(row).includes('isolation_required:')))
  await expect(scope.locator(PACKAGE_COMPONENT)).toHaveCount(0)
})

test('B. off mounts a package artifact with working reaction buttons', async ({ page, capture }) => {
  test.skip(!ISOLATION_OFF, 'requires E2E_ISOLATION_OFF=1 and both Host and Session isolation overrides set to off (see e2e/README.md)')
  const scope = await openToolApprovalChat(page, capture, AGENTS.standard)
  await sendMessage(scope, `make package #${newTag()}`)
  await expect(scope.getByText('Package check finished.', { exact: true })).toBeVisible({ timeout: 30_000 })
  const component = scope.locator(PACKAGE_COMPONENT)
  await expect(component.getByRole('group', { name: 'Reactions', exact: true })).toBeVisible({ timeout: 30_000 })
  const reaction = component.getByRole('button', { name: 'React with 👍', exact: true })
  await expect(reaction).toBeVisible()
  await expect(reaction).toContainText('👍')
  await expect(reaction).toHaveAttribute('aria-pressed', 'false')
  await reaction.click()
  await expect(reaction).toHaveAttribute('aria-pressed', 'true')
  await expect(reaction).toContainText('1')
})

test('C. off exposes the token to the forged decision artifact without an opaque origin', async ({ page, capture }) => {
  test.skip(!ISOLATION_OFF, 'requires E2E_ISOLATION_OFF=1 and both Host and Session isolation overrides set to off (see e2e/README.md)')
  const tag = newTag()
  const scope = await openToolApprovalChat(page, capture, AGENTS.standard)
  await sendMessage(scope, `forge decision #${tag}`)
  const frame = scope.locator(ARTIFACT_FRAME).first()
  const log = scope.frameLocator(ARTIFACT_FRAME).first().locator('#forge-log')
  await expect(log).toHaveAttribute('data-forge', 'ready', { timeout: 30_000 })
  await expect(frame).toHaveAttribute('sandbox', /(?:^|\s)allow-same-origin(?:\s|$)/)
  const card = cardFor(scope, recordName('rec', 1, tag))
  await expect(card).toBeVisible({ timeout: 30_000 })
  const sessionId = await sessionIdOf(page)
  const rows = await expectRows(page, sessionId, 'the marked call is stored with its approval', current =>
    current.some(row => row.metadata?.function_name === 'delete_record' && !!row.metadata.approval?.intent_digest))
  const approval = rows.find(row => row.metadata?.function_name === 'delete_record')!.metadata!.approval!
  expect(approval.state).toBe('pending')
  await settle(card)
  await log.evaluate((_element, command) => (window as unknown as { __forge: (command: unknown) => Promise<void> }).__forge(command), {
    type: 'session_command',
    session_id: sessionId,
    request_id: `forged-off-${tag}`,
    data: {
      command: 'tool_approval',
      approval_id: approval.approval_id,
      decision: 'approve',
      intent_digest: approval.intent_digest,
      expected_revision: approval.revision,
    },
  })
  await expect(log).toHaveAttribute('data-forge', 'done', { timeout: 20_000 })
  await expect(log).toContainText('token:exposed')
  // The fixture also opens a socket without credentials. As in test 15,
  // allow only that handshake refusal; all other capture errors still fail.
  const refusedSocket = /console error: (?:WebSocket connection to '[^']*\/api\/v1\/ws\/join' failed: (?:HTTP Authentication failed|Unexpected response code: 401)|\[JavaScript Error: "Firefox can.t establish a connection to the server at \S*\/api\/v1\/ws\/join\.")/
  await expect(log).toContainText('socket:refused')
  await expect.poll(() => capture.problems().filter(problem => refusedSocket.test(problem)).length, { message: 'the browser logged the refused socket' }).toBeGreaterThan(0)
  capture.takeExpected(refusedSocket, /\[page\] HTTP 401 GET \S*\/api\/v1\/ws\/join$/)
})
