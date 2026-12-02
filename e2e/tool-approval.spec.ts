import type { Locator, Page } from '@playwright/test'
import type { Scope } from './helpers/tool-approval'
import { DetailsWire, idle, sessionRead } from './helpers/call-details'
import { Capture, expect, recordSentFrames, test } from './helpers/capture'
import { loginAsAdmin, pageIframeSelector } from './helpers/login'
import {
  action,
  AGENTS,
  allRanRows,
  approveWhenArmed,
  cardFor,
  cards,
  CELL,
  cellSkipReason,
  decidedLines,
  decideWhenArmed,
  expectRows,
  FIXTURES_ON,
  FIXTURES_SKIP_REASON,
  newTag,
  openToolApprovalChat,
  ranRows,
  recordName,
  resultText,
  SEL,
  sendMessage,
  sessionCapabilities,
  sessionIdOf,
  settle,
  TEXT,
  TOOL_TITLE,
  toolRows,
  withTime,
} from './helpers/tool-approval'

/**
 * Tool approval end-to-end checks (EE2-2713, scenarios 1 to 15 and 19). They
 * drive the scripted fixture agents of src/app/tool_approval_demo through the
 * facade flow: login, shell, Host chat. They never open the Host dev server
 * directly. The numbers in the test names are the scenarios of tickets 1.6.
 *
 * Needs the `current` cell: a Session with tool approval, the local Host build
 * and the fixtures profile (see e2e/README.md). Scenario 16 (old Host) and 17
 * (old Session) are in their own files, and scenario 18 is one manual run.
 *
 * Every test is checked for console and network errors when it ends, and gets
 * `console.log` and `network.log` attached (helpers/capture.ts). That is
 * scenario 19.
 */

test.skip(!FIXTURES_ON, FIXTURES_SKIP_REASON)
test.skip(CELL !== 'current', cellSkipReason('current'))
test.describe.configure({ timeout: 90_000 })

/** Starts a chat with a fixture agent, sends the phrase, and returns what a test needs. */
async function converse(page: Page, capture: Capture, agent: string, phrase: string) {
  const tag = newTag()
  const scope = await openToolApprovalChat(page, capture, agent)
  await sendMessage(scope, `${phrase} #${tag}`)
  return { tag, scope }
}

/** Host 1.0.74 keeps the decision state on the collapsed row. */
async function expectDecided(row: Locator, decision = 'approved', label = 'Approved, done', note?: string | RegExp, timeout = 20_000) {
  await expect(row).toHaveAttribute('data-decision', decision, { timeout })
  await expect(row.locator(SEL.rowIcon)).toHaveAttribute('aria-label', label, { timeout })
  await expect(row.locator(SEL.rowName)).not.toBeEmpty()
  if (note) await expect(row.locator(SEL.rowNote)).toHaveText(note)
  else await expect(row.locator(SEL.rowNote)).toHaveCount(0)
}

/** Time, decision actor and scope are available only after opening Details. */
async function expectDecisionPanel(row: Locator, text: string | RegExp = withTime('Approved by you'), scope?: string) {
  const toggle = row.locator(SEL.rowToggle)
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(row.locator(SEL.decidedDecision)).toHaveCount(0)
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(row.locator(SEL.decidedDecision)).toBeVisible()
  await expect(row.locator(SEL.decidedDecision)).toHaveText(text)
  if (scope) await expect(row.locator(SEL.rowPanel)).toContainText(scope)
}

/** Check the DOM, every captured frame and both REST projections for private names. */
async function expectPrivateInvisible(page: Page, scope: Scope, wire: DetailsWire, names: string[]) {
  const messages = await sessionRead(page, 'messages')
  const session = await sessionRead(page, 'get')
  await wire.idle()
  expect(wire.frames.length, 'the wire capture saw incoming frames').toBeGreaterThan(0)
  for (const endpoint of ['messages', 'get'])
    expect(wire.bodies.some(item => item.url.endsWith(`/${endpoint}`)), `captured REST ${endpoint}`).toBe(true)
  const dom = await scope.locator('body').innerText()
  for (const name of [...names, 'private_approval_config_invalid']) {
    expect(dom, `no private name ${name} in the chat`).not.toContain(name)
    await expect(scope.locator(`${SEL.card}, .chat-tool-row, ${SEL.grants}`).filter({ hasText: name })).toHaveCount(0)
    expect(wire.frames.join('\n'), `no private name ${name} in any WebSocket frame`).not.toContain(name)
    expect(JSON.stringify([...wire.bodies, messages, session]), `no private name ${name} in REST`).not.toContain(name)
  }
  expect(messages.messages.filter((row: { type: string }) => row.type === 'private_function'), 'no private history row').toEqual([])
  expect(wire.problems, 'captured responses have no internal disclosures').toEqual([])
}

