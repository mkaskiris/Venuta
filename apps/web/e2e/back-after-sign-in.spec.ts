import type { APIRequestContext, Page } from '@playwright/test'
import { createOrg, invite, password, publishedEvent, signedInPerson } from './arrange'
import { expect, test } from './fixtures'
import { linkInEmailTo } from './mailpit'
import { gotoHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'

const headerSignIn = (page: Page) => page.getByRole('banner').getByRole('link', { name: 'Sign in' })

/** Ivy Invitee, who has a password, and the page inviting them to join Acme. */
async function invitedPerson(request: APIRequestContext) {
  const { email } = await signedInPerson(request, 'Ivy Invitee')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const { id } = await invite(owner, org, email, 'staff')
  return { email, invitation: `/invitations/${id}` }
}

/** From the invitation to its sign-in page, and on to "Forgot password?". */
async function forgetPassword(page: Page, invitation: string) {
  await gotoHydrated(page, invitation)
  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible()
}

async function backToSignIn(page: Page) {
  await page.getByRole('link', { name: 'Back to sign in' }).click()
  // The forgot page has an Email field too, so wait for the sign-in page's own.
  await expect(page.getByLabel('Password')).toBeVisible()
}

async function isBackOnInvitation(page: Page, invitation: string) {
  await expect(page).toHaveURL(invitation)
  await expect(page.getByRole('heading', { name: 'Join Acme' })).toBeVisible()
}

test('a visitor who signs in from the header of an Event page comes back to it', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  const { email } = await signedInPerson(request, 'Ada Lovelace')
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, `/events/${slug}`)
  await shot('event-signed-out')
  await headerSignIn(page).click()
  await signIn(page, email, password)
  await expect(page).toHaveURL(`/events/${slug}`)
  await expect(page.getByRole('button', { name: 'Ada Lovelace' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tech Summit', level: 1 })).toBeVisible()
  await shot('back-on-the-event')
})

test('an invitee who signs in from the header, clicking it twice, comes back and accepts', async ({
  page,
  request,
}) => {
  const { email, invitation } = await invitedPerson(request)
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, invitation)
  await headerSignIn(page).click()
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible()
  await headerSignIn(page).click()
  await signIn(page, email, password)
  await isBackOnInvitation(page, invitation)
  await shot('back-on-the-invitation')
  await page.getByRole('button', { name: 'Accept' }).click()
  await expect(page.getByText('You are staff of this organization.')).toBeVisible()
})

test('an invitee who goes to reset their password and back to sign in comes back', async ({
  page,
  request,
}) => {
  const { email, invitation } = await invitedPerson(request)
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await forgetPassword(page, invitation)
  await backToSignIn(page)
  await signIn(page, email, password)
  await isBackOnInvitation(page, invitation)
  await shot('back-on-the-invitation')
})

test('an invitee who resets their password by email comes back, also after a used link', async ({
  page,
  request,
  browser,
}) => {
  const { email, invitation } = await invitedPerson(request)
  const newPassword = 'a brand new passphrase'
  await setOwnClientIp(page)
  await forgetPassword(page, invitation)
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Send reset link' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()

  // On another device, so only the link can carry the invitation.
  const resetLink = await linkInEmailTo(email, 'Reset your Venuta password')
  const device = await browser.newPage()
  const shot = screenshots(device)
  await setOwnClientIp(device)
  await gotoHydrated(device, resetLink)
  await device.getByLabel('New password').fill(newPassword)
  await device.getByRole('button', { name: 'Set password' }).click()
  await expect(device.getByRole('heading', { name: 'Password changed' })).toBeVisible()
  await shot('password-changed')
  await device.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
  await signIn(device, email, newPassword)
  await isBackOnInvitation(device, invitation)
  await shot('back-on-the-invitation')

  await gotoHydrated(page, resetLink)
  await expect(page.getByRole('heading', { name: 'Link expired or invalid' })).toBeVisible()
  await page.getByRole('link', { name: 'Request a new link' }).click()
  await backToSignIn(page)
  await signIn(page, email, newPassword)
  await isBackOnInvitation(page, invitation)
})

test('the reset and sign-in pages ignore a return address on another site', async ({
  page,
  request,
}) => {
  const { email } = await signedInPerson(request, 'Ada Lovelace')
  const elsewhere = `?redirect=${encodeURIComponent('https://evil.example/')}`
  await setOwnClientIp(page)

  await gotoHydrated(page, `/reset-password${elsewhere}`)
  await expect(page.getByRole('link', { name: 'Request a new link' })).toHaveAttribute(
    'href',
    '/forgot-password',
  )
  await expect(headerSignIn(page)).toHaveAttribute('href', '/sign-in')

  await gotoHydrated(page, `/sign-in${elsewhere}`)
  await signIn(page, email, password)
  await expect(page.getByText(`Signed in as Ada Lovelace (${email})`)).toBeVisible()
})
