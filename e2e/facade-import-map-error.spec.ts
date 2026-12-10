/**
 * G1 item 29: a failed Host import map fetch stops the facade with its cause.
 *
 * The facade fetches `<facade_url>/import-map.json` before it imports the Host
 * bundle. Facade 0.6.57 and older only log a warning when that fetch fails, and
 * the bundle import then fails with a bare-specifier error that hides the cause.
 * The fixed facade shows "Failed to load import map" with the URL and status,
 * and never imports the bundle.
 *
 * The test needs a facade with the fix (a local `wippy/facade` replacement until
 * the fix is published). Set `E2E_FACADE_IMPORT_MAP_FIX=required` for a run that
 * must prove the fix: the test then fails when the served facade lacks it.
 * Without that variable, a facade that predates the fix skips the test and
 * names the reason.
 */
import { expect, test } from './helpers/capture'
import { loginAsAdmin } from './helpers/login'

const IMPORT_MAP = /\/import-map\.json(?:\?|$)/
const FIX_MARKER = 'showError(\'Failed to load import map\''
const FIX_REQUIRED = process.env.E2E_FACADE_IMPORT_MAP_FIX === 'required'

test('G1-29 a failed Host import map fetch stops the facade with its cause', async ({ page, capture }) => {
  test.setTimeout(90_000)
  await loginAsAdmin(page)
  const shell = await (await page.request.get(page.url())).text()
  if (FIX_REQUIRED)
    expect(shell, 'the served facade has the import map fix').toContain(FIX_MARKER)
  else
    test.skip(!shell.includes(FIX_MARKER), 'the served facade predates the import map fix (facade 0.6.57 or older)')

  capture.reset()
  capture.allowNamed('blocked Host import map (G1-29)', /HTTP 503 .*\/import-map\.json/, /Facade initialization failed/, /Failed to load resource: the server responded with a status of 503/)
  const bundleRequests: string[] = []
  page.on('request', (request) => {
    if (/\/(?:module|managed-layout)\.js(?:\?|$)/.test(request.url()))
      bundleRequests.push(request.url())
  })
  await page.route(IMPORT_MAP, route => route.fulfill({ status: 503, contentType: 'text/plain', body: 'unavailable' }))
  try {
    await page.reload()
    const error = page.locator('wippy-error')
    await expect(error).toHaveAttribute('title', 'Failed to load import map')
    await expect(error).toHaveAttribute('message', /\/import-map\.json — Server returned 503$/)
    await expect(page.getByText('Failed to load import map')).toBeVisible()
    expect(bundleRequests, 'the facade never imports the Host bundle without its import map').toEqual([])
  }
  finally {
    await page.unrouteAll({ behavior: 'wait' })
  }
})
