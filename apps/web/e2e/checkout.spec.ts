import type { APIRequestContext, Page } from '@playwright/test'
import {
  type ApiOrg,
  addPromoCode,
  addTicketType,
  arrangePendingCheckout,
  connectStripe,
  createEvent,
  createOrg,
  disconnectStripe,
  newEmail,
  password,
  publishEvent,
  publishedEvent,
  register,
  signedInPerson,
  signInPage,
  supportEmail,
  testStripeAccount,
} from './arrange'
import { chooseTickets, oneMore, panel, quantityOf } from './buying'
import { expect, test } from './fixtures'
import { settled } from './layout'
import { codeFor, emailTo } from './mailpit'
import { choose } from './menu'
import { scan } from './scan'
import {
  gotoHydrated,
  holdRequest,
  reloadHydrated,
  reloadOutsidePage,
  setOwnClientIp,
  signIn,
} from './session'
import { screenshots } from './shots'
import { inStack, qrCode } from './stack'
import { deliverCheckoutCompleted, deliverEvent, refundInStripe } from './stripe'

// Stripe's card form is an Elements iframe on its hosted page.
const cardForm = (page: Page) => page.frameLocator('iframe[title="Secure embedded form frame"]')

/**
 * Waits until Stripe Checkout can be read and paid, and returns its URL. Stripe
 * leaves the Apple Pay button out of a Checkout that requires a company name.
 */
async function checkoutLoaded(page: Page, { needsInvoice = false, total = '€121.00' } = {}) {
  await page.waitForURL(/^https:\/\/checkout\.stripe\.com\//)
  await expect(page.getByText(total).first()).toBeVisible()
  await expect(cardForm(page).getByLabel('Card number')).toBeVisible()
  // Stripe fades in its page, then the Apple Pay button, which pushes the card form down.
  // Playwright counts a transparent element as visible.
  await expect(page.locator('.App')).toHaveCSS('opacity', '1')
  const applePay = cardForm(page).locator('.p-ExpressCheckoutView')
  if (!needsInvoice) await expect(applePay).toHaveCSS('opacity', '1')
  return page.url()
}

/** Expects an unpaid Checkout to have expired; Stripe shows the same page for a paid one. */
async function expectCheckoutExpired(page: Page) {
  await expect(page.getByRole('heading', { name: 'You’re all done here' })).toBeVisible()
  await expect(page.getByText('this checkout session has timed out')).toBeVisible()
  // Stripe's loading skeleton fades out behind the message, then leaves the page.
  await expect(page.locator('.LOADING-container')).toHaveCount(0)
}

async function fillCardNumber(page: Page) {
  const form = cardForm(page)
  await form.getByLabel('Card number').fill('4242 4242 4242 4242')
  await form.getByLabel('Expiration (MM/YY)').fill('12 / 34')
  await form.getByLabel('Security code').fill('123')
}

async function fillTestCard(page: Page) {
  const form = cardForm(page)
  await fillCardNumber(page)
  await form.getByLabel('Name on card').fill('Ada Attendee')
  // Stripe defaults the country from the IP; a US runner then gets a required ZIP code.
  await form.getByLabel('Country').selectOption({ label: 'Netherlands' })
}

/**
 * Pays the filled-in Checkout, delivers its webhook and expects the tickets page
 * to say so. Returns the payment's id.
 */
async function payAndExpectRegistered(
  page: Page,
  request: APIRequestContext,
  { slug, accountId, tickets = 1 }: { slug: string; accountId: string; tickets?: number },
) {
  const checkoutUrl = page.url()
  const pay = cardForm(page).getByTestId('payment-form-submit-button')
  // Stripe sometimes drops the first Pay click on a form with billing address fields.
  await expect(async () => {
    await pay.click({ timeout: 5_000 })
    await page.waitForURL(new RegExp(`/my-tickets[?]event=${slug}&orderId=`), { timeout: 15_000 })
  }).toPass({ timeout: 60_000 })
  await expect(page.getByText('Confirming your payment…')).toBeVisible()
  const paymentId = await deliverCheckoutCompleted(request, checkoutUrl, accountId)
  await expect(
    page.getByRole('region', { name: 'Tickets' }).getByText('Your ticket', { exact: true }),
  ).toHaveCount(tickets)
  return paymentId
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
    buy: page.getByRole('button', { name: /^Pay €/ }),
    acceptTerms: page.getByRole('checkbox', { name: "I accept the organizer's terms" }),
    refundPolicy: page.getByText("Refunds are at the organizer's discretion."),
  }
}

