import { test } from './fixtures'
import { screenshots } from './shots'

const thirdParty = 'https://third-party.example'

test.beforeEach(async ({ page, baseURL }) => {
  await page.route(`${baseURL}/fixture-check`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<iframe src="${thirdParty}/frame"></iframe><script>
        if (location.hash === '#own') console.error('our own error')
      </script>`,
    }),
  )
  await page.route(`${thirdParty}/frame`, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<script>console.error('blocked by CORS policy')</script>`,
    }),
  )
})

test('a console error from a third-party frame doesn’t fail the test', async ({ page }) => {
  await page.goto('/fixture-check')
  await page.frameLocator('iframe').locator('script').waitFor({ state: 'attached' })
  const shot = screenshots(page)
  await shot('third-party-frame')
})

test('a console error from the app fails the test', async ({ page }) => {
  test.fail()
  await page.goto('/fixture-check#own')
  await page.frameLocator('iframe').locator('script').waitFor({ state: 'attached' })
})
