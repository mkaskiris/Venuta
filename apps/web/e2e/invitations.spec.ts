import type { Page } from '@playwright/test'
import {
  addMember,
  createOrg,
  invite,
  newEmail,
  password,
  personWithPassword,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport, layoutShots, mainButtonIs } from './layout'
import { linkInEmailTo } from './mailpit'
import { confirmEmail, gotoHydrated, reloadHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'

const invitationSubject = "You're invited"

/** The page's server-rendered HTML, as the browser's session would get it before hydrating. */
async function serverHtml(page: Page, url: string) {
  return (await page.request.get(url)).text()
}

test('an owner invites someone, who signs up and accepts from the emailed link', async ({
  page,
  browser,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const shot = screenshots(page)
  const email = newEmail()

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await page.getByRole('link', { name: 'Members' }).click()
  await expect(page.getByRole('heading', { name: 'Invite a member' })).toBeVisible()
  await shot('members-page')

  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Role').selectOption('admin')
  await page.getByRole('button', { name: 'Send invitation' }).click()
  await expect(page.getByText(`Invitation sent to ${email}.`)).toBeVisible()
  await expect(page.getByRole('listitem').filter({ hasText: email })).toContainText('As admin')
  await shot('invitation-pending')

  // The invitee opens the link before having an account.
  const invitee = await browser.newPage()
  const inviteeShot = screenshots(invitee)
  await setOwnClientIp(invitee)
  const link = await linkInEmailTo(email, invitationSubject)
  expect(await serverHtml(invitee, link)).toContain(
    'Sign in or sign up with the email address this invitation was sent to.',
  )
  await gotoHydrated(invitee, link)
  await expect(invitee.getByRole('heading', { name: "You're invited" })).toBeVisible()
  await expect(invitee.getByRole('link', { name: 'Sign up' })).toBeVisible()
  await layoutShots(invitee, inviteeShot, 'signed-out')

  await invitee.getByRole('link', { name: 'Sign up' }).click()
  await confirmEmail(invitee, email)
  await invitee.getByLabel('Name').fill('Ivy Invitee')
  await invitee.getByLabel('Password').fill(password)
  await invitee.getByRole('button', { name: 'Save and continue' }).click()
  await expect(invitee).toHaveURL(link)
  await expect(invitee.getByRole('heading', { name: 'Join Acme' })).toBeVisible()
  await mainButtonIs(invitee, 'Accept')
  await layoutShots(invitee, inviteeShot, 'invitation')

  await invitee.getByRole('button', { name: 'Accept' }).click()
  await expect(invitee).toHaveURL(new RegExp(`/orgs/${org.slug}$`))
  await expect(invitee.getByText('You are admin of this organization.')).toBeVisible()
  await inviteeShot('member-of-org')

  await reloadHydrated(page)
  await expect(page.getByText('No pending invitations.')).toBeVisible()
  await shot('no-pending-invitations')
})

test('an invited Person signs in with their password and accepts', async ({ page, request }) => {
  const { email } = await personWithPassword(request, 'Ivy Invitee')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const invitation = await invite(owner, org, email, 'staff')
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, `/invitations/${invitation.id}`)
  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
  await signIn(page, email, password)
  await expect(page).toHaveURL(`/invitations/${invitation.id}`)
  await expect(page.getByRole('heading', { name: 'Join Acme' })).toBeVisible()
  await shot('back-on-the-invitation')
  await page.getByRole('button', { name: 'Accept' }).click()
  await expect(page.getByText('You are staff of this organization.')).toBeVisible()
})

test('an invitee who goes from signing in to signing up, without a password, accepts', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const email = newEmail()
  const invitation = await invite(owner, org, email, 'staff')
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, `/invitations/${invitation.id}`)
  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
  await page.getByRole('link', { name: 'Create an account' }).click()
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await confirmEmail(page, email)
  await page.getByLabel('Name').fill('Ivy Invitee')
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page).toHaveURL(`/invitations/${invitation.id}`)
  await expect(page.getByRole('heading', { name: 'Join Acme' })).toBeVisible()
  await shot('back-on-the-invitation')
  await page.getByRole('button', { name: 'Accept' }).click()
  await expect(page.getByText('You are staff of this organization.')).toBeVisible()
})

