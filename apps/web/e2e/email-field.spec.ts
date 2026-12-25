import type { Locator, Page } from '@playwright/test'
import {
  createOrg,
  eventWithFreeTicketTypes,
  newEmail,
  password,
  personWithPassword,
  publishedEvent,
  register,
  signInPage,
} from './arrange'
import { chooseTickets, panel } from './buying'
import { expect, test } from './fixtures'
import { settled } from './layout'
import { gotoHydrated, setOwnClientIp } from './session'
import { screenshots } from './shots'

/** The browser accepts it, and the server refuses it. */
const unfinished = 'ada@example'

/**
 * Submits `form` with an unfinished address, which the field refuses, then corrects it to `email`
 * and submits again.
 */
async function correctsEmail(
  page: Page,
  form: Locator,
  { label = 'Email', submit, email }: { label?: string; submit: string; email: string },
) {
  const shot = screenshots(page)
  const field = form.getByLabel(label)
  const button = form.getByRole('button', { name: submit, exact: true })
  await field.fill(unfinished)
  await expect(field).not.toHaveAttribute('aria-invalid')
  await button.click()
  await expect(field).toHaveAccessibleDescription(/Enter a valid email address\.$/)
  await expect(field).toBeFocused()
  await expect(field).toHaveValue(unfinished)
  await expect(form.getByRole('alert')).toHaveCount(0)
  await settled(page)
  await shot('invalid-email')
  await field.fill(email)
  await expect(field).not.toHaveAttribute('aria-invalid')
  await button.click()
}

test('an owner corrects the email of a Member they invite', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const email = newEmail()
  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  await correctsEmail(page, page.getByRole('main'), { submit: 'Send invitation', email })
  await expect(page.getByText(`Invitation sent to ${email}.`)).toBeVisible()
  await expect(page.getByLabel('Email')).toHaveValue('')
})

test('a Buyer corrects the email of the Attendee they change', async ({ page, request }) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit', namedTickets: true })
  const buyer = await signInPage(page, 'Ada King')
  await register(buyer, slug, [
    { name: 'Ada King', email: buyer.email },
    { name: 'Grace Hopper', email: newEmail() },
  ])
  const email = newEmail()
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  const tickets = page.getByRole('region', { name: 'Tickets' })
  const edit = tickets.getByRole('button', { name: /^Edit the attendee/ })
  await edit.click()
  await correctsEmail(page, tickets, { submit: 'Save', email })
  await expect(tickets.getByLabel('Email')).toHaveCount(0)
  await edit.click()
  await expect(tickets.getByLabel('Email')).toHaveValue(email)
})

test('a Person corrects their email while signing in with a password', async ({
  page,
  request,
}) => {
  const { email } = await personWithPassword(request, 'Ada King')
  await setOwnClientIp(page)
  await gotoHydrated(page, '/sign-in')
  await page.getByLabel('Password').fill(password)
  await correctsEmail(page, page.getByRole('main'), { submit: 'Sign in', email })
  await expect(page.getByText(`Signed in as Ada King (${email})`)).toBeVisible()
})

test('a Person corrects their email while signing in with a password in the buying card', async ({
  page,
  request,
}) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['Gold'] })
  const { email } = await personWithPassword(request, 'Ada King')
  await setOwnClientIp(page)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'Gold', 1)
  await panel(page)
    .getByRole('button', { name: /^Continue/ })
    .click()
  await panel(page).getByRole('button', { name: 'Sign in', exact: true }).click()
  await panel(page).getByLabel('Password').fill(password)
  await correctsEmail(page, panel(page), { submit: 'Sign in', email })
  await expect(page.getByRole('banner').getByRole('button', { name: 'Ada King' })).toBeVisible()
})

test('a Person corrects their email while asking for a password reset link', async ({ page }) => {
  await setOwnClientIp(page)
  await gotoHydrated(page, '/forgot-password')
  await correctsEmail(page, page.getByRole('main'), {
    submit: 'Send reset link',
    email: newEmail(),
  })
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible()
})

test('a visitor is told when only the browser refuses their address', async ({ page }) => {
  await gotoHydrated(page, '/sign-up')
  const field = page.getByLabel('Email')
  await field.fill('ada@acme-.example')
  await page.getByRole('button', { name: 'Email me a code' }).click()
  await expect(field).toHaveAccessibleDescription('Enter a valid email address.')
  await screenshots(page)('refused-by-the-browser')
})

test('a visitor corrects their email while asking for a code to sign up', async ({ page }) => {
  await setOwnClientIp(page)
  await gotoHydrated(page, '/sign-up')
  await correctsEmail(page, page.getByRole('main'), {
    submit: 'Email me a code',
    email: newEmail(),
  })
  await expect(page.getByLabel('6-digit code')).toBeVisible()
})

test('a Person corrects the support email of the Org they create', async ({ page }) => {
  await signInPage(page, 'Olive Owner')
  await gotoHydrated(page, '/new')
  await page.getByLabel('Name').fill('Acme')
  await page.getByLabel('URL').fill(`acme-${crypto.randomUUID().slice(0, 8)}`)
  await correctsEmail(page, page.getByRole('main'), {
    label: 'Support email',
    submit: 'Create organization',
    email: 'help@acme.example',
  })
  await expect(page.getByRole('heading', { name: 'Acme' })).toBeVisible()
})

test("an owner corrects their Org's support email in its settings", async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await correctsEmail(page, page.getByRole('main'), {
    label: 'Support email',
    submit: 'Save',
    email: 'tickets@acme.example',
  })
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}$`))
  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await expect(page.getByLabel('Support email')).toHaveValue('tickets@acme.example')
})
