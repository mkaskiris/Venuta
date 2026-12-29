import type { APIRequestContext, Page } from '@playwright/test'
import type { QuestionPreset } from '@venuta/core/rules'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addPresetQuestion,
  addQuestion,
  addTicketType,
  closeDetails,
  connectStripe,
  createEvent,
  createOrg,
  editEvent,
  inThreeDays,
  newEmail,
  priceTicketTypes,
  publishEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { chooseTickets, panel } from './buying'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { codeFor } from './mailpit'
import { gotoHydrated, refocus, setOwnClientIp } from './session'
import { screenshots } from './shots'

/** A Published Tech Summit that asks the ready-made questions `presets`. */
async function summit(
  request: APIRequestContext,
  { presets, namedTickets = false }: { presets: QuestionPreset[]; namedTickets?: boolean },
) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', namedTickets })
  const asked = []
  for (const preset of presets) asked.push(await addPresetQuestion(owner, org, slug, preset))
  await publishEvent(owner, org, slug)
  return { owner, org, slug, asked }
}

const button = (page: Page, name: string | RegExp) => panel(page).getByRole('button', { name })
const next = (page: Page) => button(page, 'Continue · Free')
const submit = (page: Page) => button(page, /^Register$/)
const field = (page: Page, label: string) => panel(page).getByLabel(label, { exact: true })
const later = (page: Page) => panel(page).getByText('You can add the rest later in My tickets.')
const registered = (page: Page) => expect(panel(page).getByText("You're registered")).toBeVisible()

test('a Buyer of one ticket answers every question in one form', async ({ page, request }) => {
  const { owner, org, slug } = await summit(request, { presets: ['company', 'dietary'] })
  await addQuestion(owner, org, slug, {
    label: 'Which track?',
    type: 'pick_one',
    required: true,
    choices: ['Design', 'Code'],
  })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  const track = field(page, 'Which track?')
  await gotoHydrated(page, `/events/${slug}`)
  await next(page).click()

  await expect(panel(page).getByRole('group', { name: 'Dietary needs (optional)' })).toBeVisible()
  await expect(track).toBeVisible()
  await expect(button(page, /Ready|to fill in|Next ticket/)).toHaveCount(0)
  await expect(later(page)).toHaveCount(0)
  await fitsViewport(page)
  await panel(page).scrollIntoViewIfNeeded()
  await shot('every-question')

  await field(page, 'Company').fill('Acme')
  await submit(page).click()
  await expect(track).toBeFocused()
  await expect(track).toHaveAccessibleDescription('This one needs an answer.')
  await shot('missing')

  await track.selectOption('Code')
  await field(page, 'Vegan').check()
  await button(page, 'Back').click()
  await next(page).click()
  await expect(field(page, 'Company')).toHaveValue('Acme')
  await expect(track.locator('option:checked')).toHaveText('Code')
  await expect(field(page, 'Vegan')).toBeChecked()
  await shot('kept')
  await submit(page).click()
  await registered(page)
})

test('a Buyer of three named tickets fills them in one at a time', async ({ page, request }) => {
  const { slug } = await summit(request, {
    presets: ['company', 'job_title', 'dietary'],
    namedTickets: true,
  })
  await signInPage(page, 'Ada King')
  await page.setViewportSize({ width: 390, height: 844 })
  const shot = screenshots(page)
  const diet = panel(page).getByRole('group', { name: 'Dietary needs (optional)' })
  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Get ticket' }).click()
  await chooseTickets(panel(page), 'General admission', 3)
  await next(page).click()

  await expect(button(page, /^Ada King.*2 to fill in$/)).toHaveAttribute('aria-expanded', 'true')
  await expect(button(page, /^Ticket 2.*4 to fill in$/)).toBeVisible()
  await expect(diet).toBeVisible()
  await expect(later(page)).toBeVisible()
  await fitsViewport(page)
  await shot('own-ticket')
  await field(page, 'Company').fill('Acme')
  await field(page, 'Job title').fill('Engineer')
  await field(page, 'Halal').check()
  await expect(button(page, /^Ada King.*Ready$/)).toBeVisible()

  await button(page, 'Next ticket').click()
  await expect(field(page, 'Name')).toBeFocused()
  await expect(diet).toHaveCount(0)
  await field(page, 'Name').fill('Grace Hopper')
  await field(page, 'Email').fill(newEmail())
  await field(page, 'Company').fill('Globex')
  await expect(button(page, /^Grace Hopper.*1 to fill in$/)).toBeVisible()
  await shot('second-ticket')
  await button(page, 'Next ticket').click()
  await submit(page).click()
  await expect(button(page, /^Grace Hopper/)).toHaveAttribute('aria-expanded', 'true')
  await expect(field(page, 'Job title')).toBeFocused()
  await shot('opened-at-the-missing-answer')
  await field(page, 'Job title').fill('Admiral')

  await button(page, 'Back').click()
  await chooseTickets(panel(page), 'General admission', 2)
  await next(page).click()
  await expect(button(page, /^Ada King.*Ready$/)).toBeVisible()
  await expect(button(page, /^Ticket 3/)).toHaveCount(0)
  await button(page, /^Ada King/).click()
  await expect(field(page, 'Halal')).toBeChecked()
  await button(page, /^Grace Hopper.*Ready$/).click()
  await expect(field(page, 'Company')).toHaveValue('Globex')
  await shot('kept')
  await submit(page).click()
  await registered(page)
})