async function chooseVip(page: Page) {
  await chooseTickets(page, 'VIP', 1)
}

/** Expects Stripe's terms line by its pay button, linking `url`, and scrolls to it. */
async function expectTermsAgreement(page: Page, url: string) {
  const agreement = cardForm(page).getByText('By paying you agree to the terms')
  await expect(agreement).toBeVisible()
  await expect(agreement.getByRole('link', { name: 'terms' })).toHaveAttribute('href', url)
  await agreement.scrollIntoViewIfNeeded()
}

// Stripe's pages are slow, and more so while another worktree runs its own suite.
test.beforeEach(() => test.slow())

// Stripe refuses requests with the header `setOwnClientIp` puts on every one.
test.beforeEach(({ page }) =>
  page.route(/^https:/, (route) => {
    const { 'cf-connecting-ip': _, ...headers } = route.request().headers()
    return route.continue({ headers })
  }),
)

test('a guest buys three paid tickets with an emailed code and one Stripe Checkout', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '')
  const email = newEmail()
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, `/events/${slug}`)
  const tickets = page.getByRole('region', { name: 'Tickets' })
  await expect(tickets.getByRole('button', { name: 'Choose your tickets' })).toBeDisabled()
  await chooseTickets(tickets, 'VIP', 3)
  await expect(quantityOf(tickets, 'General admission')).toHaveText('0')
  await tickets.scrollIntoViewIfNeeded()
  await shot('three-paid-tickets')

  await tickets.getByRole('button', { name: 'Continue · €363.00' }).click()
  await tickets.getByRole('button', { name: 'Continue as guest' }).click()
  await tickets.getByLabel('Email').fill(email)
  await tickets.getByRole('button', { name: 'Email me a code' }).click()
  await tickets.getByLabel('6-digit code').fill(await codeFor(email))
  await tickets.getByRole('button', { name: 'Continue', exact: true }).click()
  const buy = tickets.getByRole('button', { name: 'Pay €363.00' })
  await expect(buy).toBeEnabled()
  await expect(tickets.getByText('3 × VIP')).toBeVisible()
  await buy.scrollIntoViewIfNeeded()
  await shot('signed-in')
  await buy.click()
  await checkoutLoaded(page, { total: '€363.00' })
  await fillTestCard(page)
  await shot('stripe-checkout')
  await payAndExpectRegistered(page, request, { slug, accountId: accountId ?? '' })

  await expect(tickets.locator('ol li')).toHaveText([
    /Your ticket.*VIP/,
    /Unnamed.*VIP/,
    /Unnamed.*VIP/,
  ])
  await tickets.locator('ol').scrollIntoViewIfNeeded()
  await shot('registered')
  const confirmation = await emailTo(email, 'Your 3 tickets for Tech Summit')
  expect(confirmation.Text).toContain('2 VIP tickets')
})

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
  await chooseVip(page)
  await expect(vip).toContainText('€121.00')
  await shot('paid-ticket-type')
  await expect(refundPolicy).toBeVisible()
  await expect(page.getByRole('link', { name: 'terms' })).toHaveAttribute('href', terms)
  await buy.click()
  await expect(acceptTerms).toBeFocused()
  await expect(acceptTerms).toHaveAccessibleDescription('Accept the terms to continue.')
  await expect(acceptTerms).toHaveAttribute('required')
  await acceptTerms.scrollIntoViewIfNeeded()
  await shot('terms-missing')

  await acceptTerms.check()
  await expect(page.getByText('Accept the terms to continue.')).toHaveCount(0)
  await buy.scrollIntoViewIfNeeded()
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
  await expect(page.getByRole('button', { name: /^Cancel this/ })).toHaveCount(0)
  await expect(refundPolicy).toBeVisible()
  await expect(acceptTerms).toHaveCount(0)
  await shot('registered')

  const email = await emailTo(buyer.email, "You're going to Tech Summit")
  expect(email.Text).toContain(supportEmail)
})

