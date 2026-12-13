import { randomUUID } from 'node:crypto'
import { expect, test } from './fixtures'
import { layoutShots } from './layout'
import { linkInEmailTo } from './mailpit'
import { gotoHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'

test('a visitor signs up, verifies their email, signs in, creates an Org and signs out', async ({
  page,
}) => {
  const email = `${randomUUID()}@example.com`
  const password = 'correct horse battery staple'
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, '/sign-up')
  await page.getByLabel('Name').fill('Ada Lovelace')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign up' }).click()
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
  await shot('check-email')

  // Signing in before verifying offers to resend the email. Resend signs in again
  // with the same password, which sends a fresh link; that link works.
  await gotoHydrated(page, '/sign-in')
  await signIn(page, email, password)
  await expect(page.getByText('Verify your email first')).toBeVisible()
  await page.getByRole('button', { name: 'Resend email' }).click()
  await expect(page.getByText('Email sent. Check your inbox.')).toBeVisible()

  await gotoHydrated(page, await linkInEmailTo(email))
  await expect(page.getByRole('heading', { name: 'Email verified' })).toBeVisible()
  await layoutShots(page, shot, 'email-verified')

  await page.getByRole('main').getByRole('link', { name: 'Sign in' }).click()
  await signIn(page, email, password)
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
})
