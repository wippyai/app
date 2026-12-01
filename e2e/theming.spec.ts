/**
 * End-to-end tests for the facade theming endpoints:
 *   GET /api/public/facade/variables.css  — CSS variables as a stylesheet
 *   GET /api/public/facade/config          — full config with resolved theming
 *
 * Tests verify that `fs://` references in the css_variables and custom_css
 * requirements are resolved to actual file content at request time, using the
 * `content_fs` filesystem entry.
 *
 * Default pass: production Ultraviolet endpoints, standalone login, shell,
 * page iframe and dashboard shadow roots. The live test publishes and removes
 * its own KPI probe; it does not depend on the sales page or real usage data.
 *
 * Fixture pass: restart the isolated runtime with BOTH requirement overrides:
 *   -o wippy.facade:custom_css:default=fs://e2e/custom-css.facade.css
 *   -o wippy.facade:css_variables:default=fs://e2e/css-variables.facade.json
 * Then set WIPPY_THEME_FIXTURE=1 for Playwright. Mismatched configuration fails
 * the content assertions. The two fixture files are preserved unchanged.
 */
import { expect, test } from '@playwright/test'
import { loginAsAdmin } from './helpers/login'
import { openInShell } from './helpers/page-watch'
import { answerReads, frame, publishPage, ready } from './dashboards-wp5.support'

const CSS_VARS_PATH = '/api/public/facade/variables.css'
const CONFIG_PATH = '/api/public/facade/config'
const fixtureMode = process.env.WIPPY_THEME_FIXTURE === '1'

test.describe('facade theming: fixture fs:// resolution', () => {
  test.skip(!fixtureMode, 'Requires the explicit static/e2e requirement overrides and WIPPY_THEME_FIXTURE=1')
  test.beforeEach(async ({ page }) => {
    await loginAsAdmin(page)
  })

  test('GET /facade/variables.css generates CSS from file-backed css-variables.facade.json', async ({ page }) => {
    const res = await page.request.get(CSS_VARS_PATH)
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('text/css')

    const css = await res.text()

    // Root block generated from flat string keys
    expect(css).toContain(':root')
    expect(css).toContain('--e2e-primary: #e2e001;')
    expect(css).toContain('--e2e-secondary: #e2e002;')

    // @media dark block from nested @dark object
    expect(css).toContain('prefers-color-scheme: dark')
    expect(css).toContain('--e2e-primary: #e2e003;')
  })

  test('GET /facade/variables.css is not cached', async ({ page }) => {
    // The facade sends no-store because an app-bound resolver can change the
    // variables per request (framework b8d8f6a, facade 0.6.x).
    const res = await page.request.get(CSS_VARS_PATH)
    expect(res.status()).toBe(200)
    expect(res.headers()['cache-control']).toBe('no-store')
  })

  test('GET /facade/config resolves fs:// custom_css to file content', async ({ page }) => {
    const res = await page.request.get(CONFIG_PATH)
    expect(res.status()).toBe(200)

    const config = await res.json()
    const customCSS: string | undefined = config?.theming?.global?.customCSS

    // Must be file content, not the raw "fs://custom-css.facade.css" string
    expect(customCSS).toBeTruthy()
    expect(customCSS).not.toContain('fs://')
    // Must contain marker text from custom-css.facade.css
    expect(customCSS).toContain('E2E Test Font')
  })

  test('GET /facade/config resolves fs:// css_variables to parsed JSON object', async ({ page }) => {
    const res = await page.request.get(CONFIG_PATH)
    expect(res.status()).toBe(200)

    const config = await res.json()
    const cssVars = config?.theming?.global?.cssVariables

    // Must be the decoded JSON object, not a raw string
    expect(cssVars).toBeTruthy()
    expect(typeof cssVars).toBe('object')
    expect(cssVars['--e2e-primary']).toBe('#e2e001')
    expect(cssVars['--e2e-secondary']).toBe('#e2e002')

    // @dark nested object must be preserved through JSON decode
    expect(cssVars['@dark']).toBeTruthy()
    expect(cssVars['@dark']['--e2e-primary']).toBe('#e2e003')
  })
})

