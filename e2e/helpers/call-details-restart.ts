import type { Page, TestInfo } from '@playwright/test'
import type { Capture } from './capture'
import { readFile, writeFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import process from 'node:process'
import { CELL, expect, SEL, settleBeforeReload, test } from './call-details'
import { getHostFrame, loginAsAdmin } from './login'

interface RestartSession { sessionId: string, messageId: string }
interface RestartState {
  schema: 'wippy.call-details.restart.v1'
  baseUrl: string
  cell: string
  project: string
  seededAt: string
  pending: RestartSession
  running: RestartSession
}

export function restartGate(phase: 'seed' | 'verify') {
  test.skip(!['current', 'switch-off'].includes(CELL), 'restart recovery requires current or switch-off')
  test.skip(process.env.CALL_DETAILS_RESTART_PHASE !== phase, `requires CALL_DETAILS_RESTART_PHASE=${phase}`)
  // Restart handoffs cannot be replayed by an automatic retry.
  test.describe.configure({ retries: 0 })
}

function stateFile() {
  const file = process.env.CALL_DETAILS_RESTART_STATE_FILE
  if (!file || !isAbsolute(file))
    throw new Error('CALL_DETAILS_RESTART_STATE_FILE must be an absolute path')
  return file
}

/**
 * Claim the handoff file before the seed starts any call. A relative path, a
 * missing folder, an existing file or a write error then fails the seed before
 * a ten-minute call holds a tool worker.
 */
export async function reserveDetailsRestart() {
  await writeFile(stateFile(), '', { encoding: 'utf8', flag: 'wx' })
}

export async function saveDetailsRestart(info: TestInfo, sessions: Pick<RestartState, 'pending' | 'running'>) {
  const state: RestartState = {
    schema: 'wippy.call-details.restart.v1',
    baseUrl: info.project.use.baseURL!,
    cell: CELL,
    project: info.project.name,
    seededAt: new Date().toISOString(),
    ...sessions,
  }
  const file = stateFile()
  expect(await readFile(file, 'utf8'), 'this seed reserved an empty handoff file').toBe('')
  await writeFile(file, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', flag: 'r+' })
  await info.attach('restart-handoff', { body: JSON.stringify(state, null, 2), contentType: 'application/json' })
}

export async function readDetailsRestart(info: TestInfo) {
  const state = JSON.parse(await readFile(stateFile(), 'utf8')) as RestartState
  expect(state.schema).toBe('wippy.call-details.restart.v1')
  expect({ baseUrl: state.baseUrl, cell: state.cell, project: state.project }).toEqual({ baseUrl: info.project.use.baseURL, cell: CELL, project: info.project.name })
  for (const session of [state.pending, state.running]) {
    expect(session.sessionId).toBeTruthy()
    expect(session.messageId).toBeTruthy()
  }
  return state
}

export async function openRestartSession(page: Page, capture: Capture, session: RestartSession) {
  await loginAsAdmin(page)
  await settleBeforeReload(capture)
  capture.reset()
  await page.goto(`/chat/${encodeURIComponent(session.sessionId)}`)
  const scope = await getHostFrame(page)
  await expect(scope.locator(SEL.textarea)).toBeVisible()
  return scope
}