test('a Person buys from an Org without terms with no terms to accept', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '')
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const { vip, buy, acceptTerms, refundPolicy } = ticketSection(page)

  await gotoHydrated(page, `/events/${slug}`)
  await chooseVip(page)
  await expect(vip).toContainText('€121.00')
  await chooseTickets(page, 'General admission', 9)
  await expect(oneMore(page, 'VIP')).toBeDisabled()
  await expect(oneMore(page, 'General admission')).toBeDisabled()
  await expect(buy).toHaveText('Pay €121.00')
  await buy.scrollIntoViewIfNeeded()
  await shot('no-terms')
  await expect(refundPolicy).toBeVisible()
  await expect(acceptTerms).toHaveCount(0)
  await expect(buy).toBeEnabled()
})

test('a Person who opened a promo code’s link pays the discounted price on Stripe Checkout', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { owner, org, slug } = await paidEvent(request, accountId ?? '')
  await addPromoCode(owner, org, slug, {
    code: 'NEWSLETTER25',
    discount: { kind: 'percentage', bp: 2500 },
  })
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}?code=NEWSLETTER25`)
  await chooseVip(page)
  await shot('event-page')
  await page.getByRole('button', { name: 'Pay €90.75' }).click()
  await checkoutLoaded(page, { total: '€90.75' })
  await shot('stripe-checkout')
})

test('a Person buys a paid ticket, then a second one, and sees both in My tickets', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '')
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)
  const { buy, refundPolicy } = ticketSection(page)
  const own = panel(page).getByRole('listitem').filter({ hasText: 'Your ticket' })

  await gotoHydrated(page, `/events/${slug}`)
  await chooseVip(page)
  await buy.click()
  await checkoutLoaded(page)
  await fillTestCard(page)
  await payAndExpectRegistered(page, request, { slug, accountId: accountId ?? '' })
  await shot('add-tickets')

  await page.getByRole('link', { name: 'Add tickets' }).click()
  await expect(page).toHaveURL(`/events/${slug}`)
  await expect(panel(page).getByText("You're registered")).toBeVisible()
  await oneMore(page, 'VIP').click()
  await page.getByRole('checkbox', { name: 'This ticket is for me' }).check()
  await expect(refundPolicy).toBeVisible()
  await buy.scrollIntoViewIfNeeded()
  await shot('second-ticket')
  await buy.click()
  await checkoutLoaded(page)
  await fillTestCard(page)
  await payAndExpectRegistered(page, request, { slug, accountId: accountId ?? '', tickets: 2 })
  const codes = own.getByRole('button', { name: /Show QR/ })
  await expect(codes).toHaveCount(2)
  await codes.nth(0).click()
  await settled(page)
  const first = await scan(qrCode(page))
  await codes.nth(1).click()
  await settled(page)
  expect(await scan(qrCode(page))).not.toBe(first)
  await shot('both-tickets')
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
  await chooseVip(page)
  await acceptTerms.check()
  await buy.click()
  const firstCheckoutUrl = await checkoutLoaded(page)
  await shot('first-checkout')

  await page.locator(`a[href$="/events/${slug}"]`).click()
  await expect(page).toHaveURL(`/events/${slug}`)
  await page.locator('html[data-hydrated]').waitFor({ state: 'attached' })
  await expect(panel(page).getByText('Payment in progress')).toBeVisible()
  const startAgain = page.getByRole('button', { name: 'Pay again' })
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
  await chooseVip(page)
  await acceptTerms.check()
  await buy.click()
  await checkoutLoaded(page)
  const newTerms = 'https://acme.example/terms-2027'
  await owner.post('/organization/update', {
    organizationId: org.id,
    data: { termsUrl: newTerms },
  })

  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Pay again' }).click()
  await expect(page.getByText("Accept the organizer's terms to buy a ticket.")).toBeVisible()
  await chooseVip(page)
  await expect(page.getByRole('link', { name: 'terms' })).toHaveAttribute('href', newTerms)
  await expect(acceptTerms).not.toBeChecked()
  await shot('new-terms-required')

  await acceptTerms.check()
  await buy.click()
  await checkoutLoaded(page)
  await expectTermsAgreement(page, newTerms)
  await shot('checkout-with-new-terms')
})

/** Ticks "I need an invoice" on the Event page and goes to Checkout as the page's signed-in Person. */
async function checkOutInvoiced(page: Page, slug: string, shot?: ReturnType<typeof screenshots>) {
  const needsInvoice = page.getByRole('checkbox', { name: 'I need an invoice' })
  await gotoHydrated(page, `/events/${slug}`)
  await chooseVip(page)
  await expect(needsInvoice).toHaveAccessibleDescription(
    /company purchases.*VAT ID there to reclaim VAT/,
  )
  await needsInvoice.check()
  await shot?.('invoice-ticked')
  await ticketSection(page).buy.click()
  await checkoutLoaded(page, { needsInvoice: true })
}

/**
 * Buys a VIP ticket with an invoice for the company "Buyers BV", without a VAT
 * ID. Returns the payment's id.
 */
async function buyInvoiced(
  page: Page,
  request: APIRequestContext,
  { slug, accountId }: { slug: string; accountId: string },
) {
  await checkOutInvoiced(page, slug)
  const form = cardForm(page)
  await fillCardNumber(page)
  await form.getByLabel('Business name').fill('Buyers BV')
  await form.getByLabel('Full name').fill('Ada Attendee')
  // The country first: it changes the address fields.
  await form.getByLabel('Country or region').selectOption({ label: 'Netherlands' })
  await form.getByLabel(/^Address( line 1)?$/).fill('Damrak 1')
  await form.getByLabel('Postal code').fill('1012 LG')
  await form.getByLabel('City').fill('Amsterdam')
  return payAndExpectRegistered(page, request, { slug, accountId })
}

/** Expects Stripe's hosted page for the paid invoice. */
async function expectPaidInvoice(page: Page) {
  await page.waitForURL(/^https:\/\/invoice\.stripe\.com\//)
  await expect(page.getByText('Invoice paid')).toBeVisible()
  await expect(page.getByText('€121.00').first()).toBeVisible()
}

/** The invoice address in the confirmation email to `email`. */
async function invoiceLinkInEmailTo(email: string) {
  const { Text } = await emailTo(email, "You're going to Tech Summit")
  const link = Text.match(/https?:\/\/\S+\/registrations\/[^/\s]+\/invoice/)?.[0]
  if (!link) throw new Error('No invoice link')
  return link
}

test('a Person who ticks "I need an invoice" can’t pay on Checkout without a company name and billing address', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '')
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)

  await checkOutInvoiced(page, slug, shot)
  const form = cardForm(page)
  await fillCardNumber(page)
  // Stripe defaults the country from the runner's IP and offers a tax ID only for some countries.
  await form.getByLabel('Country or region').selectOption({ label: 'Netherlands' })
  await form.getByTestId('payment-form-submit-button').click()
  const errors = form.getByRole('alert')
  await expect(errors.filter({ hasText: 'Enter your business name.' })).toBeVisible()
  await expect(errors.filter({ hasText: 'Enter your address.' })).toBeVisible()
  await expect(form.getByLabel('I’m providing a tax ID')).not.toBeChecked()
  await shot('checkout-requires-company-and-address')
})

test('a Person who bought with an invoice opens the paid invoice from the tickets page', async ({
  page,
  request,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '')
  await signInPage(page, 'Ada Attendee')
  const shot = screenshots(page)

  await buyInvoiced(page, request, { slug, accountId: accountId ?? '' })
  const invoiceLink = page.getByRole('link', { name: 'View invoice' })
  await expect(invoiceLink).toBeVisible()
  await shot('registered-with-invoice')

  const opened = page.waitForEvent('popup')
  await invoiceLink.click()
  const invoice = await opened
  await expectPaidInvoice(invoice)
  await invoice.getByText('View invoice and payment details').click()
  await expect(invoice.getByText('Buyers BV').first()).toBeVisible()
  await expect(invoice.getByText('€100.00').first()).toBeVisible()
  await expect(invoice.getByText(/VAT.*21%/).first()).toBeVisible()
  await expect(invoice.getByText('€21.00').first()).toBeVisible()
  await shot('hosted-invoice', invoice)
  await page.getByRole('link', { name: 'View the Event' }).click()
  await expect(invoiceLink).toHaveCount(0)
  await expect(page.getByText(supportEmail)).toHaveCount(0)
})

test('a signed-out buyer opening the invoice link in their email signs in first, and another Person can’t open it', async ({
  page,
  request,
  browser,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  const { slug } = await paidEvent(request, accountId ?? '')
  const buyer = await signInPage(page, 'Ada Attendee')
  await buyer.rpc('password/set', { password })
  await buyInvoiced(page, request, { slug, accountId: accountId ?? '' })
  const link = await invoiceLinkInEmailTo(buyer.email)
  const shot = screenshots(page)

  const otherPage = await browser.newPage()
  await signInPage(otherPage, 'Otto Other')
  await otherPage.goto(link)
  await expect(otherPage.getByText('Page not found')).toBeVisible()
  await shot('another-person-not-found', otherPage)
  await otherPage.close()

  await page.context().clearCookies()
  await gotoHydrated(page, link)
  await expect(page).toHaveURL(/\/sign-in\?redirect=/)
  await shot('signed-out-signs-in')
  await signIn(page, buyer.email, password)
  await expectPaidInvoice(page)
  await shot('invoice-after-sign-in')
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
  await chooseVip(buyerPage)
  await ticketSection(buyerPage).buy.click()
  await checkoutLoaded(buyerPage)
  await shot('buyer-in-checkout', buyerPage)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await expect(row).toContainText('Payment pending')
  await expect(page.getByText('1 registered')).toBeVisible()
  await row.scrollIntoViewIfNeeded()
  await shot('awaiting-payment')

  await choose(page, 'Tech Summit', 'Cancel Event')
  const dialog = page.getByRole('alertdialog')
  await dialog.getByRole('button', { name: 'Cancel Event' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('main > header').getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(row).toContainText('Cancelled')
  await expect(page.getByText('0 registered')).toBeVisible()
  await row.scrollIntoViewIfNeeded()
  await shot('registration-cancelled')
  await page.getByRole('link', { name: 'Tickets' }).click()
  await expect(ticketSection(page).vip).toContainText('0 taken')

  await reloadOutsidePage(buyerPage)
  await expectCheckoutExpired(buyerPage)
  await shot('checkout-expired', buyerPage)
  await buyerContext.close()
})

test('an owner sees refunds made in Stripe in the attendee list, partly refunded then refunded', async ({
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
  await gotoHydrated(buyerPage, `/events/${slug}`)
  await chooseVip(buyerPage)
  await ticketSection(buyerPage).buy.click()
  await checkoutLoaded(buyerPage)
  await fillTestCard(buyerPage)
  const paymentId = await payAndExpectRegistered(buyerPage, buyerPage.request, {
    slug,
    accountId: accountId ?? '',
  })
  await buyerContext.close()
  const shot = screenshots(page)
  const row = page.getByRole('row', { name: /Ada Attendee/ })
  const status = (label: string) => row.getByRole('cell', { name: label, exact: true })
  const refund = (amountCents: number) =>
    refundInStripe(page.request, { accountId: accountId ?? '', paymentId, amountCents })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await expect(row).toContainText('€121.00')
  await expect(status('Paid Claimed')).toBeVisible()
  await status('Paid Claimed').scrollIntoViewIfNeeded()
  await shot('paid')

  await refund(5000)
  await reloadHydrated(page)
  await expect(status('Paid Claimed Payment Partly refunded (€50.00)')).toBeVisible()
  await status('Paid Claimed Payment Partly refunded (€50.00)').scrollIntoViewIfNeeded()
  await shot('partly-refunded')

  await refund(7100)
  await reloadHydrated(page)
  await expect(status('Paid Claimed Payment Refunded')).toBeVisible()
  await status('Paid Claimed Payment Refunded').scrollIntoViewIfNeeded()
  await shot('refunded')
})

test('an owner who cancels an Event sees which paid Orders still need a refund', async ({
  page,
  browser,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  await setOwnClientIp(page)
  const { org, slug } = await paidEvent(page.request, accountId ?? '')
  const buyTicket = async (name: string) => {
    const buyerContext = await browser.newContext()
    const buyerPage = await buyerContext.newPage()
    const buyer = await signInPage(buyerPage, name)
    await gotoHydrated(buyerPage, `/events/${slug}`)
    await chooseVip(buyerPage)
    await ticketSection(buyerPage).buy.click()
    await checkoutLoaded(buyerPage)
    await fillTestCard(buyerPage)
    const paymentId = await payAndExpectRegistered(buyerPage, buyerPage.request, {
      slug,
      accountId: accountId ?? '',
    })
    await buyerContext.close()
    return { email: buyer.email, paymentId }
  }
  const refunded = await buyTicket('Ada Attendee')
  const unrefunded = await buyTicket('Bob Buyer')
  await refundInStripe(page.request, {
    accountId: accountId ?? '',
    paymentId: refunded.paymentId,
    amountCents: 12100,
  })
  const shot = screenshots(page)
  const dialog = page.getByRole('alertdialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await choose(page, 'Tech Summit', 'Cancel Event')
  await expect(
    dialog.getByText("It doesn't refund anyone. Refunds are made in Stripe."),
  ).toBeVisible()
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await shot('cancel-confirm')

  await dialog.getByRole('button', { name: 'Cancel Event' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('1 paid Order needs a refund')).toBeVisible()
  const needsRefund = page.getByRole('row', { name: /Bob Buyer/ })
  await expect(needsRefund).toContainText('Needs refund')
  const refundedCell = page
    .getByRole('row', { name: /Ada Attendee/ })
    .getByRole('cell', { name: 'Cancelled Claimed Payment Refunded', exact: true })
  await expect(refundedCell).toBeVisible()
  await expect(page.getByRole('cell', { name: /Needs refund/ })).toHaveCount(1)
  const stripeLink = needsRefund.getByRole('link', { name: "Open Bob Buyer's payment in Stripe" })
  await expect(stripeLink).toHaveAttribute('href', new RegExp(unrefunded.paymentId))
  await refundedCell.scrollIntoViewIfNeeded()
  await shot('needs-refund')

  const email = await emailTo(unrefunded.email, 'Tech Summit is cancelled')
  expect(email.Text).toContain('handles refunds')
})

test('an owner who refunds an invoiced payment is reminded to check for a credit note, linked to the invoice', async ({
  page,
  browser,
}) => {
  const accountId = testStripeAccount()
  test.skip(!accountId, 'Needs STRIPE_SECRET_KEY and STRIPE_TEST_CONNECTED_ACCOUNT')
  await setOwnClientIp(page)
  const { org, slug } = await paidEvent(page.request, accountId ?? '')
  const buyTicket = async (name: string, needsInvoice: boolean) => {
    const buyerContext = await browser.newContext()
    const buyerPage = await buyerContext.newPage()
    await signInPage(buyerPage, name)
    let paymentId: string
    if (needsInvoice) {
      paymentId = await buyInvoiced(buyerPage, buyerPage.request, {
        slug,
        accountId: accountId ?? '',
      })
    } else {
      await gotoHydrated(buyerPage, `/events/${slug}`)
      await chooseVip(buyerPage)
      await ticketSection(buyerPage).buy.click()
      await checkoutLoaded(buyerPage)
      await fillTestCard(buyerPage)
      paymentId = await payAndExpectRegistered(buyerPage, buyerPage.request, {
        slug,
        accountId: accountId ?? '',
      })
    }
    await buyerContext.close()
    await refundInStripe(page.request, { accountId: accountId ?? '', paymentId, amountCents: 5000 })
  }
  await buyTicket('Ada Attendee', true)
  await buyTicket('Bob Buyer', false)
  const shot = screenshots(page)
  const invoiced = page.getByRole('row', { name: /Ada Attendee/ })
  const plain = page.getByRole('row', { name: /Bob Buyer/ })
  const reminder = 'Check that a credit note was issued'

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/attendees`)
  await expect(invoiced).toContainText('Partly refunded (€50.00)')
  await expect(invoiced).toContainText(reminder)
  await expect(
    invoiced.getByRole('link', { name: "Open Ada Attendee's invoice in Stripe" }),
  ).toHaveAttribute('href', /^https:\/\/dashboard\.stripe\.com\/acct_\w+\/test\/invoices\/in_\w+$/)
  await expect(plain).toContainText('Partly refunded (€50.00)')
  await expect(plain).not.toContainText(reminder)
  await invoiced.getByText(reminder).scrollIntoViewIfNeeded()
  await shot('credit-note-reminder')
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
    await chooseVip(page)
    await buy.click()
    await expect(page.getByText(cannotTakePayments)).toBeVisible()
    // Nothing is held: the page offers the ticket again, not "Payment in progress".
    await expect(buy).toBeEnabled()
    await expect(panel(page).getByText('Payment in progress')).toHaveCount(0)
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
  await chooseVip(page)
  await buy.click()
  await checkoutLoaded(page)
  await connectStripe(org, goneAccount)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(panel(page).getByText('Payment in progress')).toBeVisible()
  await shot('payment-in-progress')

  await page.getByRole('button', { name: 'Pay again' }).click()
  await expect(page.getByText(cannotTakePayments)).toBeVisible()
  await expect(panel(page).getByText('Payment in progress')).toHaveCount(0)
  await chooseVip(page)
  await expect(buy).toBeEnabled()
  await shot('start-again-refused')
})

