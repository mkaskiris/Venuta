import { publishedEvent } from './arrange'
import { expect, test } from './fixtures'
import { focusIsVisible, layoutShots } from './layout'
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

test('a public Event loads both typefaces from Venuta without contacting Google', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  const googleRequests: string[] = []
  const fonts: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (/(^|\.)(google|googleapis|gstatic)\.com$/.test(url.hostname)) {
      googleRequests.push(url.href)
    }
    if (request.resourceType() === 'font') fonts.push(url.origin)
  })

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  const families = await page.evaluate(async () => {
    await document.fonts.ready
    return Array.from(document.fonts)
      .filter((face) => face.status === 'loaded')
      .map((face) => face.family)
  })
  expect(googleRequests).toEqual([])
  expect(new Set(fonts)).toEqual(new Set([new URL(page.url()).origin]))
  expect(families).toContain('Anton')
  expect(families).toContain('Plus Jakarta Sans Variable')
})

for (const [scheme, background] of [
  ['light', 'rgb(248, 250, 253)'],
  ['dark', 'rgb(17, 22, 31)'],
] as const) {
  test(`the home page follows the OS in ${scheme} mode`, async ({ page }) => {
    const shot = screenshots(page)
    await page.emulateMedia({ colorScheme: scheme })
    await gotoHydrated(page, '/')
    const body = page.locator('body')
    await expect(body).toHaveCSS('background-color', background)
    await expect(body).toHaveCSS('background-image', /radial-gradient/)
    await expect(page.getByRole('heading', { name: 'Venuta' })).toHaveCSS(
      'font-family',
      /Plus Jakarta Sans/,
    )
    // Green to teal with dark text, the same in both modes.
    const signUp = page.getByRole('link', { name: 'Sign up' })
    await expect(signUp).toHaveCSS('background-image', /rgb\(50, 179, 100\).*rgb\(0, 166, 174\)/)
    await expect(signUp).toHaveCSS('color', 'rgb(2, 17, 9)')
    await focusIsVisible(page)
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
  await expect(page.getByRole('button', { name: 'Email me a code' })).toBeVisible()
  await layoutShots(page, shot, 'sign-up')
  await page.getByRole('banner').getByRole('link', { name: 'Sign in' }).click()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await layoutShots(page, shot, 'sign-in')
})