test('a Buyer of unnamed tickets sees a row for each only when an answer is required', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request, { presets: ['accessibility'] })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 3)
  await next(page).click()
  await expect(field(page, 'Accessibility needs (optional)')).toBeVisible()
  await expect(button(page, /Ready|to fill in/)).toHaveCount(0)
  await expect(later(page)).toBeVisible()
  await shot('only-optional')

  await addPresetQuestion(owner, org, slug, 'company')
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 3)
  await next(page).click()
  await expect(button(page, /^Your ticket.*1 to fill in$/)).toHaveAttribute('aria-expanded', 'true')
  await expect(button(page, /^Ticket [23].*1 to fill in$/)).toHaveCount(2)
  await expect(field(page, 'Accessibility needs (optional)')).toBeVisible()
  await panel(page).scrollIntoViewIfNeeded()
  await expect(field(page, 'Company')).toHaveValue('')
  await shot('rows')
  await field(page, 'Company').fill('Acme')
  for (const company of ['Globex', 'Initech']) {
    await button(page, 'Next ticket').click()
    await expect(field(page, 'Accessibility needs (optional)')).toHaveCount(0)
    await expect(field(page, 'Company')).toBeFocused()
    await page.keyboard.type(company)
  }
  await submit(page).click()
  await registered(page)
})

test('a Buyer of paid unnamed tickets answers before paying and keeps their answers when adding another', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request, { presets: ['company', 'dietary'] })
  await connectStripe(org, 'acct_e2e')
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 0, vatRateBp: 0 })
  // Adding a paid one asks Stripe about the account.
  await priceTicketTypes(slug, 5000, 'VIP')
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  const pay = button(page, 'Pay €50.00')
  const goOn = button(page, 'Continue · €50.00')
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 0)
  await chooseTickets(page, 'VIP', 1)
  await goOn.click()
  await expect(pay).toBeEnabled()
  await field(page, 'Vegan').check()
  await pay.click()
  await expect(field(page, 'Company')).toBeFocused()
  await field(page, 'Company').fill('Acme')
  await panel(page).scrollIntoViewIfNeeded()
  await shot('before-paying')

  await button(page, 'Back').click()
  await chooseTickets(page, 'General admission', 1)
  await goOn.click()
  await expect(button(page, /^Ticket 2 VIP.*Ready$/)).toHaveAttribute('aria-expanded', 'true')
  await expect(field(page, 'Company')).toHaveValue('Acme')
  await button(page, /^Your ticket General admission.*1 to fill in$/).click()
  await expect(field(page, 'Vegan')).toBeChecked()
  await field(page, 'Vegan').uncheck()
  await field(page, 'Halal').check()

  await button(page, 'Back').click()
  await chooseTickets(page, 'General admission', 0)
  await goOn.click()
  await expect(field(page, 'Company')).toHaveValue('Acme')
  await expect(field(page, 'Vegan')).not.toBeChecked()
  await expect(field(page, 'Halal')).toBeChecked()
  await shot('kept-after-changing-types')
})