for (const [outcome, direct] of [
  ['completed', false],
  ['expired', false],
  ['completed', true],
  ['expired', true],
] as const) {
  test(`the tickets page updates without a reload when Checkout is ${outcome}${direct ? ' on a direct visit' : ''}`, async ({
    page,
    request,
  }) => {
    const slug = await publishedEvent(request, { title: 'Tech Summit' })
    const buyer = await signInPage(page, 'Ada King')
    const { accountId, checkoutId, orderId } = await arrangePendingCheckout(buyer, slug, 12100)
    const session = {
      id: checkoutId,
      payment_intent: `pi_${crypto.randomUUID()}`,
      invoice: `in_${crypto.randomUUID()}`,
    }
    const shot = screenshots(page)
    await gotoHydrated(page, `/my-tickets?event=${slug}${direct ? '' : `&orderId=${orderId}`}`)
    const confirming = page.getByText('Confirming your payment…')
    const unfinished = page.getByText('You have a payment in progress for this Event.')
    await expect(direct ? unfinished : confirming).toBeVisible()
    await expect(direct ? confirming : unfinished).toHaveCount(0)
    await shot(direct ? 'unfinished' : 'confirming')
    await deliverEvent(request, `checkout.session.${outcome}`, accountId, session)
    if (outcome === 'expired') {
      if (direct) {
        await expect(page.getByText('This account has no tickets for this Event.')).toBeVisible()
        await page.getByRole('link', { name: 'View the Event' }).click()
      }
      await expect(page).toHaveURL(`/events/${slug}`)
      await expect(page.getByRole('button', { name: 'Register' })).toBeEnabled()
      await shot('try-again')
    } else {
      await expect(page.getByRole('button', { name: 'Show QR code', exact: true })).toBeVisible()
      await expect(page.getByRole('link', { name: 'View invoice' })).toBeVisible()
      await expect(direct ? unfinished : confirming).toHaveCount(0)
      await shot('confirmed')
    }
  })
}

