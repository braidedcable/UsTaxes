import { defineConfig, devices } from '@playwright/test'

/**
 * Visual-regression harness (ustaxes-1.4).
 *
 * Screenshots key app screens and compares them against a committed baseline.
 * The diff threshold below gates the build: any layout/theme breakage beyond
 * the tolerance fails `npm run test:visual` (and therefore CI).
 *
 * The webServer block builds the app once and serves the production bundle
 * with SPA fallback so BrowserRouter deep-links (e.g. /taxpayer/info) resolve.
 */
const PORT = 3000

export default defineConfig({
  testDir: './e2e',
  // Visual baselines live next to the specs, committed to the repo.
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  // Pixel-diff tolerance that gates the build. maxDiffPixelRatio keeps the
  // gate robust to sub-pixel font-rendering noise while still failing on real
  // layout/theme regressions.
  expect: {
    toHaveScreenshot: {
      maxDiffPixelRatio: 0.02,
      threshold: 0.2,
      animations: 'disabled'
    }
  },
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 900 },
    // Deterministic rendering across machines.
    colorScheme: 'light',
    locale: 'en-US',
    timezoneId: 'America/Los_Angeles'
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] }
    }
  ],
  webServer: {
    // Tiny committed static server with SPA fallback (no external dependency)
    // so BrowserRouter deep links serve index.html.
    command: `node e2e/staticServer.js`,
    env: { PORT: String(PORT) },
    url: `http://localhost:${PORT}`,
    timeout: 120_000,
    reuseExistingServer: !process.env.CI
  }
})
