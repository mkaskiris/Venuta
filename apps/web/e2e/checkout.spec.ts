import type { APIRequestContext, Page } from '@playwright/test'
import {
  type ApiOrg,
  addTicketType,
  connectStripe,
  createEvent,
  createOrg,
  disconnectStripe,
  publishEvent,
  signedInPerson,
  signInPage,
  supportEmail,
  testStripeAccount,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo } from './mailpit'
import { gotoHydrated, setOwnClientIp } from './session'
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

/** Expects an unpaid Checkout to have expired; Stripe shows the same page for a paid one. */
async function expectCheckoutExpired(page: Page) {
  await expect(page.getByRole('heading', { name: 'You’re all done here' })).toBeVisible()
  await expect(page.getByText('this checkout session has timed out')).toBeVisible()
  // Stripe's loading skeleton fades out behind the message, then leaves the page.
  await expect(page.locator('.LOADING-container')).toHaveCount(0)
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

const terms = 'https://acme.example/terms'

/** A Published Event of a new Org on the Stripe account, selling a VIP Ticket Type for €121.00. */
async function paidEvent(
  request: APIRequestContext,
  accountId: string,
  orgFields: { termsUrl?: string } = {},
) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme', ...orgFields })
  await connectStripe(org, accountId)
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 12100, vatRateBp: 2100 })
  await publishEvent(owner, org, slug)
  return { owner, org, slug }
}

/** The parts of the Event page a buyer uses before paying. */
function ticketSection(page: Page) {
  const vip = page.getByRole('listitem').filter({ hasText: 'VIP' })
  return {
    vip,
    buy: vip.getByRole('button', { name: 'Buy ticket' }),
    acceptTerms: page.getByRole('checkbox', { name: "I accept the organizer's terms" }),
    refundPolicy: page.getByText("Refunds are at the organizer's discretion."),
  }
}

/** Expects Stripe's terms line by its pay button, linking `url`, and scrolls to it. */
async function expectTermsAgreement(page: Page, url: string) {
  const agreement = cardForm(page).getByText('By paying you agree to the terms')
  await expect(agreement).toBeVisible()
  await expect(agreement.getByRole('link', { name: 'terms' })).toHaveAttribute('href', url)
  await agreement.scrollIntoViewIfNeeded()
}

test('a Person accepts the Org’s terms, buys a paid ticket on Stripe Checkout with a test card and is registered', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '', { termsUrl: terms })
  const buyer = await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const { vip, buy, acceptTerms, refundPolicy } = ticketSection(page)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(vip).toContainText('€121.00')
  await shot('paid-ticket-type')
  await expect(refundPolicy).toBeVisible()
  await expect(page.getByRole('link', { name: 'terms' })).toHaveAttribute('href', terms)
  await expect(buy).toBeDisabled()

  await acceptTerms.check()
  await expect(buy).toBeEnabled()
  await shot('terms-accepted')

  await buy.click()
  await checkoutLoaded(page)
  await fillTestCard(page)
  await expectTermsAgreement(page, terms)
  await shot('stripe-checkout')
  await payAndExpectRegistered(page, request, { slug, accountId: accountId ?? '' })
  await expect(
    page.getByText('To cancel a paid registration, write to the organizers.'),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel registration' })).toHaveCount(0)
  await expect(refundPolicy).toBeVisible()
  await expect(acceptTerms).toHaveCount(0)
  await shot('registered')

  const email = await emailTo(buyer.email, "You're registered for Tech Summit")
  expect(email.Text).toContain(supportEmail)
})

test('a Person buys from an Org without terms with no checkbox to tick', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '')
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const { vip, buy, refundPolicy } = ticketSection(page)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(vip).toContainText('€121.00')
  await shot('no-terms')
  await expect(refundPolicy).toBeVisible()
  await expect(page.getByRole('checkbox')).toHaveCount(0)
  await expect(buy).toBeEnabled()
})

test('a Person with a free Registration sees no refund policy, though the Event also sells paid tickets', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '', { termsUrl: terms })
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Register' }).click()
  await expect(page.getByText("You're registered")).toBeVisible()
  await expect(ticketSection(page).refundPolicy).toHaveCount(0)
  await shot('free-registered')
})

test('a Person who left Checkout starts again, can no longer pay the old Checkout and is registered by the new one', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '', { termsUrl: terms })
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const { buy, acceptTerms } = ticketSection(page)

  await gotoHydrated(page, `/events/${slug}`)
  await acceptTerms.check()
  await buy.click()
  const firstCheckoutUrl = await checkoutLoaded(page)
  await shot('first-checkout')

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByText('Payment in progress')).toBeVisible()
  const startAgain = page.getByRole('button', { name: 'Start again' })
  await expect(startAgain).toBeEnabled()
  // The terms accepted on the first Checkout still count.
  await expect(acceptTerms).toHaveCount(0)
  await shot('payment-in-progress')

  await startAgain.click()
  const newCheckoutUrl = await checkoutLoaded(page)
  expect(newCheckoutUrl).not.toBe(firstCheckoutUrl)
  await expectTermsAgreement(page, terms)
  await shot('new-checkout')

  const oldTab = await page.context().newPage()
  await oldTab.goto(firstCheckoutUrl)
  await expectCheckoutExpired(oldTab)
  await shot('first-checkout-expired', oldTab)
  await oldTab.close()

  await fillTestCard(page)
  await payAndExpectRegistered(page, request, { slug, accountId: accountId ?? '' })
  await shot('registered')
})