for (const [answer, day] of [
  ['is still loading', 'later'],
  ['fails to load', 'sooner'],
] as const) {
  test(`an Event whose Checkout expired isn’t shown while the list ${answer}, and a ${day} Event is in front`, async ({
    page,
    request,
  }) => {
    const slug = await publishedEvent(request, {
      title: 'Tech Summit',
      startsAt: '2099-05-10T09:00',
      endsAt: '2099-05-10T17:00',
    })
    const date = day === 'sooner' ? '2099-05-09' : '2099-05-11'
    const other = await publishedEvent(request, {
      title: 'Design Assembly',
      startsAt: `${date}T09:00`,
      endsAt: `${date}T17:00`,
    })
    const buyer = await signInPage(page, 'Ada King')
    const { accountId, checkoutId } = await arrangePendingCheckout(buyer, slug, 12100)
    await register(buyer, other)
    const shot = screenshots(page)
    const expired = page.getByRole('main').getByText('Tech Summit')
    const failed = page.getByText('Something went wrong. Try again.')
    await gotoHydrated(page, `/my-tickets?event=${slug}`)
    await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
    await shot('unfinished')

    const list = '**/api/rpc/event/listPersonal*'
    const fails = answer === 'fails to load'
    if (fails) await page.route(list, (route) => route.fulfill({ status: 500 }))
    const release = fails ? null : await holdRequest(page, list)
    const refetched = page.waitForRequest(list)
    await deliverEvent(request, 'checkout.session.expired', accountId, { id: checkoutId })
    await expect(page.getByText('This account has no tickets for this Event.')).toBeVisible()
    await refetched
    await expect(page.getByRole('heading', { name: 'Design Assembly' })).toBeVisible()
    await expect(expired).toHaveCount(0)
    await expect(failed).toHaveCount(fails ? 1 : 0)
    await shot('expired')
    if (!release) return

    const answered = page.waitForResponse(list)
    release()
    await (await answered).finished()
    await expect(expired).toHaveCount(0)
    await expect(page.getByRole('heading', { name: 'Design Assembly' })).toBeVisible()
  })
}

test('opening an Event whose Checkout expired since the list loaded leaves the other ticket pressable', async ({
  page,
  request,
}) => {
  const slug = await publishedEvent(request, { title: 'Tech Summit' })
  const other = await publishedEvent(request, { title: 'Design Assembly' })
  const buyer = await signInPage(page, 'Ada King')
  const { accountId, checkoutId } = await arrangePendingCheckout(buyer, slug, 12100)
  await register(buyer, other)
  await gotoHydrated(page, `/my-tickets?event=${other}`)
  // So the ticket is gone before it lands.
  await page.addStyleTag({
    content: '.ticket-slot[data-pulled] { animation-duration: 60s !important }',
  })
  await expect(inStack(page, 'Tech Summit')).toBeVisible()
  await deliverEvent(request, 'checkout.session.expired', accountId, { id: checkoutId })
  await inStack(page, 'Tech Summit').press('Space')
  await expect(page.getByText('This account has no tickets for this Event.')).toBeVisible()
  await expect(inStack(page, 'Tech Summit')).toHaveCount(0)

  await inStack(page, 'Design Assembly').click({ timeout: 5_000 })
  await expect(qrCode(page)).toBeVisible()
})