test('facade theming: variables are never cached across resolved configurations', async ({ request }) => {
  const res = await request.get(CSS_VARS_PATH)
  expect(res.status()).toBe(200)
  // Facade css_vars_handler.lua deliberately returns no-store because a resolver
  // can select per-request variables. The old public/max-age=3600 assertion
  // contradicted that installed contract. Keep an exact assertion in both passes.
  expect(res.headers()['cache-control']).toBe('no-store')
})

test.describe('facade theming: production Ultraviolet', () => {
  test.skip(fixtureMode, 'Production theme is checked on the default runtime, without fixture overrides')

  test('config resolves complete mode maps, chart palette, fonts and glass CSS', async ({ request }) => {
    const res = await request.get(CONFIG_PATH)
    expect(res.status()).toBe(200)
    const cfg = await res.json()
    expect(cfg.themeMode).toBe('dark')
    expect(cfg.themePersist).toBe('cookie')
    const vars = cfg.theming.global.cssVariables
    const css = cfg.theming.global.customCSS as string
    expect(css).not.toContain('fs://')
    expect(css).not.toContain('E2E Test Font')
    expect(css.startsWith('@import url(')).toBe(true)
    expect(css).toContain('family=Figtree:wght@400;500;600;700')
    expect(css).toContain('family=Outfit:wght@400;500;600;700')
    expect(css).toContain('.p-card,')
    expect(css).toContain('.frame {')
    expect(css).toContain('backdrop-filter: blur(18px)')
    expect(css).toContain('var(--uv-card-opaque)')
    expect(Object.keys(vars['@light']).sort()).toEqual(Object.keys(vars['@dark']).sort())
    const palettes = {
      '@light': ['#6935B8', '#2849A8', '#8B2781', '#A34A0A', '#A62E3B', '#626B13', '#476176', '#653F32'],
      '@dark': ['#D3A4FF', '#A6BDFF', '#F7A3DC', '#FFC379', '#FFABB1', '#DDD68C', '#ACC8E0', '#DFB39A'],
    }
    for (const [mode, palette] of Object.entries(palettes)) {
      for (const name of [
        '--p-content-background', '--p-content-border-color', '--p-text-color', '--p-text-muted-color',
        '--p-primary', '--p-primary-color', '--p-primary-hover-color', '--p-primary-active-color',
        '--p-primary-contrast-color', '--p-focus-ring-color', '--p-content-border-radius',
      ])
        expect(vars[mode][name], `${mode} ${name}`).toBeTruthy()
      for (const shade of [0, 50, 100, 200, 300, 400, 500, 600, 700, 800, 850, 900, 950])
        expect(vars[mode][`--p-surface-${shade}`]).toMatch(/^#[\da-f]{6}$/i)
      palette.forEach((color, index) => expect(vars[mode][`--dash-chart-${index + 1}`]).toBe(color))
      expect(vars[mode]['--dash-chart-fill-opacity']).toBe('0.34')
      expect(vars[mode]['--p-content-border-radius']).toBe('28px')
    }
    expect(vars['@light']['--uv-ground']).toBe('#eeeafa')
    expect(vars['@dark']['--uv-ground']).toBe('#100c20')
  })

  test('variables stylesheet supports Auto and forced modes without fixture markers', async ({ request }) => {
    const res = await request.get(CSS_VARS_PATH)
    expect(res.status()).toBe(200)
    expect(res.headers()['content-type']).toContain('text/css')
    const css = await res.text()
    for (const mode of ['light', 'dark']) {
      expect(css).toContain(`prefers-color-scheme: ${mode}`)
      expect(css).toContain(`.w-theme-${mode}`)
    }
    expect(css).toContain('--dash-chart-1: #6935B8;')
    expect(css).toContain('--dash-chart-1: #D3A4FF;')
    expect(css).not.toContain('--e2e-')
  })

  for (const path of ['/app/login.html', '/login/']) {
    test(`${path} uses the production CSS and preserves forced light/dark and Auto`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'light' })
      await page.goto(path)
      await expect(page.locator('link[href="/app/theme/ultraviolet.css"]')).toHaveCount(1)
      await expect(page.locator('html')).toHaveClass(/w-theme-dark/)
      const card = page.locator('.p-card')
      for (const [mode, color] of [['Light', 'rgb(37, 22, 61)'], ['Dark', 'rgb(251, 244, 255)']]) {
        await page.getByRole('button', { name: mode, exact: true }).click()
        await expect(card).toHaveCSS('color', color)
        await expect(card).toHaveCSS('border-radius', '28px')
        await page.reload()
        await expect(card).toHaveCSS('color', color)
      }
      await page.getByRole('button', { name: 'Auto', exact: true }).click()
      await expect(card).toHaveCSS('color', 'rgb(37, 22, 61)')
      await page.emulateMedia({ colorScheme: 'dark' })
      await expect(card).toHaveCSS('color', 'rgb(251, 244, 255)')
    })
  }

  test('theme switches propagate through the sidebar, page iframe and tile shadow roots', async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.emulateMedia({ colorScheme: 'light' })
    await loginAsAdmin(page)
    const shell = page.frameLocator('iframe[name="wippy:page:app.views:main"]')
    const sidebar = shell.getByRole('complementary', { name: 'App sidebar' })
    await expect(sidebar.getByRole('button', { name: 'LLM usage', exact: true })).toBeVisible({ timeout: 20_000 })
    const probe = {
      id: 'fx_ultraviolet_theme', title: 'Theme test probe', route: '/fx/ultraviolet-theme',
      header: { badge: 'Demo data', badge_note: 'Illustrative figures, not customer data' },
      data: {
        n: { kind: 'function', ref: 'app.dashboards_fixtures:numbers', args: {} },
        r: { kind: 'function', ref: 'app.dashboards_fixtures:echo', args: {} },
      },
      actions: {},
      tiles: {
        theme_kpi: { type: 'kpi', data: { main: 'n' }, fields: { value: 'value' } },
        theme_hero: { type: 'kpi', emphasis: 'hero', data: { main: 'n' }, fields: { value: 'value' } },
        story: { type: 'text', data: { main: 'r' } },
      },
      rows: [['theme_kpi', 'theme_hero'], ['story']],
    }
    const token = await page.evaluate(() => JSON.parse(localStorage.getItem('@wippy_token_info') || 'null')?.token as string)
    try {
      await answerReads(page, probe.id, {
        n: ready('n', frame([{ name: 'value', type: 'number', role: 'measure' }], [[42]])),
        r: ready('r', { text: '# +38%\n\nIllustrative theme probe' }),
      })
      const published = await test.step('Publish theme probe', () => publishPage(page, { spec: 'wippy.dashboard_page/v1', publish: true, ...probe }), { timeout: 15_000 })
      expect(published.status, published.body).toBe(200)
      // Reload the route list without waiting for external font traffic to idle.
      // Live publication routing is covered separately by app-nav.spec.ts.
      await page.reload({ waitUntil: 'domcontentloaded' })
      await expect(sidebar.getByRole('button', { name: 'LLM usage', exact: true })).toBeVisible({ timeout: 20_000 })
      await test.step('Open theme probe', () => openInShell(page, `/home${probe.route}`), { timeout: 15_000 })
      await expect(sidebar).toBeVisible()
      await expect.poll(async () => {
        for (const candidate of page.frames()) {
          if (await candidate.locator('[data-tile-id="theme_kpi"] .dash-kpi__value').count())
            return true
        }
        return false
      }, { timeout: 20_000 }).toBe(true)
      const dashboard = (await Promise.all(page.frames().map(async candidate =>
        await candidate.locator('[data-tile-id="theme_kpi"]').count() ? candidate : null,
      ))).find(candidate => candidate !== null)
      expect(dashboard, 'A real dashboard iframe must contain the probe').toBeTruthy()
      if (!dashboard)
        throw new Error('Dashboard theme probe did not mount')
      const card = dashboard.locator('[data-tile-id="theme_kpi"]')
      const value = card.locator('.dash-kpi__value')
      const heroCard = dashboard.locator('[data-tile-id="theme_hero"]')
      await expect(heroCard).toHaveAttribute('data-emphasis', 'hero')
      const hero = dashboard.locator('[data-tile-id="story"] h1')
      const disclosure = dashboard.locator('[data-header-badge]')
      await expect(hero).toHaveText('+38%')
      await expect(hero).toHaveCSS('font-size', '112px')
      await expect(disclosure).toHaveText('Demo data')
      await expect(dashboard.locator('.board__badge-note')).toHaveText('Illustrative figures, not customer data')
      // An inline-flex item in the disclosure's flex row computes to flex.
      await expect(disclosure).toHaveCSS('display', 'flex')
      await expect(disclosure).toHaveCSS('border-radius', '5px')
      const loadedFonts = await dashboard.evaluate(async () => {
        const ui = await document.fonts.load('400 14px "Figtree"')
        const display = await document.fonts.load('600 32px "Outfit"')
        return { ui: ui.length, display: display.length }
      })
      expect(loadedFonts.ui, 'Figtree must load in the dashboard document').toBeGreaterThan(0)
      expect(loadedFonts.display, 'Outfit must load in the dashboard document').toBeGreaterThan(0)
      for (const [mode, text, accent] of [
        ['Dark', 'rgb(251, 244, 255)', '#D3A4FF'],
        ['Light', 'rgb(37, 22, 61)', '#6935B8'],
        ['Dark', 'rgb(251, 244, 255)', '#D3A4FF'],
      ]) {
        await shell.getByRole('button', { name: mode, exact: true }).click()
        await expect(sidebar).toHaveCSS('color', text)
        await expect(disclosure).toHaveCSS('color', text)
        await expect(card).toHaveCSS('color', text)
        await expect(value).toHaveCSS('color', text)
        await expect(card).toHaveCSS('border-radius', '28px')
        await expect(card).toHaveCSS('border-top-width', '0px')
        await expect(card).toHaveCSS('margin-top', '12px')
        await expect(card.locator('.frame__meta')).toHaveCSS('height', '24px')
        await expect.poll(() => value.evaluate(el =>
          el.ownerDocument.defaultView!.getComputedStyle(el).getPropertyValue('--dash-chart-1').trim(),
        )).toBe(accent)
        expect(await card.evaluate(el => el.getRootNode() instanceof ShadowRoot)).toBe(true)
        expect(await value.evaluate(el => el.getRootNode() instanceof ShadowRoot)).toBe(true)
        const background = await card.evaluate(el => getComputedStyle(el).backgroundImage)
        expect(background).toContain('linear-gradient')
        expect(background).not.toContain('radial-gradient')
        await expect(heroCard).toHaveCSS('color', text)
        await expect(heroCard).toHaveCSS('border-radius', '28px')
        expect(await heroCard.evaluate(el => getComputedStyle(el).backgroundImage)).toContain('radial-gradient')
        expect(await value.evaluate(el => getComputedStyle(el).fontFamily)).toContain('Outfit')
      }
    }
    finally {
      const removed = await page.request.delete(`/api/v1/dashboards/pages/${probe.id}`, {
        headers: { Authorization: `Bearer ${token}` }, timeout: 10_000,
      })
      expect([200, 404]).toContain(removed.status())
    }
  })
})
