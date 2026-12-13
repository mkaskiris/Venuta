import { publishedEvent } from './arrange'
import { expect, test } from './fixtures'
import { layoutShots } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

test('the home page serves the Venuta mark as its favicon', async ({ page }) => {
  await gotoHydrated(page, '/')
  await expect(page).toHaveTitle('Venuta')
  const icon = page.locator('link[rel="icon"]')
  const response = await page.request.get(await icon.evaluate((link: HTMLLinkElement) => link.href))
  expect(response.ok()).toBe(true)
  expect(response.headers()['content-type']).toContain('image/svg+xml')
})

test('the public Event title includes Venuta', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  await gotoHydrated(page, `/events/${slug}`)
  await expect(page).toHaveTitle('Tech Summit · Venuta')
})

test('the home page loads both typefaces locally without contacting Google Fonts', async ({
  page,
}) => {
  const googleRequests: string[] = []
  const fonts: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname)) {
      googleRequests.push(url.href)
    }
    if (request.resourceType() === 'font') fonts.push(url.origin)
  })

  await gotoHydrated(page, '/')
  await expect(page.getByRole('link', { name: 'Sign up' })).toBeVisible()
  const families = await page.evaluate(async () => {
    await document.fonts.ready
    return Array.from(document.fonts)
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family)
  })
  expect(googleRequests).toEqual([])
  expect(new Set(fonts)).toEqual(new Set([new URL(page.url()).origin]))
  expect(families).toContain('Anton')
  expect(families).toContain('IBM Plex Sans Variable')
})

for (const [scheme, background, primary, ink] of [
  ['light', 'rgb(252, 251, 247)', 'rgb(18, 17, 15)', 'rgb(255, 202, 75)'],
  ['dark', 'rgb(16, 15, 14)', 'rgb(255, 202, 75)', 'rgb(18, 17, 15)'],
] as const) {
  test(`the home page follows the OS in ${scheme} mode`, async ({ page }) => {
    const shot = screenshots(page)
    await page.emulateMedia({ colorScheme: scheme })
    await gotoHydrated(page, '/')
    const signUp = page.getByRole('link', { name: 'Sign up' })
    await expect(page.locator('body')).toHaveCSS('background-color', background)
    await expect(signUp).toHaveCSS('background-color', primary)
    await expect(signUp).toHaveCSS('color', ink)
    const headline = page.getByRole('heading', { name: 'Venuta' })
    await expect(headline).toHaveCSS('font-family', /Anton/)
    await expect(headline).toHaveCSS('text-transform', 'uppercase')
    await expect(signUp).toHaveCSS('font-family', /IBM Plex Sans/)
    await expect(signUp).toHaveCSS('text-transform', 'uppercase')
    await shot(scheme)
  })
}

test('the public home page leads to sign-up and sign-in', async ({ page }) => {
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  const signUp = page.getByRole('link', { name: 'Sign up' })
  const signIn = page.getByRole('link', { name: 'Sign in' })
  await expect(signUp).toHaveAttribute('href', '/sign-up')
  await expect(signIn).toHaveAttribute('href', '/sign-in')
  await layoutShots(page, shot, 'home')
  await signUp.click()
  await expect(page.getByLabel('Name')).toBeVisible()
  await layoutShots(page, shot, 'sign-up')
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await layoutShots(page, shot, 'sign-in')
})
