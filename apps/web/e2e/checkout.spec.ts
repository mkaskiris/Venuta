import type { APIRequestContext, Page } from '@playwright/test'
import {
  addTicketType,
  connectStripe,
  createEvent,
  createOrg,
  publishEvent,
  signedInPerson,
  signInPage,
  supportEmail,
  testStripeAccount,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo } from './mailpit'
import { gotoHydrated } from './session'
import { screenshots } from './shots'
import { deliverCheckoutCompleted } from './stripe'

// Stripe's card form is an Elements iframe on its hosted page.
const cardForm = (page: Page) => page.frameLocator('iframe[title="Secure embedded form frame"]')

/** Waits until Stripe Checkout can be read and paid, and returns its URL. */
async function checkoutLoaded(page: Page) {
  await page.waitForURL(/^https:\/\/checkout\.stripe\.com\//)
  await expect(page.getByText('€121.00').first()).toBeVisible()
  await expect(cardForm(page).getByLabel('Card number')).toBeVisible()
  // Stripe fades in its page, then the Apple Pay button, which pushes the card form down.
  // Playwright counts a transparent element as visible.
  await expect(page.locator('.App')).toHaveCSS('opacity', '1')
  await expect(cardForm(page).locator('.p-ExpressCheckoutView')).toHaveCSS('opacity', '1')
  return page.url()
}

async function fillTestCard(page: Page) {
  const form = cardForm(page)
  await form.getByLabel('Card number').fill('4242 4242 4242 4242')
  await form.getByLabel('Expiration (MM/YY)').fill('12 / 34')
  await form.getByLabel('Security code').fill('123')
  await form.getByLabel('Name on card').fill('Ada Attendee')
  // Stripe defaults the country from the IP; a US runner then gets a required ZIP code.
  await form.getByLabel('Country').selectOption({ label: 'Netherlands' })
}

/** Pays the filled-in Checkout, delivers its webhook and expects the Event page to say so. */
async function payAndExpectRegistered(
  page: Page,
  request: APIRequestContext,
  { slug, accountId }: { slug: string; accountId: string },
) {
  const checkoutUrl = page.url()
  await cardForm(page).getByTestId('payment-form-submit-button').click()
  await page.waitForURL(new RegExp(`/events/${slug}$`))
  await deliverCheckoutCompleted(request, checkoutUrl, accountId)
  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByText("You're registered")).toBeVisible()
}

test('a Person buys a paid ticket on Stripe Checkout with a test card and is registered', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await connectStripe(org, accountId ?? '')
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 12100, vatRateBp: 2100 })
  await publishEvent(owner, org, slug)
  const buyer = await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const vip = page.getByRole('listitem').filter({ hasText: 'VIP' })

  await gotoHydrated(page, `/events/${slug}`)
  await expect(vip).toContainText('€121.00')
  await shot('paid-ticket-type')

  await vip.getByRole('button', { name: 'Buy ticket' }).click()
  await checkoutLoaded(page)
  await fillTestCard(page)
  await shot('stripe-checkout')
  await payAndExpectRegistered(page, request, { slug, accountId: accountId ?? '' })
  await expect(
    page.getByText('To cancel a paid registration, write to the organizers.'),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel registration' })).toHaveCount(0)
  await shot('registered')

  const email = await emailTo(buyer.email, "You're registered for Tech Summit")
  expect(email.Text).toContain(supportEmail)
})

test('a Person who left Checkout starts again, can no longer pay the old Checkout and is registered by the new one', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await connectStripe(org, accountId ?? '')
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 12100, vatRateBp: 2100 })
  await publishEvent(owner, org, slug)
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const vip = page.getByRole('listitem').filter({ hasText: 'VIP' })

  await gotoHydrated(page, `/events/${slug}`)
  await vip.getByRole('button', { name: 'Buy ticket' }).click()
  const firstCheckoutUrl = await checkoutLoaded(page)
  await shot('first-checkout')

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByText('Payment in progress')).toBeVisible()
  const startAgain = page.getByRole('button', { name: 'Start again' })
  await expect(startAgain).toBeVisible()
  await shot('payment-in-progress')

  await startAgain.click()
  const newCheckoutUrl = await checkoutLoaded(page)
  expect(newCheckoutUrl).not.toBe(firstCheckoutUrl)
  await shot('new-checkout')

  // Stripe shows the same page for a paid Checkout; nothing is paid yet, so this one expired.
  const oldTab = await page.context().newPage()
  await oldTab.goto(firstCheckoutUrl)
  await expect(oldTab.getByRole('heading', { name: 'You’re all done here' })).toBeVisible()
  await expect(oldTab.getByText('this checkout session has timed out')).toBeVisible()
  // Stripe's loading skeleton fades out behind the message, then leaves the page.
  await expect(oldTab.locator('.LOADING-container')).toHaveCount(0)
  await shot('first-checkout-expired', oldTab)
  await oldTab.close()

  await fillTestCard(page)
  await payAndExpectRegistered(page, request, { slug, accountId: accountId ?? '' })
  await shot('registered')
})
