/**
 * Visual-regression screenshots over key app screens (ustaxes-1.4).
 *
 * Each key screen is rendered from the production build and compared against a
 * committed baseline under e2e/__screenshots__. The diff tolerance in
 * playwright.config.ts (maxDiffPixelRatio) gates the run, so layout/theme
 * breakage fails `npm run test:visual` without anyone eyeballing every screen.
 *
 * Update baselines intentionally with: npm run test:visual:update
 */
import { test, expect, Page } from '@playwright/test'

// Key screens across the major sections of the app.
const screens: { name: string; path: string }[] = [
  { name: 'getting-started', path: '/start' },
  { name: 'taxpayer-info', path: '/info' },
  { name: 'spouse-and-dependents', path: '/spouseanddependent' },
  { name: 'questions', path: '/questions' },
  { name: 'income-w2', path: '/income/w2jobinfo' },
  { name: 'income-1099', path: '/income/f1099s' },
  { name: 'income-real-estate', path: '/income/realestate' },
  { name: 'deductions-itemized', path: '/deductions/itemized' },
  { name: 'savings-hsa', path: '/savingsaccounts/hsa' },
  { name: 'refund-info', path: '/refundinfo' },
  { name: 'create-pdf', path: '/createpdf' },
  { name: 'settings', path: '/settings' }
]

// Stabilize the page before screenshotting: wait for network idle, settle
// fonts, and freeze any CSS transitions/animations.
const stabilize = async (page: Page): Promise<void> => {
  await page.waitForLoadState('networkidle')
  await page.evaluate(() => document.fonts?.ready)
  await page.addStyleTag({
    content: `*, *::before, *::after {
      transition: none !important;
      animation: none !important;
      caret-color: transparent !important;
    }`
  })
  // Give MUI a tick to apply layout after style injection.
  await page.waitForTimeout(300)
}

test.describe('Visual regression — key screens', () => {
  for (const { name, path } of screens) {
    test(`${name} matches baseline`, async ({ page }) => {
      await page.goto(path)
      await stabilize(page)
      await expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true })
    })
  }
})
