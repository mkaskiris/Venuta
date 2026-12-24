import { randomUUID } from 'node:crypto'
import type { Page } from '@playwright/test'
import { newEmail, password, publishedEvent, signedInPerson } from './arrange'
import { expect, test } from './fixtures'
import { layoutShots } from './layout'
import { codeFor } from './mailpit'
import { gotoHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'

/** Fills in the email on the sign-up page and the code sent to it. */
async function confirmEmail(page: Page, email: string) {
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await page.getByLabel('6-digit code').fill(await codeFor(email))
  await page.getByRole('button', { name: 'Continue' }).click()
}

const lastStep = (page: Page) => page.getByRole('heading', { name: 'Finish your account' })

test('a visitor signs up with a code and a password, creates an Org, signs out and signs in with the password', async ({
  page,
}) => {
  const email = newEmail()
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, '/sign-up')
  await layoutShots(page, shot, 'sign-up')
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  const field = page.getByLabel('6-digit code')
  await expect(field).toBeVisible()
  const code = await codeFor(email)
  await field.fill(code === '000000' ? '111111' : '000000')
  await page.getByRole('button', { name: 'Continue' }).click()
  await expect(page.getByRole('alert')).toContainText('That code is incorrect or has expired.')
  await shot('wrong-code')
  await field.fill(code)
  await page.getByRole('button', { name: 'Continue' }).click()

  await expect(lastStep(page)).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveValue('')
  await layoutShots(page, shot, 'name-and-password')
  await page.getByLabel('Name').fill('Ada Lovelace')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Save and continue' }).click()
  await expect(page.getByText(`Signed in as Ada Lovelace (${email})`)).toBeVisible()
  await shot('signed-in')

  // A new Person creates an Org, becomes its owner and lands on its page.
  const slug = `acme-${randomUUID().slice(0, 8)}`
  await page.getByRole('link', { name: 'Create an organization' }).click()
  await expect(page.getByLabel('Support email')).toHaveValue(email)
  await layoutShots(page, shot, 'new-org')
  await page.getByLabel('Name').fill('Acme Events')
  await page.getByLabel('URL').fill(slug)
  await page.getByRole('button', { name: 'Create organization' }).click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${slug}$`))
  await expect(page.getByRole('heading', { name: 'Acme Events' })).toBeVisible()
  await expect(page.getByText('You are owner of this organization.')).toBeVisible()
  await page.getByRole('button', { name: /Acme Events owner/i }).click()
  const switcher = page.getByRole('navigation', { name: 'Your organizations' })
  await expect(switcher.getByRole('link', { name: 'Acme Events' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await shot('org-created')

  await gotoHydrated(page, '/')
  await page.getByRole('button', { name: 'Ada Lovelace' }).click()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()

  await gotoHydrated(page, `/orgs/${slug}`)
  await expect(page).toHaveURL(/\/sign-in/)
  await signIn(page, email, password)
  await expect(page).toHaveURL(`/orgs/${slug}`)
  await expect(page.getByRole('heading', { name: 'Acme Events' })).toBeVisible()
  await shot('signed-in-with-password')
})

test('a visitor signs up from an Event without a password and returns to it', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('link', { name: 'Use a password' }).click()
  await page.getByRole('link', { name: 'Create an account' }).click()
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await confirmEmail(page, newEmail())

  await expect(lastStep(page)).toBeVisible()
  const notNow = page.getByRole('button', { name: 'Not now' })
  await notNow.click()
  await expect(page.getByRole('alert')).toContainText('Enter a name')
  await shot('name-missing')
  await page.getByLabel('Name').fill('Grace Hopper')
  await notNow.click()

  await expect(page).toHaveURL(`/events/${slug}`)
  await expect(page.getByRole('banner').getByRole('button', { name: 'Grace Hopper' })).toBeVisible()
  await shot('back-on-the-event')
})

test('a Person with a password who signs up again is signed in and keeps it', async ({
  page,
  request,
}) => {
  const { email } = await signedInPerson(request, 'Grace Hopper')
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, '/sign-up')
  await confirmEmail(page, email)
  await expect(page.getByText(`Signed in as Grace Hopper (${email})`)).toBeVisible()
  await shot('signed-in')
})

test('a Person without a password who signs up keeps their name and is offered one', async ({
  page,
  request,
}) => {
  const { email } = await signedInPerson(request, 'Grace Hopper', undefined, undefined, {
    withPassword: false,
  })
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, '/sign-up')
  await confirmEmail(page, email)
  await expect(lastStep(page)).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveValue('Grace Hopper')
  await shot('name-and-password')
})