test('someone who signs up from an invitation with another address is refused', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const invitation = await invite(owner, org, newEmail(), 'staff')
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, `/invitations/${invitation.id}`)
  await page.getByRole('link', { name: 'Sign up' }).click()
  await confirmEmail(page, newEmail())
  await page.getByLabel('Name').fill('Nora Stranger')
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page).toHaveURL(`/invitations/${invitation.id}`)
  await expect(
    page.getByRole('heading', { name: 'This invitation is for someone else' }),
  ).toBeVisible()
  await shot('wrong-address')
})

test('an invited Person accepts from the home page', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const email = newEmail()
  await invite(owner, org, email, 'staff')
  await signInPage(page, 'Ivy Invitee', email)
  const shot = screenshots(page)

  expect(await serverHtml(page, '/')).toContain('Acme invited you as staff.')
  await gotoHydrated(page, '/')
  await expect(page.getByText('Acme invited you as staff.')).toBeVisible()
  await mainButtonIs(page, 'Create an organization')
  await layoutShots(page, shot, 'home-invitation')

  await page.getByRole('button', { name: 'Accept' }).click()
  const switcher = page.getByRole('navigation', { name: 'Your organizations' })
  await expect(switcher.getByRole('link', { name: 'Acme' })).toBeVisible()
  await expect(page.getByText('Acme invited you as staff.')).toHaveCount(0)
  await shot('org-in-switcher')
})

test('an owner revokes an invitation, whose link then no longer works', async ({
  page,
  browser,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const email = newEmail()
  const invitation = await invite(owner, org, email, 'staff')
  const shot = screenshots(page)

  const calls: string[] = []
  const recordCall = (request: { url: () => string }) => {
    calls.push(new URL(request.url()).pathname)
  }
  page.on('request', recordCall)
  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  await expect(page.getByRole('listitem').filter({ hasText: email })).toContainText('As staff')
  page.off('request', recordCall)
  // The loader prefetched them on the server.
  expect(calls).not.toContain('/api/rpc/invitation/listOfOrg')
  await shot('invitation-pending')

  await page.getByRole('button', { name: `Revoke the invitation for ${email}` }).click()
  await expect(page.getByText('No pending invitations.')).toBeVisible()
  await shot('invitation-revoked')

  const invitee = await browser.newPage()
  await signInPage(invitee, 'Ivy Invitee', email)
  expect(await serverHtml(invitee, `/invitations/${invitation.id}`)).toContain(
    'Invitation no longer valid',
  )
  await invitee.goto(`/invitations/${invitation.id}`)
  await expect(invitee.getByRole('heading', { name: 'Invitation no longer valid' })).toBeVisible()
  await expect(invitee.getByRole('link', { name: 'See your invitations' })).toBeVisible()
  await mainButtonIs(invitee, 'Back to home')
  await screenshots(invitee)('link-refused')
})

test('a Person signed in with another address is refused', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const invitation = await invite(owner, org, newEmail(), 'admin')
  await signInPage(page, 'Nora Stranger')
  const shot = screenshots(page)

  expect(await serverHtml(page, `/invitations/${invitation.id}`)).toContain(
    'This invitation is for someone else',
  )
  await gotoHydrated(page, `/invitations/${invitation.id}`)
  await expect(
    page.getByRole('heading', { name: 'This invitation is for someone else' }),
  ).toBeVisible()
  await shot('wrong-address')
})

test('staff have no Members page, and are sent back to the Org page', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, await signInPage(page, 'Stacy Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await expect(page.getByText('You are staff of this organization.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Members' })).toHaveCount(0)
  await shot('org-page-no-members-link')

  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}$`))
  await shot('members-redirects-to-org-page')
})

test('an invitee can read a long Org name on a phone and decline', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'NorthwindCollective'.repeat(4) })
  const person = await signInPage(page, 'Ivy Invitee')
  const invitation = await invite(owner, org, person.email, 'staff')
  const shot = screenshots(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await gotoHydrated(page, '/')
  await expect(page.getByText(`${org.name} invited you as staff.`)).toBeVisible()
  await fitsViewport(page)
  await shot('home-long-name')
  await gotoHydrated(page, `/invitations/${invitation.id}`)
  await expect(page.getByRole('heading', { name: `Join ${org.name}` })).toBeVisible()
  await fitsViewport(page)
  await shot('invitation-long-name')
  await page.getByRole('button', { name: 'Decline' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByText('Signed in as Ivy Invitee')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Accept' })).toHaveCount(0)
})
