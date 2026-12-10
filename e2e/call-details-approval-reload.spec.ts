import { approvalRowsSurviveReload } from './helpers/approval-reload'
import { approvalState, CELL, D, expect, gate, idle, newTag, openDetailsChat, sendMessage, test } from './helpers/call-details'

test.skip(!['current', 'switch-off'].includes(CELL), 'requires the current or switch-off call-details cell')
gate(CELL)

const states = CELL === 'switch-off'
  ? ['cancelled', 'superseded', 'limited', 'unavailable'] as const
  : ['limited', 'unavailable'] as const

for (const state of states) {
  test(`T10-26 ${CELL}, approval ${state}: row and icon survive reload`, async ({ page, capture, wire }) => {
    if (state === 'unavailable') {
      // Suppress only outgoing approval-UI declarations. The real Session
      // creates and persists unavailable; no outcome or REST body is injected.
      await page.routeWebSocket(/\/api\/v1\/ws\/join/, (socket) => {
        const server = socket.connectToServer()
        socket.onMessage((message) => {
          let command
          try {
            command = JSON.parse(message.toString())
          }
          catch {
            server.send(message)
            return
          }
          if (command?.data?.command === 'tool_approval_surface')
            command.data.enabled = false
          if (command?.data?.runtime_context)
            delete command.data.runtime_context.tool_approval_ui
          server.send(JSON.stringify(command))
        })
        server.onMessage((message) => {
          wire.recordFrame(message.toString())
          socket.send(message)
        })
      })
    }
    const scope = state === 'cancelled' || state === 'superseded'
      ? (await approvalState(page, capture, state)).scope
      : await openDetailsChat(page, capture, 'app.tool_approval_demo:agent')
    if (state === 'limited' || state === 'unavailable') {
      await sendMessage(scope, `${state === 'limited' ? 'approval limit' : 'approve one'} #${newTag()}`)
    }
    await expect(scope.locator(`${D.row}[data-decision="${state}"]`)).toHaveCount(state === 'limited' ? 11 : 1)
    await idle(scope)
    await approvalRowsSurviveReload(page, capture, scope, state)
  })
}
