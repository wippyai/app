import { expect, test } from './helpers/attention-capture'
import {
  boot,
  CARD,
  cell,
  completeConsent,
  expectNotices,
  GROUPS,
  hideChat,
  inventory,
  inventoryResult,
  OFF,
  ON,
  prepareConfirm,
  setAttention,
  showChat,
} from './helpers/attention-availability'

for (const theme of ['light', 'dark'] as const) {
  for (const width of [1280, 390]) {
    test(`S7.5 notice off partial on visual ${theme} ${width}px`, async ({ page }, info) => {
      test.skip(cell !== 'current', `${cell}: visual captures require current`)
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme: theme })
      const { composer } = await boot(page, 'marked', undefined, true)
      await setAttention(page, OFF, theme)
      const first = await inventory(page, composer)
      await expectNotices(page, first.sent.session_id, [GROUPS])
      await page.screenshot({ path: info.outputPath(`notice-off-${theme}-${width}.png`), fullPage: true })
      await setAttention(page, { ...ON, visualCapture: { enabled: false } }, theme)
      await inventory(page, composer)
      await expectNotices(page, first.sent.session_id, [GROUPS, ['visual_capture']])
      await page.screenshot({ path: info.outputPath(`notice-partial-${theme}-${width}.png`), fullPage: true })
      await setAttention(page, ON, theme)
      await inventory(page, composer)
      await expectNotices(page, first.sent.session_id, [GROUPS, ['visual_capture'], []])
      await page.screenshot({ path: info.outputPath(`notice-on-${theme}-${width}.png`), fullPage: true })
    })

    test(`E17 waiting confirm shows again visual ${theme} ${width}px`, async ({ page }, info) => {
      test.skip(cell !== 'current', `${cell}: visual captures require current`)
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme: theme })
      const { sent, overlay } = await prepareConfirm(page, 'marked', 'attention wait confirm', 'mounted')
      await setAttention(page, ON, theme)
      await hideChat(page)
      await expect(overlay).toBeHidden()
      await showChat(page)
      await expect(overlay).toBeVisible()
      await page.screenshot({ path: info.outputPath(`confirm-restored-${theme}-${width}.png`), fullPage: true })
      await completeConsent(page)
      await inventoryResult(page, sent)
    })

    test(`S5.1 public tool_asks_user has its own UI and no card visual ${theme} ${width}px`, async ({ page }, info) => {
      test.skip(cell !== 'current', `${cell}: visual captures require current`)
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme: theme })
      const { sent, overlay } = await prepareConfirm(page, 'all_strict', 'asks user tool', true)
      await setAttention(page, ON, theme)
      await expect(overlay).toBeVisible()
      for (const frame of page.frames()) await expect(frame.locator(CARD)).toHaveCount(0)
      await page.screenshot({ path: info.outputPath(`asks-user-no-card-${theme}-${width}.png`), fullPage: true })
      await completeConsent(page)
      await inventoryResult(page, sent)
    })
  }
}
