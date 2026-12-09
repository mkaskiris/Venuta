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

test('a Person accepts the Org’s terms, buys a paid ticket on Stripe Checkout with a test card and is registered', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme', termsUrl: 'https://acme.example/terms' })
  await connectStripe(org, accountId ?? '')
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 12100, vatRateBp: 2100 })
  await publishEvent(owner, org, slug)
  const buyer = await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const vip = page.getByRole('listitem').filter({ hasText: 'VIP' })

  const buy = vip.getByRole('button', { name: 'Buy ticket' })
  const refundPolicy = page.getByText("Refunds are at the organizer's discretion.")

  await gotoHydrated(page, `/events/${slug}`)
  await expect(vip).toContainText('€121.00')
  await expect(refundPolicy).toBeVisible()
  await expect(buy).toBeDisabled()
  await shot('paid-ticket-type')

  await page.getByRole('checkbox', { name: "I accept the organizer's terms" }).check()
  await buy.click()
  await page.waitForURL(/^https:\/\/checkout\.stripe\.com\//)
  const checkoutUrl = page.url()
  await expect(page.getByText('€121.00').first()).toBeVisible()
  // Stripe's card form is an Elements iframe on its hosted page.
  const form = page.frameLocator('iframe[title="Secure embedded form frame"]')
  await expect(form.getByText('By paying you agree to the terms')).toBeVisible()
  await form.getByLabel('Card number').fill('4242 4242 4242 4242')
  await form.getByLabel('Expiration (MM/YY)').fill('12 / 34')
  await form.getByLabel('Security code').fill('123')
  await form.getByLabel('Name on card').fill('Ada Attendee')
  // Stripe defaults the country from the IP; a US runner then gets a required ZIP code.
  await form.getByLabel('Country').selectOption({ label: 'Netherlands' })
  await shot('stripe-checkout')
  await form.getByTestId('payment-form-submit-button').click()

  await page.waitForURL(new RegExp(`/events/${slug}$`))
  await deliverCheckoutCompleted(request, checkoutUrl, accountId ?? '')
  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByText("You're registered")).toBeVisible()
  await expect(refundPolicy).toBeVisible()
  await shot('registered')

  const email = await emailTo(buyer.email, "You're registered for Tech Summit")
  expect(email.Text).toContain(supportEmail)
})