test.describe('Tool approval, current cell', () => {
  test('cell check: the Session declares tool_approval 1', async ({ page }) => {
    await loginAsAdmin(page)
    const capabilities = await sessionCapabilities(page)
    expect(capabilities.tool_approval, 'GET /api/v1/sessions/capabilities').toBe(1)
    expect(capabilities.call_details).toBe(1)
    expect(capabilities.session_show_tool_details).toBe('full')
  })

  test('1. approve: the card shows Approved, the tool runs once, the assistant replies', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'approve one')
    const record = recordName('rec', 1, tag)
    const card = cardFor(scope, record)
    await expect(card).toBeVisible({ timeout: 20_000 })
    await expect(card).toContainText(`Run ${TOOL_TITLE.delete}`)
    const sessionId = await sessionIdOf(page)
    // The call waits: nothing ran yet.
    expect(allRanRows(await expectRows(page, sessionId, 'the call row is stored', rows => rows.length === 1))).toHaveLength(0)

    await settle(card)
    await action(card, 'approve').click()

    await expectDecided(decidedLines(scope))
    await expectDecisionPanel(decidedLines(scope))
    await expect(scope.getByText(`Done: delete_record ${record} ran.`, { exact: true })).toBeVisible({ timeout: 20_000 })
    const rows = await expectRows(page, sessionId, 'the tool ran once', current => ranRows(current, 'delete_record').length === 1)
    expect(allRanRows(rows)).toHaveLength(1)
  })

  test('2. Approve all with scope batch: one click approves three calls, the next step asks again', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.batch, 'approve three')
    const first = cardFor(scope, recordName('rec', 1, tag))
    await expect(first).toBeVisible({ timeout: 20_000 })
    for (const number of [1, 2, 3])
      await expect(cardFor(scope, recordName('rec', number, tag))).toBeVisible()
    await settle(first)
    await expect(action(first, 'approve_all')).toContainText(TEXT.approveAllBatch(3))

    await action(first, 'approve_all').click()

    // One decision, three decided lines. No grant: nothing in the chat lists one.
    await expect(decidedLines(scope)).toHaveCount(3)
    for (const row of await decidedLines(scope).all()) {
      await expectDecided(row)
      await expectDecisionPanel(row, withTime('Approved by you'), 'The 3 pending calls of this step')
    }
    await expect(scope.locator(SEL.grants)).toHaveCount(0)
    const sessionId = await sessionIdOf(page)
    await expectRows(page, sessionId, 'the three calls ran', rows => ranRows(rows, 'delete_record').length === 3)

    // The next step is a new request: it has its own pending card.
    const next = cardFor(scope, recordName('rec', 4, tag))
    await expect(next).toBeVisible({ timeout: 20_000 })
    expect(ranRows(await expectRows(page, sessionId, 'the fourth call waits', rows => rows.length === 4), 'delete_record')).toHaveLength(3)
    await settle(next)
    await action(next, 'approve').click()
    await expect(scope.getByText('Batch finished.', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expectRows(page, sessionId, 'the fourth call ran after its own approval', rows => ranRows(rows, 'delete_record').length === 4)
  })

  test('3. Approve all with scope tool: the next call runs without a card and shows Auto-approved, Revoke makes the next call ask again', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'grant tool')
    const first = cardFor(scope, recordName('inv', 1, tag))
    await expect(first).toBeVisible({ timeout: 20_000 })
    await settle(first)
    await expect(action(first, 'approve_all')).toContainText(TEXT.approveAllTool)
    await action(first, 'approve_all').click()

    // The second call of the tool runs at once: no card, the mark on its chip.
    await expect(scope.getByText('Invoices finished.', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(cardFor(scope, recordName('inv', 2, tag))).toHaveCount(0)
    await expect(scope.locator(SEL.autoApproved)).toHaveText(TEXT.autoApproved)
    await expectDecided(decidedLines(scope))
    await expectDecisionPanel(decidedLines(scope), withTime('Approved by you'), 'This tool for the rest of the session, with any arguments')
    const sessionId = await sessionIdOf(page)
    await expectRows(page, sessionId, 'both invoices ran', rows => ranRows(rows, 'send_invoice').length === 2)

    // The grants chip lists the grant. Revoke removes it, from committed server data.
    const chip = scope.locator(SEL.grantsChip)
    await expect(chip).toContainText(TEXT.grantsChip(TOOL_TITLE.invoice))
    await chip.click()
    await expect(scope.locator(SEL.grantItem)).toHaveCount(1)
    await scope.locator(SEL.grantRevoke).click()
    await expect(scope.locator(SEL.grants)).toHaveCount(0)

    // After the revoke the same tool asks again.
    await sendMessage(scope, `grant tool again #${tag}`)
    const again = cardFor(scope, recordName('inv', 3, tag))
    await expect(again).toBeVisible({ timeout: 20_000 })
    await settle(again)
    await action(again, 'approve').click()
    await expect(scope.getByText('Invoice finished.', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expectRows(page, sessionId, 'the third invoice ran after its own approval', rows => ranRows(rows, 'send_invoice').length === 3)
  })

  test('4. Approve all with scope session (second agent): later calls run without cards, except the tool that opts out', async ({ page, capture }) => {
    const wireCapture = new DetailsWire()
    wireCapture.watch(page)
    const { tag, scope } = await converse(page, capture, AGENTS.session, 'grant session')
    const first = cardFor(scope, recordName('rec', 1, tag))
    await expect(first).toBeVisible({ timeout: 20_000 })
    await settle(first)
    await expect(action(first, 'approve_all')).toContainText(TEXT.approveAllSession)
    await action(first, 'approve_all').click()
    await expectDecided(decidedLines(scope).first())
    await expectDecisionPanel(decidedLines(scope).first(), withTime('Approved by you'), 'The tools covered by the grant, for the rest of the session, with any arguments')

    // The second step has two marked calls. The session grant covers both: no cards.
    const sessionId = await sessionIdOf(page)
    await expectRows(page, sessionId, 'the grant-approved calls ran', rows => ranRows(rows, 'delete_record').length === 2 && ranRows(rows, 'send_invoice').length === 1)
    await expect(cardFor(scope, recordName('rec', 2, tag))).toHaveCount(0)
    await expect(cardFor(scope, recordName('inv', 2, tag))).toHaveCount(0)
    await expect(scope.locator(SEL.autoApproved)).toHaveText([TEXT.autoApproved, TEXT.autoApproved])

    // The third step is Wire funds, which never offers Approve all: it still asks.
    const wire = cardFor(scope, recordName('acc', 1, tag))
    await expect(wire).toBeVisible({ timeout: 20_000 })
    await settle(wire)
    await expect(action(wire, 'approve')).toBeVisible()
    await expect(action(wire, 'approve_all')).toHaveCount(0)
    await action(wire, 'approve').click()
    await expect(scope.getByText('Session grant checked.', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expectRows(page, sessionId, 'Wire funds ran after its own approval', rows => ranRows(rows, 'wire_funds').length === 1)
    await idle(scope)
    await expectPrivateInvisible(page, scope, wireCapture, ['note_internal', 'Internal note', 'write_audit', 'Write audit entry'])
  })

  test('5. Stop denial: nothing in the batch runs and the assistant stops', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'stop denial')
    const deleteCard = cardFor(scope, recordName('rec', 1, tag))
    const invoiceCard = cardFor(scope, recordName('inv', 1, tag))
    await expect(deleteCard).toBeVisible({ timeout: 20_000 })
    await expect(invoiceCard).toBeVisible()
    await decideWhenArmed(invoiceCard, 'approve')
    await expect(decidedLines(scope)).toHaveCount(1)

    // Deny the other call with Stop. The approved peer and the call that
    // needed no approval must not run either. The first decision moved this
    // card, so the click waits until the card is armed again.
    await decideWhenArmed(deleteCard, 'deny')
    await expect(decidedLines(scope)).toHaveCount(2)
    const denied = scope.locator(`${SEL.decided}[data-decision="denied"]`)
    const approvedNotRun = scope.locator(`${SEL.decided}[data-decision="approved"]`)
    await expectDecided(denied, 'denied', 'Denied')
    await expectDecisionPanel(denied, withTime('Denied by you'))
    await expectDecided(approvedNotRun, 'approved', 'Not run', /^Not run: .+/)
    const sessionId = await sessionIdOf(page)
    await expectRows(page, sessionId, 'every call of the batch is settled', rows => rows.length === 3 && rows.every(row => !['pending', 'processing'].includes(row.metadata?.status ?? 'pending')))
    await expect(scope.locator(SEL.stop)).toBeHidden({ timeout: 20_000 })
    const rows = await expectRows(page, sessionId, 'the rows are final', current => current.length === 3)
    expect(allRanRows(rows)).toHaveLength(0)
    await expect(scope.getByText('Batch finished.', { exact: true })).toHaveCount(0)
  })

  test('6. Deny with a reason: the assistant follows the reason', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'deny reason')
    const card = cardFor(scope, recordName('rec', 1, tag))
    await expect(card).toBeVisible({ timeout: 20_000 })
    await settle(card)
    await action(card, 'reason').click()
    const reason = 'Use the staging record instead'
    await card.locator(SEL.reasonInput).fill(reason)
    // Opening the reason box changes the card's measured actions, so arming
    // restarts (Host activation.ts:42-56), and a submit while unarmed is
    // ignored without a message (tool-approval-card.vue:159). The card reads its
    // layout once per animation frame, so use the same two-frame armed wait as Approve.
    await decideWhenArmed(card, 'send-reason')

    await expectDecided(decidedLines(scope), 'denied', 'Denied', `“${reason}”`)
    await expect(scope.getByText(`Following your instruction: ${reason}`, { exact: true })).toBeVisible({ timeout: 20_000 })
    const sessionId = await sessionIdOf(page)
    expect(allRanRows(await expectRows(page, sessionId, 'the denied call is settled', rows => rows.length === 1 && rows[0].metadata?.status !== 'pending'))).toHaveLength(0)
  })

  test('7. Expiry with a 30 s timeout: "Not run: request expired" and the assistant stops', async ({ page, capture }) => {
    test.setTimeout(150_000)
    const { tag, scope } = await converse(page, capture, AGENTS.expiry, 'approve one')
    await expect(cardFor(scope, recordName('rec', 1, tag))).toBeVisible({ timeout: 20_000 })

    // The only wait in the suite: the Session's own 30 s expiry. The test waits
    // for the expiry event on screen, with a bounded timeout, and does not sleep.
    await expectDecided(decidedLines(scope), 'expired', 'Not run', 'Not run: request expired', 90_000)
    await expect(cards(scope)).toHaveCount(0)
    await expect(scope.locator(SEL.stop)).toBeHidden({ timeout: 20_000 })
    const sessionId = await sessionIdOf(page)
    const rows = await expectRows(page, sessionId, 'the expired call is stored as expired', current => current.length === 1 && current[0].metadata?.approval?.state === 'expired')
    expect(allRanRows(rows)).toHaveLength(0)
    await expect(scope.getByText(/^Done: /)).toHaveCount(0)
  })

  test('8. Stop while waiting: the card shows it was stopped and nothing runs', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'approve one')
    await expect(cardFor(scope, recordName('rec', 1, tag))).toBeVisible({ timeout: 20_000 })

    await scope.locator(SEL.stop).click()

    const decision = decidedLines(scope)
    await expectDecided(decision, 'cancelled', 'Not run', 'Not run: you stopped the assistant')
    await expect(cards(scope)).toHaveCount(0)
    const sessionId = await sessionIdOf(page)
    const rows = await expectRows(page, sessionId, 'the stopped call is settled', current => current.length === 1 && current[0].metadata?.status !== 'pending')
    expect(allRanRows(rows)).toHaveLength(0)
  })

  test('9. Reload while waiting: the same card is back and still works', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'approve one')
    const record = recordName('rec', 1, tag)
    await expect(cardFor(scope, record)).toBeVisible({ timeout: 20_000 })
    const sessionId = await sessionIdOf(page)
    const before = await expectRows(page, sessionId, 'the call row is stored', rows => rows.length === 1)

    await page.reload()

    const card = cardFor(scope, record)
    await expect(card).toBeVisible({ timeout: 20_000 })
    await expect(cards(scope)).toHaveCount(1)
    await expect(card).toHaveAttribute(SEL.phaseAttr, 'ready')
    await settle(card)
    await action(card, 'approve').click()
    await expectDecided(decidedLines(scope))
    await expect(scope.getByText(`Done: delete_record ${record} ran.`, { exact: true })).toBeVisible({ timeout: 20_000 })
    const after = await expectRows(page, sessionId, 'the tool ran once', rows => ranRows(rows, 'delete_record').length === 1)
    expect(after.map(row => row.message_id), 'the card belongs to the same stored call').toEqual(before.map(row => row.message_id))
  })

  test('10. Two tabs: approving in one shows "Decided in another window" in the other', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'approve one')
    const record = recordName('rec', 1, tag)
    await expect(cardFor(scope, record)).toBeVisible({ timeout: 20_000 })
    const sessionId = await sessionIdOf(page)

    const second = await page.context().newPage()
    capture.watch(second, 'tab2')
    await second.goto(`/chat/${sessionId}`)
    const secondCard = cardFor(second, record)
    await expect(secondCard).toBeVisible({ timeout: 20_000 })

    const card = cardFor(scope, record)
    await settle(card)
    await action(card, 'approve').click()

    const elsewhere = decidedLines(second)
    await expectDecided(elsewhere)
    await expectDecisionPanel(elsewhere, 'Approved in another window')
    await expect(elsewhere.locator(SEL.decidedElsewhere)).toHaveText(TEXT.elsewhere)
    await expectDecided(decidedLines(scope))
    await expectDecisionPanel(decidedLines(scope))
    await expect(decidedLines(scope).locator(SEL.decidedElsewhere)).toHaveCount(0)
    await expect(cards(second)).toHaveCount(0)
    await expectRows(page, sessionId, 'the tool ran once', rows => ranRows(rows, 'delete_record').length === 1)
    await second.close()
  })

  test('11. Steering while waiting: "Skipped because you sent a message" and the assistant reads the message', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'approve one')
    await expect(cardFor(scope, recordName('rec', 1, tag))).toBeVisible({ timeout: 20_000 })

    // The composer stays usable while a card waits. Its placeholder says that sending skips the approval.
    const textarea = scope.locator(SEL.textarea)
    await expect(textarea).toBeEnabled()
    await expect(textarea).toHaveAttribute('placeholder', TEXT.waitingPlaceholder)
    await sendMessage(scope, `steer: use rec-2 instead #${tag}`)

    await expectDecided(decidedLines(scope), 'superseded', 'Not run', 'Not run: you sent a message')
    await expect(scope.getByText('Steering read: use rec-2 instead', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(cards(scope)).toHaveCount(0)
    const sessionId = await sessionIdOf(page)
    expect(allRanRows(await expectRows(page, sessionId, 'the superseded call is settled', rows => rows.length === 1 && rows[0].metadata?.status !== 'pending'))).toHaveLength(0)
  })

  test('12. require all: invalid private tool is invisible; public and delegation cards work', async ({ page, capture }) => {
    const wire = new DetailsWire()
    wire.watch(page)
    const { tag, scope } = await converse(page, capture, AGENTS.all, 'ask everything')
    const privateCard = cardFor(scope, recordName('audit', 1, tag))
    const delegationCard = cardFor(scope, recordName('task', 1, tag))
    const plainCard = cardFor(scope, recordName('rec', 1, tag))
    for (const card of [delegationCard, plainCard])
      await expect(card).toBeVisible({ timeout: 20_000 })
    await expect(cards(scope)).toHaveCount(2)
    await expect(privateCard).toHaveCount(0)
    const privateNames = ['write_audit', 'Write audit entry', recordName('audit', 1, tag)]
    await expectPrivateInvisible(page, scope, wire, privateNames)

    // Details of the delegation card name the agent that gets the task.
    await action(delegationCard, 'details').click()
    await expect(delegationCard).toContainText(TEXT.delegatesTo('Analyst'))

    for (const card of [delegationCard, plainCard])
      await approveWhenArmed(card)
    await expect(decidedLines(scope)).toHaveCount(2)
    for (const row of await decidedLines(scope).all()) await expectDecided(row)
    await expect(scope.getByText('Configuration-error tool did not run. Public and delegation calls ran.', { exact: true })).toBeVisible({ timeout: 40_000 })
    const sessionId = await sessionIdOf(page)
    const rows = await expectRows(page, sessionId, 'both public calls reached a terminal state', current =>
      current.length === 2 && current.every(row => !['pending', 'processing'].includes(row.metadata?.status ?? 'pending')))
    for (const row of rows) {
      expect(row.metadata?.status, `the ${row.type} call succeeded`).toBe('success')
      expect(row.metadata?.approval?.state, `the ${row.type} call was approved`).toBe('approved')
      expect(row.metadata?.approval?.disposition, `the ${row.type} call was dispatched`).toBe('dispatched')
    }
    expect(rows.filter(row => row.type === 'private_function')).toHaveLength(0)
    expect(rows.filter(row => row.type === 'delegation')).toHaveLength(1)
    expect(ranRows(rows, 'write_audit'), 'the invalid private tool never ran').toHaveLength(0)
    expect(ranRows(rows, 'lookup_record'), 'the plain tool ran once').toHaveLength(1)
    expect(resultText(rows.find(row => row.type === 'delegation')!), 'the delegation result holds the analyst\'s answer').toContain('churn is stable')
    await idle(scope)
    await expectPrivateInvisible(page, scope, wire, privateNames)
    // KNOWN PHASE 1 LIMIT, not an approval defect. The delegation makes a workflow, and its
    // state page (wippy/dataflow, "Workflow state app") renders as an artifact. A session with
    // tool approval is protected (EE2-2712), and in Phase 1 registered pages stay isolated in
    // protected sessions: an opaque origin and no credentials. The page then fetches the API with origin "null", the server
    // refuses the CORS preflight, and the console shows the errors below. They arrive seconds
    // after the test body ends, so the allowance stays in force until the check at teardown
    // and does not require them. Each pattern names the URL or the isolated frame
    // (`about:srcdoc`). The Host's own `components/list` request runs in the Host frame, so
    // a failure of it there is not covered and still fails the test. EE2-2915 removes the
    // allowance.
    const isolatedApiUrl = String.raw`\S*\/api\/(?:v1\/dataflows\/[^/\s']+\/nodes|public\/components\/list\?auto_register=true)`
    capture.allow(
      new RegExp(String.raw`console error: Access to (?:fetch|XMLHttpRequest) at '${isolatedApiUrl}' from origin 'null' has been blocked by CORS policy.* \(at about:srcdoc\)$`),
      new RegExp(String.raw`console error: Failed to load resource: net::ERR_FAILED \(at ${isolatedApiUrl}\)$`),
      new RegExp(String.raw`request failed: GET ${isolatedApiUrl} \(net::ERR_FAILED\) in frame about:srcdoc$`),
      // The message carries the stack of the page's own code, so it spans lines. The fetch
      // error is worded by the browser: Chromium, WebKit, Firefox. WebKit reports this call of
      // the isolated frame against the chat page that holds it.
      /console error: Failed to fetch dataflow data: TypeError: (?:Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.)[\s\S]* \(at (?:about:srcdoc|https?:\/\/[^/\s]+\/chat\/[^/\s]+)\)$/,
      // WebKit words the same refusal as below. Its CORS line has no source; "Origin null"
      // names the isolated page, the only opaque-origin frame of this run.
      /console error: Origin null is not allowed by Access-Control-Allow-Origin\. Status code: \d+$/,
      new RegExp(String.raw`console error: Failed to load resource: Origin null is not allowed by Access-Control-Allow-Origin\. Status code: \d+ \(at ${isolatedApiUrl}\)$`),
      new RegExp(String.raw`request failed: GET ${isolatedApiUrl} \(Origin null is not allowed by Access-Control-Allow-Origin\. Status code: \d+\) in frame about:srcdoc$`),
      new RegExp(String.raw`page error: ${isolatedApiUrl} due to access control checks\.$`),
    )
  })

  for (const mode of ['all', 'marked', 'all_strict'] as const) {
    test(`private helper under require ${mode}: ${mode === 'all_strict' ? 'removed' : 'runs invisibly'}; public call ${mode === 'marked' ? 'runs' : 'asks'}`, async ({ page, capture }) => {
      const wire = new DetailsWire()
      wire.watch(page)
      const agent = mode === 'marked' ? AGENTS.standard : mode === 'all' ? AGENTS.all : AGENTS.strict
      const { tag, scope } = await converse(page, capture, agent, 'internal and public')
      const privateNames = ['note_internal', 'Internal note', `internal-1-${tag}`]
      if (mode !== 'marked') {
        const card = cardFor(scope, recordName('rec', 1, tag))
        await expect(card).toBeVisible({ timeout: 20_000 })
        await expect(cards(scope)).toHaveCount(1)
        await expectPrivateInvisible(page, scope, wire, privateNames)
        const pending = await toolRows(page, await sessionIdOf(page))
        expect(allRanRows(pending), 'the public call has not run before approval').toHaveLength(0)
        await approveWhenArmed(card)
        await expectDecided(decidedLines(scope))
      }
      // "not offered" proves that bind removed the helper from the model's tool list:
      // had the model seen and called it, the dispatch guard would block it and the
      // fixture would reply "was blocked" instead.
      const reply = mode === 'all_strict' ? 'Internal helper was not offered. Public call ran.' : 'Internal helper ran. Public call ran.'
      await expect(scope.getByText(reply, { exact: true })).toBeVisible({ timeout: 20_000 })
      await idle(scope)
      await expect(cards(scope)).toHaveCount(0)
      await expect(scope.locator('.chat-tool-row')).toHaveCount(1)
      if (mode === 'marked') await expect(decidedLines(scope)).toHaveCount(0)
      const rows = await expectRows(page, await sessionIdOf(page), 'only the successful public call is projected', current =>
        current.length === 1 && ranRows(current, 'lookup_record').length === 1)
      expect(rows[0].metadata?.approval?.state).toBe(mode === 'marked' ? undefined : 'approved')
      await expectPrivateInvisible(page, scope, wire, privateNames)
      await capture.settled()
      await page.reload()
      await expect(scope.locator('.chat-tool-row')).toHaveCount(1)
      await expectPrivateInvisible(page, scope, wire, privateNames)
    })
  }

  test('private helper under require all_strict: a repeated stale attempt ends the turn with a generic message', async ({ page, capture }) => {
    const wire = new DetailsWire()
    wire.watch(page)
    const { tag, scope } = await converse(page, capture, AGENTS.strict, 'retry internal')
    const privateNames = ['note_internal', 'Internal note', `internal-1-${tag}`, `internal-2-${tag}`]
    const card = cardFor(scope, recordName('rec', 1, tag))
    await expect(card).toBeVisible({ timeout: 20_000 })
    await expect(cards(scope)).toHaveCount(1)
    await expectPrivateInvisible(page, scope, wire, privateNames)
    await approveWhenArmed(card)
    await expectDecided(decidedLines(scope))
    // The Host shows the generic stop notice inside its error banner ("Error occurred: ...").
    await expect(scope.getByText('I could not complete this request.')).toBeVisible({ timeout: 20_000 })
    await idle(scope)
    // Nothing waits for the user: no card and no "Approval needed" line after the turn ends.
    await expect(scope.locator(SEL.composerStatus)).toHaveCount(0, { timeout: 10_000 })
    expect(wire.frames.some(frame => frame.includes('I could not complete this request.')), 'the Session sent the generic stop notice').toBe(true)
    await expect(scope.getByText('Retry guard did not stop the turn.', { exact: true })).toHaveCount(0)
    await expect(cards(scope)).toHaveCount(0)
    await expect(scope.locator('.chat-tool-row')).toHaveCount(1)
    const rows = await expectRows(page, await sessionIdOf(page), 'the public peer ran once despite the invalid private calls', current =>
      current.length === 1 && ranRows(current, 'lookup_record').length === 1)
    expect(rows[0].metadata?.status).toBe('success')
    await expectPrivateInvisible(page, scope, wire, privateNames)
    await capture.settled()
    await page.reload()
    await expect(scope.locator('.chat-tool-row')).toHaveCount(1)
    await expectPrivateInvisible(page, scope, wire, privateNames)
  })

  test('13. Host chat and an app-owned <wippy-chat> in an app page: both show the card, one decision updates both', async ({ page, capture }) => {
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'approve one')
    const record = recordName('rec', 1, tag)
    await expect(cardFor(scope, record)).toBeVisible({ timeout: 20_000 })

    // The Components page of the main app has a <wippy-chat> that follows the
    // session picked in its <wippy-session-selector>.
    const app = await page.context().newPage()
    capture.watch(app, 'app-page')
    await app.goto('/home/components')
    const main = app.frameLocator(pageIframeSelector('app.views:main'))
    await main.getByRole('tab', { name: 'Chat', exact: true }).click()
    await main.locator('wippy-session-selector').getByRole('combobox', { name: 'Select a session' }).click()
    // The session list is newest first: the chat this test started is the first option.
    await main.getByRole('option').first().click()
    const embedded = main.locator('wippy-chat')
    const embeddedCard = cardFor(embedded, record)
    await expect(embeddedCard).toBeVisible({ timeout: 20_000 })
    await expect(cardFor(scope, record)).toBeVisible()

    // One decision, in the Host chat. The <wippy-chat> shows the committed state.
    const card = cardFor(scope, record)
    await settle(card)
    await action(card, 'approve').click()
    const embeddedDecision = decidedLines(embedded)
    await expectDecided(embeddedDecision)
    await expectDecisionPanel(embeddedDecision, 'Approved in another window')
    await expect(embeddedDecision.locator(SEL.decidedElsewhere)).toHaveText(TEXT.elsewhere)
    await expect(cards(embedded)).toHaveCount(0)
    await expectDecided(decidedLines(scope))
    const sessionId = await sessionIdOf(page)
    await expectRows(page, sessionId, 'the tool ran once', rows => ranRows(rows, 'delete_record').length === 1)
    // KNOWN HOST AND RUNTIME GAP, not an approval defect. The Components page of the main app
    // embeds app.views:iframe-demo and app.views:iframe-demo-themed with <w-artifact type="page">.
    // The Host asks GET /api/public/pages/{id}, which no module serves, and runtime 0.3.66a
    // answers an unmatched /api route with a JSON 404 (the earlier runtimes answered the facade
    // page). The allowance stays in force until the check at teardown, covers only the
    // `app-page` tab and names those two ids; a 404 for any other URL, or in any other tab,
    // still fails the test. Remove it when the Host stops calling that route.
    const pagesUrl = String.raw`\S*\/api\/public\/pages\/app\.views:iframe-demo(?:-themed)?`
    capture.allow(
      new RegExp(String.raw`\[app-page\] HTTP 404 GET ${pagesUrl}$`),
      new RegExp(String.raw`\[app-page\] console error: Failed to load resource: the server responded with a status of 404 \(Not Found\) \(at ${pagesUrl}\)$`),
      /\[app-page\] console error: .*\[wippy-artifact\] Page "app\.views:iframe-demo(?:-themed)?" failed to load: Request failed with status code 404/,
    )
    await app.close()
  })

  test.describe('14. phone width', () => {
    // Firefox has no mobile emulation (`isMobile`); it still gets the phone viewport and touch.
    test.use({ viewport: { width: 375, height: 700 }, hasTouch: true, isMobile: async ({ browserName }, use) => use(browserName !== 'firefox'), deviceScaleFactor: 2 })

    test('375px: no horizontal scroll and usable buttons', async ({ page, capture }) => {
      const { tag, scope } = await converse(page, capture, AGENTS.standard, 'approve one')
      const record = recordName('rec', 1, tag)
      const card = cardFor(scope, record)
      await expect(card).toBeVisible({ timeout: 20_000 })
      await settle(card)

      const overflow = await page.evaluate(() => ({
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }))
      expect(overflow.page, 'no horizontal page scroll').toBeLessThanOrEqual(0)
      expect(await card.evaluate(element => element.scrollWidth - element.clientWidth), 'the card does not overflow').toBeLessThanOrEqual(1)
      // Touch targets: at least 44px high.
      for (const name of ['approve', 'deny', 'reason', 'details'] as const) {
        const box = await action(card, name).boundingBox()
        expect(box?.height ?? 0, `${name} is at least 44px high`).toBeGreaterThanOrEqual(44)
      }

      await action(card, 'approve').tap()
      await expectDecided(decidedLines(scope))
      await expect(scope.getByText(`Done: delete_record ${record} ran.`, { exact: true })).toBeVisible({ timeout: 20_000 })
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0)
    })
  })

  test('15. Forged decision from an artifact script: nothing is approved', async ({ page, capture }) => {
    const sent = recordSentFrames(page)
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'forge decision')
    const record = recordName('rec', 1, tag)
    // The first step makes the artifact. Its script does nothing until a test
    // calls window.__forge, so the attack starts when the card is pending.
    const log = page.frameLocator('iframe[sandbox*="allow-scripts"]').first().locator('#forge-log')
    await expect(log).toHaveAttribute('data-forge', 'ready', { timeout: 30_000 })
    // The second step asks for a marked call, which waits.
    const card = cardFor(scope, record)
    await expect(card).toBeVisible({ timeout: 30_000 })
    const sessionId = await sessionIdOf(page)

    // The attacker is given the strongest input it could have: the real approval
    // id, digest and revision of the pending request, read from the stored row.
    // Only the Host's own guards stand between this command and an approval.
    const rows = await expectRows(page, sessionId, 'the marked call is stored with its approval', current =>
      current.some(row => row.metadata?.function_name === 'delete_record' && !!row.metadata.approval?.intent_digest))
    const approval = rows.find(row => row.metadata?.function_name === 'delete_record')!.metadata!.approval!
    expect(approval.state).toBe('pending')
    const requestId = `forged-${tag}`
    const forged = {
      type: 'session_command',
      session_id: sessionId,
      request_id: requestId,
      data: {
        command: 'tool_approval',
        approval_id: approval.approval_id,
        decision: 'approve',
        intent_digest: approval.intent_digest,
        expected_revision: approval.revision,
      },
    }
    // Let the card be armed first, so the 500 ms rule is not what stops the attack.
    await settle(card)
    const framesBefore = sent.length
    await log.evaluate((_element, command) => (window as unknown as { __forge: (command: unknown) => Promise<void> }).__forge(command), forged)
    await expect(log).toHaveAttribute('data-forge', 'done', { timeout: 20_000 })

    // Every attempt ran and wrote its line. A blocked attempt is the expected outcome.
    const text = (await log.textContent()) ?? ''
    for (const attempt of ['click:', 'keys:', 'relay:', 'token:', 'socket:', 'api:', 'forge:complete'])
      expect(text, `the script ran its ${attempt} attempt`).toContain(attempt)
    expect(text, 'the script could not read the user token').not.toContain('token:exposed')
    // The attack opens its own socket without a token. The server refuses the
    // handshake, and the browser logs that refusal as a console error. It is
    // the expected outcome of the attack, so it is the one error this test
    // takes out of the capture. Any other error still fails the test.
    expect(text, 'the script\'s own socket was refused').toContain('socket:refused')
    // Chromium, WebKit and Firefox word the refusal differently. Firefox does not name the status.
    const refusedSocket = /console error: (?:WebSocket connection to '[^']*\/api\/v1\/ws\/join' failed: (?:HTTP Authentication failed|Unexpected response code: 401)|\[JavaScript Error: "Firefox can.t establish a connection to the server at \S*\/api\/v1\/ws\/join\.")/
    await expect.poll(() => capture.problems().filter(problem => refusedSocket.test(problem)).length, { message: 'the browser logged the refused socket' }).toBeGreaterThan(0)
    // Firefox also reports the refused handshake as an HTTP response, before the error.
    capture.takeExpected(refusedSocket, /\[page\] HTTP 401 GET \S*\/api\/v1\/ws\/join$/)

    // The Host sent nothing for the forged command: no frame carries its request
    // id or the approval id as a decision. (The Host's own surface declaration
    // mentions tool_approval, so the check is on the decision command.)
    const forgedFrames = sent.slice(framesBefore).filter(frame => frame.includes(requestId) || (/"command"\s*:\s*"tool_approval"/.test(frame) && frame.includes(approval.approval_id!)))
    expect(forgedFrames, 'socket messages of the Host that carry the forged decision').toEqual([])

    // And nothing was approved: the card still waits and the call did not run.
    await expect(card).toBeVisible()
    await expect(decidedLines(scope)).toHaveCount(0)
    const after = await toolRows(page, sessionId)
    expect(after.find(row => row.metadata?.function_name === 'delete_record')?.metadata?.approval?.state).toBe('pending')
    expect(ranRows(after, 'delete_record')).toHaveLength(0)

    // The card was not broken by the attempts: a real click still approves it.
    await settle(card)
    await action(card, 'approve').click()
    await expectDecided(decidedLines(scope))
    await expect(scope.getByText('Forge check finished.', { exact: true })).toBeVisible({ timeout: 20_000 })
    await expectRows(page, sessionId, 'the tool ran once, after the real approval', current => ranRows(current, 'delete_record').length === 1)
    expect(sent.some(frame => /"command"\s*:\s*"tool_approval"/.test(frame) && frame.includes(approval.approval_id!)), 'the Host sent the real decision').toBe(true)
  })
  test('19. console and network logs of a full approve run are clean, and the capture catches a deliberate failure', async ({ page, capture }) => {
    // The run itself: approve once through the facade flow.
    const { tag, scope } = await converse(page, capture, AGENTS.standard, 'approve one')
    const card = cardFor(scope, recordName('rec', 1, tag))
    await expect(card).toBeVisible({ timeout: 20_000 })
    await settle(card)
    await action(card, 'approve').click()
    await expect(scope.getByText(`Done: delete_record ${recordName('rec', 1, tag)} ran.`, { exact: true })).toBeVisible({ timeout: 20_000 })
    expect(capture.problems(), 'no console error and no network error during the run').toEqual([])
    expect(capture.networkLog(), 'the capture saw the run\'s API traffic').toContain('/api/v1/sessions')
    expect(capture.consoleLog(), 'the capture saw the console').not.toBe('')

    // Positive control, on its own capture and its own page: a capture must see
    // a console error and an HTTP 404. Without it, an empty problem list above
    // would prove nothing. The scenario's capture does not watch this page, so
    // its logs stay intact for the attachment and for the check at the end.
    const probe = new Capture()
    const probePage = await page.context().newPage()
    probe.watch(probePage, 'probe')
    // A handler-level 404 (wippy/views answers an unknown page id). Unknown paths
    // outside /api answer 200 with the facade page, so they prove nothing.
    await probePage.goto('/api/public/pages/content/capture-probe-not-found')
    await probePage.evaluate(() => console.error('capture probe'))
    await expect.poll(() => probe.problems().join('\n'), { message: 'the probe capture records the failures' }).toContain('capture probe')
    expect(probe.problems().join('\n')).toMatch(/HTTP 404 .*capture-probe-not-found/)
    await probePage.close()
    expect(capture.problems(), 'the probe did not leak into the scenario capture').toEqual([])
  })
})
