import type { APIRequestContext, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  addPresetQuestion,
  closeDetails,
  createEvent,
  createOrg,
  newEmail,
  password,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { emailTo, mailpitUrl } from './mailpit'
import { confirmEmail, gotoHydrated, reloadHydrated, setOwnClientIp } from './session'
import { screenshots } from './shots'
import { inStack } from './stack'

/** A Published Tech Summit that asks for a company (required) and dietary needs (optional). */
async function summit(request: APIRequestContext, { namedTickets = false } = {}) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', namedTickets })
  const company = await addPresetQuestion(owner, org, slug, 'company')
  const dietary = await addPresetQuestion(owner, org, slug, 'dietary')
  await publishEvent(owner, org, slug)
  return { owner, org, slug, dietary, answers: [{ questionId: company.id, text: 'Acme' }] }
}

const ticketOf = (page: Page, holder: string) =>
  page.getByRole('region', { name: 'Tickets' }).getByRole('listitem').filter({ hasText: holder })

test('a Buyer answers for an unnamed ticket later, without naming it', async ({
  page,
  request,
}) => {
  const { owner, org, slug, answers } = await summit(request)
  const buyer = await signInPage(page, 'Ada King')
  await register(buyer, slug, 2, answers)
  await page.setViewportSize({ width: 390, height: 844 })
  const shot = screenshots(page)
  const ticket = ticketOf(page, 'Unnamed')
  const edit = ticket.getByRole('button', { name: /^Edit the details/ })
  const save = ticket.getByRole('button', { name: 'Save' })
  const optional = ticket.getByText('You can still add: Dietary needs')
  const needed = ticket.getByText('The organizer needs: Job title')
  // The row is drawn again once its QR code has loaded.
  const loaded = () => expect(ticket.getByRole('button', { name: /Show QR code/ })).toBeVisible()
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await loaded()
  await expect(optional).toBeVisible()
  await expect(ticket).not.toContainText('The organizer needs')
  await optional.scrollIntoViewIfNeeded()
  await shot('can-still-add')

  await addPresetQuestion(owner, org, slug, 'job_title')
  await reloadHydrated(page)
  await loaded()
  await expect(needed).toBeVisible()
  const colour = (text: typeof needed) => text.evaluate((el) => getComputedStyle(el).color)
  expect(await colour(needed)).not.toBe(await colour(optional))
  await needed.scrollIntoViewIfNeeded()
  await shot('organizer-needs')

  await edit.click()
  // Only a question already answered can't be left blank.
  await expect(ticket.getByLabel('Company')).toHaveAttribute('required')
  await expect(ticket.getByLabel('Job title')).not.toHaveAttribute('required')
  await ticket.getByLabel('Company').fill('')
  await ticket.getByLabel('Vegan').check()
  await save.click()
  await expect(ticket.getByLabel('Company')).toBeFocused()
  await expect(ticket.getByLabel('Company')).toHaveAccessibleDescription(
    'This one needs an answer.',
  )
  await expect(ticket.getByLabel('Job title')).not.toHaveAttribute('aria-invalid')
  await fitsViewport(page)
  await shot('cannot-clear')

  await ticket.getByLabel('Company').fill('Globex')
  await save.click()
  await expect(save).toHaveCount(0)
  await expect(optional).toHaveCount(0)
  await expect(needed).toBeVisible()
  await expect(ticket).toContainText('Unnamed')
  await shot('saved')

  await edit.click()
  await expect(ticket.getByLabel('Company')).toHaveValue('Globex')
  await expect(ticket.getByLabel('Vegan')).toBeChecked()
  await ticket.getByLabel('Name').fill('Grace Hopper')
  await save.click()
  await expect(ticket.getByLabel('Email')).toBeFocused()
})

test('a guest who claimed their ticket answers for themselves, out of the Buyer’s sight', async ({
  page,
  request,
}) => {
  const { slug, answers } = await summit(request, { namedTickets: true })
  const buyer = await signedInPerson(request, 'Ada King')
  const guest = newEmail()
  await register(
    buyer,
    slug,
    [
      { name: 'Ada King', email: buyer.email },
      { name: 'Grace Hopper', email: guest },
    ],
    answers,
  )
  await signInPage(page, 'Grace Hopper', guest)
  const shot = screenshots(page)
  const ticket = ticketOf(page, 'Your ticket')
  const edit = ticket.getByRole('button', { name: /^Edit the details/ })
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(ticket).toContainText('You can still add: Dietary needs')

  await edit.click()
  await expect(ticket.getByLabel('Company')).toHaveValue('Acme')
  await expect(ticket.getByLabel('Name')).toHaveCount(0)
  await expect(ticket.getByLabel('Email')).toHaveCount(0)
  await ticket.getByLabel('Halal').check()
  await ticket.getByLabel('Halal').scrollIntoViewIfNeeded()
  await shot('answers-only')
  await ticket.getByRole('button', { name: 'Save' }).click()
  await expect(ticket).not.toContainText('You can still add')
  await expect(edit).toBeVisible()
  await shot('answered')

  const seen = await buyer.rpc<{ tickets: { own: boolean; edit: unknown }[] }>('event/getTickets', {
    code: shortCodeOf(slug),
  })
  expect(seen.tickets.map(({ own, edit }) => [own, edit === null])).toEqual([
    [true, false],
    [false, true],
  ])
})

