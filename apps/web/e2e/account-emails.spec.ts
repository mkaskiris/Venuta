import type { Page } from '@playwright/test'
import {
  type ApiPerson,
  createOrg,
  invite,
  newEmail,
  personWithPassword,
  signedInPerson,
} from './arrange'
import { expect, test } from './fixtures'
import { layoutShots } from './layout'
import { emailTo, mailpitUrl } from './mailpit'
import { screenshots } from './shots'

// The emails as Mailpit renders them; what Gmail or Outlook change needs real sending.

async function openEmailTo(page: Page, address: string) {
  const { ID } = await emailTo(address)
  await page.goto(`${mailpitUrl}/view/${ID}.html`)
}

async function requestCode(person: ApiPerson, email: string) {
  await person.post('/email-otp/send-verification-otp', { email, type: 'sign-in' })
}

test('the sign-in code email shows the code', async ({ page, request }) => {
  const email = newEmail()
  await requestCode(await signedInPerson(request, 'Ada Lovelace'), email)
  await openEmailTo(page, email)
  await layoutShots(page, screenshots(page), 'sign-in-code')
  await expect(page.getByRole('heading', { name: 'Your sign-in code' })).toBeVisible()
  await expect(page.getByText(/^\d{6}$/)).toBeVisible()
})

test('the password reset email has one button, to set a new password', async ({
  page,
  request,
}) => {
  const person = await personWithPassword(request, 'Ada Lovelace')
  await person.post('/request-password-reset', {
    email: person.email,
    redirectTo: '/reset-password',
  })
  await openEmailTo(page, person.email)
  await layoutShots(page, screenshots(page), 'password-reset')
  await expect(page.getByRole('link')).toHaveText(['Set a new password'])
})

test('the invitation email has one button, to view the invitation', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const email = newEmail()
  await invite(owner, await createOrg(owner, { name: 'Acme' }), email, 'admin')
  await openEmailTo(page, email)
  await layoutShots(page, screenshots(page), 'invitation')
  await expect(page.getByRole('link')).toHaveText(['View invitation'])
})