test('a Person who starts again after the Org changed its terms accepts the new ones first', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { owner, org, slug } = await paidEvent(request, accountId ?? '', { termsUrl: terms })
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const { buy, acceptTerms } = ticketSection(page)
  await gotoHydrated(page, `/events/${slug}`)
  await acceptTerms.check()
  await buy.click()
  await checkoutLoaded(page)
  const newTerms = 'https://acme.example/terms-2027'
  await owner.post('/organization/update', {
    organizationId: org.id,
    data: { termsUrl: newTerms },
  })

  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Start again' }).click()
  await expect(page.getByText("Accept the organizer's terms to buy a ticket.")).toBeVisible()
  await expect(page.getByRole('link', { name: 'terms' })).toHaveAttribute('href', newTerms)
  await expect(acceptTerms).not.toBeChecked()
  await expect(buy).toBeDisabled()
  await shot('new-terms-required')

  await acceptTerms.check()
  await buy.click()
  await checkoutLoaded(page)
  await expectTermsAgreement(page, newTerms)
  await shot('checkout-with-new-terms')
})

test('an owner cancels an Event while a buyer is in Checkout, who can no longer pay', async ({
  page,
  browser,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  await setOwnClientIp(page)
  const { org, slug } = await paidEvent(page.request, accountId ?? '')
  const buyerContext = await browser.newContext()
  const buyerPage = await buyerContext.newPage()
  await signInPage(buyerPage, 'Ada Attendee')
  const shot = screenshots(page)
  const row = page.getByRole('row', { name: /Ada Attendee/ })

  await gotoHydrated(buyerPage, `/events/${slug}`)
  await ticketSection(buyerPage).buy.click()
  await checkoutLoaded(buyerPage)
  await shot('buyer-in-checkout', buyerPage)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}`)
  await expect(row).toContainText('Awaiting payment')
  await expect(page.getByText('1 registered')).toBeVisible()
  await row.scrollIntoViewIfNeeded()
  await shot('awaiting-payment')

  await page.getByRole('button', { name: 'Cancel Event' }).click()
  const dialog = page.getByRole('alertdialog')
  await dialog.getByRole('button', { name: 'Cancel Event' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('main > header').getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(row).toContainText('Cancelled')
  await expect(page.getByText('0 registered')).toBeVisible()
  await expect(ticketSection(page).vip).toContainText('0 taken')
  await row.scrollIntoViewIfNeeded()
  await shot('registration-cancelled')

  await buyerPage.reload()
  await expectCheckoutExpired(buyerPage)
  await shot('checkout-expired', buyerPage)
  await buyerContext.close()
})

const cannotTakePayments = "This organizer can't take payments right now."
// Stripe refuses this account as it would one its owner closed.
const goneAccount = 'acct_1NoSuchAccount00'

for (const [state, breakStripe] of [
  ['is gone', (org: ApiOrg) => connectStripe(org, goneAccount)],
  ['is disconnected', disconnectStripe],
] as const) {
  test(`a Person buying a ticket is told the organizer can’t take payments when its Stripe account ${state}`, async ({
    page,
    request,
  }) => {
    const accountId = testStripeAccount()
    test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
    const { org, slug } = await paidEvent(request, accountId ?? '')
    await breakStripe(org)
    await signInPage(page, 'Ada Attendee')
    const shot = screenshots(page)
    const { buy } = ticketSection(page)

    await gotoHydrated(page, `/events/${slug}`)
    await buy.click()
    await expect(page.getByText(cannotTakePayments)).toBeVisible()
    // Nothing is held: the page offers the ticket again, not "Payment in progress".
    await expect(buy).toBeEnabled()
    await expect(page.getByText('Payment in progress')).toHaveCount(0)
    await shot('cannot-take-payments')
  })
}

test('a Person who starts again is told the organizer can no longer take payments, and holds no place', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { org, slug } = await paidEvent(request, accountId ?? '')
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const { buy } = ticketSection(page)
  await gotoHydrated(page, `/events/${slug}`)
  await buy.click()
  await checkoutLoaded(page)
  await connectStripe(org, goneAccount)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByText('Payment in progress')).toBeVisible()
  await shot('payment-in-progress')

  await page.getByRole('button', { name: 'Start again' }).click()
  await expect(page.getByText(cannotTakePayments)).toBeVisible()
  await expect(page.getByText('Payment in progress')).toHaveCount(0)
  await expect(buy).toBeEnabled()
  await shot('start-again-refused')
})
