import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { linkInEmailTo } from './mailpit'
import { signIn, useOwnClientIp } from './session'
import { screenshots } from './shots'

test('a visitor signs up, verifies their email, signs in, creates an Org and signs out', async ({
  page,
}) => {
  const email = `${randomUUID()}@example.com`
  const password = 'correct horse battery staple'
  const shot = screenshots(page)
  await useOwnClientIp(page)

  await page.goto('/sign-up')
  await page.getByLabel('Name').fill('Ada Lovelace')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign up' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await shot('check-email')

  // Signing in before verifying offers to resend the email. Resend signs in again
  // with the same password, which sends a fresh link; that link works.
  await page.goto('/sign-in')
  await signIn(page, email, password)
  await expect(page.getByText('Verify your email first')).toBeVisible()
  await page.getByRole('button', { name: 'Resend email' }).click()
  await expect(page.getByText('Email sent. Check your inbox.')).toBeVisible()

  await page.goto(await linkInEmailTo(email))
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible()
  await shot('email-verified')

  await page.getByRole('link', { name: 'Sign in' }).click()
  await signIn(page, email, password)
  await expect(page.getByText(`Signed in as Ada Lovelace (${email})`)).toBeVisible()
  await shot('signed-in')

  // A new Person creates an Org, becomes its owner and lands on its page.
  const slug = `acme-${randomUUID().slice(0, 8)}`
  await page.getByRole('link', { name: 'Create an organization' }).click()
  await page.getByLabel('Name').fill('Acme Events')
  await page.getByLabel('URL').fill('sign-in')
  await page.getByRole('button', { name: 'Create organization' }).click()
  await expect(page.getByText('not a reserved word')).toBeVisible()
  await shot('reserved-slug-rejected')

  await page.getByLabel('URL').fill(slug)
  await page.getByRole('button', { name: 'Create organization' }).click()
  await expect(page).toHaveURL(new RegExp(`/${slug}$`))
  await expect(page.getByRole('heading', { name: 'Acme Events' })).toBeVisible()
  await expect(page.getByText('You are owner of this organization.')).toBeVisible()
  const switcher = page.getByRole('navigation', { name: 'Your organizations' })
  await expect(switcher.getByRole('link', { name: 'Acme Events' })).toHaveAttribute(
    'aria-current',
    'page',
  )
  await shot('org-created')

  await page.goto('/')
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()

  await page.goto(`/${slug}`)
  await expect(page).toHaveURL(/\/sign-in/)
})