test('a Buyer with two tickets of their own who gives one to a guest keeps each ticket’s answers', async ({
  page,
  request,
}) => {
  await page.clock.install()
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    namedTickets: true,
    ...inThreeDays(),
  })
  const asked = await addPresetQuestion(owner, org, slug, 'accessibility')
  await publishEvent(owner, org, slug)
  await closeDetails(owner, org, slug, 7)
  const { email } = await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  const needs = field(page, 'Accessibility needs (optional)')
  const ticket = (name: string) => button(page, new RegExp(`^${name}.*(Ready|to fill in)$`))
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 2)
  await next(page).click()
  await needs.fill('Ramp')
  await button(page, 'Next ticket').click()
  await field(page, 'Name').fill('Ada Two')
  await field(page, 'Email').fill(email)
  await needs.fill('Captions')

  await ticket('Ada King').click()
  await field(page, 'Email').fill(newEmail())
  await expect(needs).toHaveValue('')
  await ticket('Ada Two').click()
  await expect(needs).toHaveValue('Captions')
  await shot('keeps-its-own-answer')
  await field(page, 'Email').fill(newEmail())
  await expect(needs).toHaveValue('')
  await shot('nothing-for-a-guest')
  await field(page, 'Email').fill(email)
  await expect(needs).toHaveValue('Captions')

  // Only the second is theirs now, and stays as it is when the first is again too.
  await needs.fill('Subtitles')
  await ticket('Ada King').click()
  await needs.fill('Seat by the door')
  await field(page, 'Email').fill(email)
  await expect(needs).toHaveValue('Seat by the door')
  await ticket('Ada Two').click()
  await expect(needs).toHaveValue('Subtitles')
  await shot('both-keep-their-own')

  // Made required meanwhile, an answer typed before can still be changed.
  await owner.rpc('event/updateQuestion', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    questionId: asked.id,
    version: asked.version,
    question: { label: 'Accessibility needs', type: 'short_text', required: true },
  })
  await refocus(page, 'event/getPublished')
  const needed = field(page, 'Accessibility needs')
  await expect(needed).toHaveValue('Subtitles')
  await needed.fill('Captions')
  await expect(needed).toHaveValue('Captions')
  await submit(page).click()
  await registered(page)
  await page.getByRole('link', { name: 'View your tickets' }).click()
  const rows = panel(page).getByRole('listitem')
  await expect(rows.filter({ hasText: 'Your ticket · Ada King' })).toContainText('Seat by the door')
  await expect(rows.filter({ hasText: 'Your ticket · Ada Two' })).toContainText('Captions')
  await shot('saved')
})

test('a registered Buyer adds tickets from the first step when nothing is required of them', async ({
  page,
  request,
}) => {
  const { slug } = await summit(request, { presets: ['dietary'] })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await next(page).click()
  await submit(page).click()
  await registered(page)
  await chooseTickets(page, 'General admission', 2)
  await expect(button(page, 'Get more tickets')).toBeEnabled()
  await shot('nothing-to-ask')
  await button(page, 'Get more tickets').click()
  await expect(button(page, 'Choose your tickets')).toBeDisabled()
  await expect(panel(page).getByRole('alert')).toHaveCount(0)
})

test('a visitor who signs up while buying sees the questions once that is finished', async ({
  page,
  request,
}) => {
  const { slug } = await summit(request, { presets: ['company'] })
  const address = newEmail()
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, `/events/${slug}`)
  await next(page).click()
  await button(page, 'Sign up').click()
  await field(page, 'Email').fill(address)
  await button(page, 'Email me a code').click()
  await field(page, '6-digit code').fill(await codeFor(address))
  await button(page, /^Continue$/).click()
  await expect(panel(page).getByRole('heading', { name: 'Finish your account' })).toBeVisible()
  await expect(field(page, 'Company')).toHaveCount(0)
  await panel(page).scrollIntoViewIfNeeded()
  await shot('account-first')
  await field(page, 'Name').fill('Grace Hopper')
  await button(page, 'Not now').click()

  await expect(panel(page).getByRole('heading', { name: 'Almost done' })).toBeVisible()
  await shot('then-the-questions')
  await field(page, 'Company').fill('Acme')
  await submit(page).click()
  await registered(page)
})

test('a Buyer whose questions changed meanwhile sees the current ones and keeps what they typed', async ({
  page,
  request,
}) => {
  const { owner, org, slug, asked } = await summit(request, { presets: ['company', 'job_title'] })
  const [company] = asked
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  const alert = panel(page).getByRole('alert')
  await gotoHydrated(page, `/events/${slug}`)
  await next(page).click()
  await field(page, 'Company').fill('Acme')
  await field(page, 'Job title').fill('Engineer')

  await owner.rpc('event/removeQuestion', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    questionId: company?.id,
    version: 0,
  })
  await submit(page).click()
  await expect(alert).toHaveText(
    'The organizer changed the questions. Check your answers, then try again.',
  )
  await expect(field(page, 'Company')).toHaveCount(0)
  await expect(field(page, 'Job title')).toHaveValue('Engineer')
  await shot('question-removed')

  await addQuestion(owner, org, slug, { label: 'Badge name', type: 'short_text', required: true })
  await submit(page).click()
  await expect(alert).toHaveText('Ticket 1 needs an answer to: Badge name')
  await expect(field(page, 'Badge name')).toBeFocused()
  await expect(field(page, 'Job title')).toHaveValue('Engineer')
  await shot('question-added')
  await page.keyboard.type('Ada')
  await expect(alert).toHaveCount(0)
  await submit(page).click()
  await registered(page)
})