test('a guest follows their ticket email to the questions, claiming the ticket on the way', async ({
  page,
  request,
}) => {
  const { owner, org, slug, answers } = await summit(request, { namedTickets: true })
  await closeDetails(owner, org, slug, 7)
  // Sooner, so it is the one in front unless the link says otherwise.
  const sooner = await createEvent(owner, org, {
    title: 'Design Day',
    startsAt: '2099-03-15T09:00',
    endsAt: '2099-03-15T17:00',
  })
  await publishEvent(owner, org, sooner)
  const buyer = await signedInPerson(request, 'Ada King')
  const guest = newEmail()
  await register(buyer, slug, [{ name: 'Grace Hopper', email: guest }], answers)
  const shot = screenshots(page)

  const inbox = await page.context().newPage()
  const email = await emailTo(guest, 'got you a ticket for Tech Summit')
  await inbox.goto(`${mailpitUrl}/view/${email.ID}.html`)
  await expect(inbox.getByText('Acme has questions for you')).toBeVisible()
  await expect(inbox.getByText('Answer by the end of Wednesday 13 May.')).toBeVisible()
  const link = inbox.getByRole('link', { name: 'Answer the questions' })
  await link.scrollIntoViewIfNeeded()
  await shot('ticket-email', inbox)
  const href = await link.getAttribute('href')
  if (!href) throw new Error('No link to the questions')
  await inbox.close()

  await setOwnClientIp(page)
  await gotoHydrated(page, href)
  await expect(page).toHaveURL(/\/sign-in/)
  await page.getByRole('link', { name: 'Create an account' }).click()
  await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible()
  await confirmEmail(page, guest)
  await page.getByLabel('Name').fill('Grace Hopper')
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Save and continue' }).click()

  const ticket = ticketOf(page, 'Your ticket')
  await expect(page).toHaveURL(`/my-tickets?event=${slug}`)
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await expect(ticket.getByRole('button', { name: /Show QR code/ })).toBeVisible()
  await expect(ticket).toContainText('You can still add: Dietary needs')
  await ticket.scrollIntoViewIfNeeded()
  await shot('claimed-ticket')

  const me = await signInPage(page, 'Grace Hopper', guest)
  await register(me, sooner)
  await gotoHydrated(page, href)
  await expect(inStack(page, 'Tech Summit')).toBeChecked()
  await expect(inStack(page, 'Design Day')).not.toBeChecked()

  await expect(ticket.getByRole('button', { name: /Show QR code/ })).toBeVisible()
  await ticket.getByRole('button', { name: /^Edit the details/ }).click()
  await ticket.getByLabel('Vegan').check()
  await ticket.getByRole('button', { name: 'Save' }).click()
  await expect(ticket).not.toContainText('You can still add')
  await ticket.scrollIntoViewIfNeeded()
  await shot('answered-from-email')
})

test('a Buyer whose question was removed meanwhile keeps what they typed', async ({
  page,
  request,
}) => {
  const { owner, org, slug, dietary, answers } = await summit(request)
  const buyer = await signInPage(page, 'Ada King')
  await register(buyer, slug, 1, answers)
  const shot = screenshots(page)
  const ticket = ticketOf(page, 'Your ticket')
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await ticket.getByRole('button', { name: /^Edit the details/ }).click()
  await ticket.getByLabel('Company').fill('Globex')
  await ticket.getByLabel('Vegan').check()
  await owner.rpc('event/removeQuestion', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    questionId: dietary.id,
    version: dietary.version,
  })

  await ticket.getByRole('button', { name: 'Save' }).click()
  await expect(ticket.getByRole('alert')).toContainText('The organizer changed the questions.')
  await expect(ticket.getByLabel('Vegan')).toHaveCount(0)
  await expect(ticket.getByLabel('Company')).toHaveValue('Globex')
  await ticket.getByRole('alert').scrollIntoViewIfNeeded()
  await shot('question-removed')
  await ticket.getByRole('button', { name: 'Save' }).click()
  await expect(ticket.getByRole('button', { name: 'Save' })).toHaveCount(0)
})
