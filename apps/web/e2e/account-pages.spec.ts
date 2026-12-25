import type { Page } from '@playwright/test'
import { newEmail, password, signedInPerson, signInPage } from './arrange'
import { expect, test } from './fixtures'
import { focusIsVisible, layoutShots, mainButtonIs } from './layout'
import { codeFor } from './mailpit'
import { gotoHydrated, setOwnClientIp } from './session'
import { screenshots } from './shots'

/** The page is one rounded card with a plain title in it. */
async function isCard(page: Page, title: string) {
  const card = page.locator('body > main > [data-slot=card]')
  await expect(card).toHaveCount(1)
  await expect(card).toHaveCSS('border-radius', '17px')
  const heading = card.getByRole('heading', { level: 1, name: title })
  await expect(heading).toBeVisible()
  await expect(heading).toHaveCSS('font-family', /Plus Jakarta Sans/)
  await expect(heading).toHaveCSS('text-transform', 'none')
}

for (const [path, title, mainButton] of [
  ['/sign-in', 'Sign in', 'Sign in'],
  ['/sign-up', 'Create your account', 'Email me a code'],
  ['/forgot-password', 'Reset your password', 'Send reset link'],
  ['/reset-password?token=any', 'Set a new password', 'Set password'],
  ['/reset-password', 'Link expired or invalid', 'Request a new link'],
  ['/invitations/unknown', "You're invited", 'Sign in'],
  ['/no-such-page', 'Page not found', 'Home'],
] as const) {
  test(`a visitor sees ${path} as a card with one main button`, async ({ page }) => {
    const shot = screenshots(page)
    await gotoHydrated(page, path)
    await isCard(page, title)
    await mainButtonIs(page, mainButton)
    await layoutShots(page, shot, 'card')
    await focusIsVisible(page)
  })
}

for (const [path, title, mainButton] of [
  ['/profile', 'Your profile', 'Save'],
  ['/new', 'Create an organization', 'Create organization'],
] as const) {
  test(`a signed-in Person sees ${path} as a card with one main button`, async ({ page }) => {
    await signInPage(page, 'Ada Lovelace')
    const shot = screenshots(page)
    await gotoHydrated(page, path)
    await isCard(page, title)
    await mainButtonIs(page, mainButton)
    await layoutShots(page, shot, 'card')
    await focusIsVisible(page)
  })
}

test('the home page has one main button, signed out and signed in', async ({ page }) => {
  const shot = screenshots(page)
  await gotoHydrated(page, '/')
  await isCard(page, 'Venuta')
  await mainButtonIs(page, 'Sign up')
  await layoutShots(page, shot, 'signed-out')
  await signInPage(page, 'Ada Lovelace')
  await gotoHydrated(page, '/')
  await mainButtonIs(page, 'Create an organization')
  await layoutShots(page, shot, 'signed-in')
  await focusIsVisible(page)
})

test('a visitor signs up by keyboard', async ({ page }) => {
  const email = newEmail()
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, '/sign-up')
  await page.getByLabel('Email').focus()
  await page.keyboard.type(email)
  await page.keyboard.press('Enter')
  const field = page.getByLabel('6-digit code')
  await expect(field).toBeVisible()
  await mainButtonIs(page, 'Continue')
  await field.fill(await codeFor(email))
  await layoutShots(page, shot, 'enter-code')
  await field.press('Enter')
  await isCard(page, 'Finish your account')
  await mainButtonIs(page, 'Save and continue')
  await layoutShots(page, shot, 'name-and-password')
  await page.getByLabel('Name').focus()
  await page.keyboard.type('Ada Lovelace')
  await page.keyboard.press('Tab')
  await expect(page.getByLabel('Email')).toBeFocused()
  await page.keyboard.press('Tab')
  await page.keyboard.type(password)
  await page.keyboard.press('Enter')
  await expect(page.getByText(`Signed in as Ada Lovelace (${email})`)).toBeVisible()
})

test('a Person signs in with a code by keyboard', async ({ page, request }) => {
  const { email } = await signedInPerson(request, 'Grace Hopper')
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, '/sign-in')
  await page.getByRole('button', { name: 'Email me a code instead' }).press('Enter')
  await mainButtonIs(page, 'Email me a code')
  await shot('ask-for-code')
  await page.getByLabel('Email').fill(email)
  await page.keyboard.press('Enter')
  const field = page.getByLabel('6-digit code')
  await expect(field).toBeVisible()
  await mainButtonIs(page, 'Sign in')
  await field.fill(await codeFor(email))
  await layoutShots(page, shot, 'enter-code')
  await field.press('Enter')
  await expect(page.getByText('Signed in as Grace Hopper')).toBeVisible()
})