test('a Buyer registering in one step is taken to a question required meanwhile', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request, { presets: [] })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await expect(submit(page)).toBeEnabled()
  await addPresetQuestion(owner, org, slug, 'company')
  await submit(page).click()
  await expect(field(page, 'Company')).toBeFocused()
  await expect(panel(page).getByRole('alert')).toHaveText('Ticket 1 needs an answer to: Company')
  await shot('taken-to-the-question')
  await page.keyboard.type('Acme')
  await submit(page).click()
  await registered(page)
})

test('a Buyer registering in one step is told why once every ticket needs a name', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request, { presets: [] })
  await signInPage(page, 'Ada King')
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await expect(submit(page)).toBeEnabled()
  await editEvent(owner, org, slug, { title: 'Tech Summit', namedTickets: true })
  await submit(page).click()
  await expect(panel(page).getByRole('alert')).toBeVisible()
  await expect(field(page, 'Name')).toHaveValue('Ada King')
  await shot('taken-to-the-name')
  await submit(page).click()
  await registered(page)
})

/** Signs `page` in as Ada King of Acme. */
async function signInFromAcme(page: Page) {
  const buyer = await signInPage(page, 'Ada King')
  await buyer.rpc('profile/update', { company: 'Acme' })
}

const copy = (page: Page) => button(page, 'Use this company for all tickets')

test("a Buyer's own ticket starts with their Profile's company until they clear it", async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await summit(request, { presets: ['company'] })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 0, vatRateBp: 0 })
  await signInFromAcme(page)
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 0)
  await chooseTickets(page, 'VIP', 1)
  await next(page).click()
  await expect(field(page, 'Company')).toHaveValue('Acme')
  await expect(copy(page)).toHaveCount(0)
  await panel(page).scrollIntoViewIfNeeded()
  await shot('filled-in')

  await field(page, 'Company').fill('')
  await button(page, 'Back').click()
  await next(page).click()
  await expect(field(page, 'Company')).toHaveValue('')
  await button(page, 'Back').click()
  await chooseTickets(page, 'General admission', 1)
  await next(page).click()
  await expect(button(page, /^Your ticket General admission.*1 to fill in$/)).toBeVisible()
  await expect(button(page, /^Ticket 2 VIP.*1 to fill in$/)).toBeVisible()
  await expect(field(page, 'Company')).toHaveValue('')
  await expect(copy(page)).toBeDisabled()
  await shot('cleared')

  await field(page, 'Company').fill('Globex')
  await button(page, /^Ticket 2/).click()
  await field(page, 'Company').fill('Initech')
  await submit(page).click()
  await registered(page)
})

test('a Buyer of three named tickets uses one company for all of them, then changes one', async ({
  page,
  request,
}) => {
  const { slug } = await summit(request, { presets: ['company'], namedTickets: true })
  await signInFromAcme(page)
  await page.setViewportSize({ width: 390, height: 844 })
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await page.getByRole('button', { name: 'Get ticket' }).click()
  await chooseTickets(panel(page), 'General admission', 3)
  await next(page).click()
  await expect(button(page, /^Ada King.*Ready$/)).toBeVisible()
  await expect(field(page, 'Company')).toHaveValue('Acme')

  await button(page, 'Next ticket').click()
  await expect(field(page, 'Company')).toHaveValue('')
  await expect(copy(page)).toHaveCount(0)
  await field(page, 'Name').fill('Grace Hopper')
  await field(page, 'Email').fill(newEmail())
  await field(page, 'Company').fill('Globex')

  await button(page, /^Ada King/).click()
  await fitsViewport(page)
  await shot('copy-button')
  await copy(page).click()
  await expect(button(page, /^Ticket 3.*2 to fill in$/)).toBeVisible()
  await button(page, /^Grace Hopper/).click()
  await expect(field(page, 'Company')).toHaveValue('Acme')
  await shot('copied')

  await field(page, 'Company').fill('Initech')
  await button(page, 'Next ticket').click()
  await expect(field(page, 'Company')).toHaveValue('Acme')
  await field(page, 'Name').fill('Alan Turing')
  await field(page, 'Email').fill(newEmail())
  await button(page, /^Grace Hopper.*Ready$/).click()
  await expect(field(page, 'Company')).toHaveValue('Initech')
  await shot('one-changed')
  await submit(page).click()
  await registered(page)
})

test("nothing is filled in for an organizer's own Company question", async ({ page, request }) => {
  const { owner, org, slug } = await summit(request, { presets: [] })
  await addQuestion(owner, org, slug, { label: 'Company', type: 'short_text', required: true })
  await signInFromAcme(page)
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)
  await chooseTickets(page, 'General admission', 2)
  await next(page).click()
  await expect(button(page, /^Your ticket.*1 to fill in$/)).toBeVisible()
  await expect(field(page, 'Company')).toHaveValue('')
  await expect(copy(page)).toHaveCount(0)
  await panel(page).scrollIntoViewIfNeeded()
  await shot('own-question')
})
