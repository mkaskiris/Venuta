import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import {
  type ApiOrg,
  type ApiPerson,
  addMember,
  addPresetQuestion,
  addQuestion,
  createEvent,
  createOrg,
  newEmail,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { gotoHydrated, reloadHydrated } from './session'
import { screenshots } from './shots'

const questionsOf = (org: ApiOrg, slug: string) => `/orgs/${org.slug}/events/${slug}/questions`
const attendeesOf = (org: ApiOrg, slug: string) => `/orgs/${org.slug}/events/${slug}/attendees`
const question = (page: Page, label: string) =>
  page.getByRole('main').getByRole('listitem').filter({ hasText: label })
const rows = (page: Page) => page.locator('tbody tr')
const bar = (page: Page) => page.getByText('Attendees without an answer to “Dietary needs”')
const showEveryone = (page: Page) => page.getByRole('link', { name: 'Show everyone' })

/** A Published Tech Summit that names every ticket and asks for dietary needs. */
async function summit(owner: ApiPerson, org: ApiOrg) {
  const slug = await createEvent(owner, org, { title: 'Tech Summit', namedTickets: true })
  const dietary = await addPresetQuestion(owner, org, slug, 'dietary')
  await publishEvent(owner, org, slug)
  return { slug, dietary }
}

/** `buyer` orders tickets, none with an answer, for themselves, Grace at `guest`, and Lin. */
function orderForThree(buyer: ApiPerson, slug: string, guest = newEmail()) {
  return register(buyer, slug, [
    { name: 'Ada King', email: buyer.email },
    { name: 'Grace Hopper', email: guest },
    { name: 'Lin Chen', email: newEmail() },
  ])
}

test('a guest answers later, and the owner sets a closing day and finds who is still missing', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const { slug } = await summit(owner, org)
  const guest = newEmail()
  const shot = screenshots(page)
  await signInPage(page, 'Grace Hopper', guest)
  // Bought after Grace signed up, so opening My tickets claims it.
  await orderForThree(owner, slug, guest)

  const ticket = page
    .getByRole('region', { name: 'Tickets' })
    .getByRole('listitem')
    .filter({ hasText: 'Your ticket' })
  await gotoHydrated(page, `/my-tickets?event=${slug}`)
  await expect(ticket.getByRole('button', { name: /Show QR code/ })).toBeVisible()
  await ticket.getByRole('button', { name: /^Edit the details/ }).click()
  await ticket.getByLabel('Vegan').check()
  await ticket.getByRole('button', { name: 'Save' }).click()
  await expect(ticket).not.toContainText('You can still add')
  await ticket.scrollIntoViewIfNeeded()
  await shot('guest-answered')

  await signInPage(page, 'Olive Owner', owner.email)
  await gotoHydrated(page, questionsOf(org, slug))
  const diet = question(page, 'Dietary needs')
  await expect(diet).toContainText('1 of 3 answered')
  await page.getByLabel('Close details this many days before the Event starts').fill('7')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await shot('counted-and-closing')

  await diet.getByRole('link', { name: 'See the 2 without an answer to Dietary needs' }).click()
  await expect(bar(page)).toBeVisible()
  await expect(rows(page)).toHaveCount(2)
  await expect(rows(page).filter({ hasText: 'Grace Hopper' })).toHaveCount(0)
  await shot('who-is-missing')
  await reloadHydrated(page)
  await expect(bar(page)).toBeVisible()
  await expect(rows(page)).toHaveCount(2)

  await showEveryone(page).press('Enter')
  await expect(rows(page)).toHaveCount(3)
  await expect(bar(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Attendees', exact: true })).toBeFocused()
  await expect(page).toHaveURL(attendeesOf(org, slug))
  await shot('everyone')
  await page.goBack()
  await expect(bar(page)).toBeVisible()
  await expect(rows(page)).toHaveCount(2)

  await page.getByLabel('Find an attendee or buyer').fill('Lin')
  await expect(rows(page)).toHaveText([/Lin Chen/])
  await page.getByLabel('Attendance').selectOption('Checked in')
  await expect(page.getByText('Nobody matches “Lin”.')).toBeVisible()
  await page.getByLabel('Attendance').selectOption('All')
  await expect(rows(page)).toHaveText([/Lin Chen/])
  await expect(bar(page)).toBeVisible()

  const dialog = page.getByRole('dialog')
  await page.getByRole('button', { name: 'Answers from Lin Chen' }).click()
  await dialog.getByRole('button', { name: 'Edit details' }).click()
  await dialog.getByLabel('Vegan').check()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog).toBeHidden()
  await expect(rows(page)).toHaveCount(0)
  // A link, not a page load, which would drop the cached count.
  const sections = page.getByRole('navigation', { name: 'Event sections' })
  await sections.getByRole('link', { name: 'Tickets' }).click()
  await sections.getByRole('link', { name: 'Questions' }).click()
  await expect(diet).toContainText('2 of 3 answered')
})

test('an owner opens a question to the count per choice, five until they ask for more', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const { slug } = await summit(owner, org)
  const access = await addPresetQuestion(owner, org, slug, 'accessibility')
  const workshop = await addQuestion(owner, org, slug, {
    label: 'Which workshops?',
    type: 'pick_several',
    required: false,
    choices: ['Design', 'Code', 'Data', 'Sales', 'Law', 'Tax', 'Art'],
  })
  const url = questionsOf(org, slug)
  const shot = screenshots(page)
  const workshops = question(page, 'Which workshops?')
  const count = workshops.getByRole('button', { name: /answered: Which workshops\?/ })
  await gotoHydrated(page, url)
  await expect(workshops).toBeVisible()
  await expect(page.getByRole('main')).not.toContainText('answered')

  const pick = (...labels: string[]) => ({
    questionId: workshop.id,
    choiceIds: workshop.choices.filter(({ label }) => labels.includes(label)).map(({ id }) => id),
  })
  const step = { questionId: access.id, text: 'Step-free' }
  for (const [name, workshops] of [
    ['Ada King', ['Tax', 'Data']],
    ['Lin Chen', ['Tax']],
  ] as const) {
    const buyer = await signedInPerson(request, name)
    await register(buyer, slug, [{ name, email: buyer.email }], [pick(...workshops), step])
  }

  await reloadHydrated(page)
  await expect(count).toHaveText('2 of 2 answered')
  await expect(workshops.getByRole('link')).toHaveCount(0)
  await expect(question(page, 'Accessibility needs')).toContainText('2 of 2 answered')
  await expect(
    question(page, 'Accessibility needs').getByRole('button', { name: /answered/ }),
  ).toHaveCount(0)
  await count.click()
  await expect(workshops.getByRole('term')).toHaveText(['Tax', 'Data', 'Design', 'Code', 'Sales'])
  await expect(workshops.getByRole('definition')).toHaveText(['2', '1', '0', '0', '0'])
  await workshops.scrollIntoViewIfNeeded()
  await shot('five-choices')
  await workshops.getByRole('button', { name: 'Show 2 more' }).click()
  await expect(workshops.getByRole('term')).toHaveCount(7)
  await expect(workshops.getByRole('button', { name: 'Show fewer' })).toBeFocused()
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await workshops.scrollIntoViewIfNeeded()
  await shot('every-choice-on-a-phone')
  await count.click()
  await expect(workshops.getByRole('term')).toHaveCount(0)
})

test('an owner whose question was removed, or is another Org’s, sees everyone', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const { slug, dietary } = await summit(owner, org)
  await orderForThree(owner, slug)
  const [, , vegan] = dietary.choices
  const alan = await signedInPerson(request, 'Alan Turing')
  await register(
    alan,
    slug,
    [{ name: 'Alan Turing', email: alan.email }],
    [{ questionId: dietary.id, choiceIds: [vegan?.id ?? ''] }],
  )
  const shot = screenshots(page)
  await gotoHydrated(page, `${attendeesOf(org, slug)}?unanswered=${dietary.id}`)
  await expect(bar(page)).toBeVisible()
  await expect(rows(page)).toHaveCount(3)
  await shot('before-removal')

  await owner.rpc('event/removeQuestion', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    questionId: dietary.id,
    version: dietary.version,
  })
  await expect(rows(page)).toHaveCount(4, { timeout: 10_000 })
  await expect(showEveryone(page)).toHaveCount(0)
  await shot('removed-meanwhile')

  const stranger = await signedInPerson(request, 'Sid Stranger')
  const otherOrg = await createOrg(stranger, { name: 'Globex' })
  const other = await summit(stranger, otherOrg)
  await gotoHydrated(page, `${attendeesOf(org, slug)}?unanswered=${other.dietary.id}`)
  await expect(rows(page)).toHaveCount(4)
  await expect(showEveryone(page)).toHaveCount(0)
})

test('staff on a phone see the counts and who is missing', async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const { slug } = await summit(owner, org)
  await addMember(owner, org, staff, 'staff')
  await orderForThree(owner, slug)
  const shot = screenshots(page)
  await gotoHydrated(page, questionsOf(org, slug))
  const diet = question(page, 'Dietary needs')
  await diet.getByRole('button', { name: '0 of 3 answered: Dietary needs' }).click()
  await expect(diet.getByRole('term')).toHaveCount(5)
  await fitsViewport(page)
  await shot('staff-counts')
  await diet.getByRole('link', { name: /^See the 3 without an answer/ }).click()
  await expect(bar(page)).toBeVisible()
  await expect(rows(page)).toHaveCount(3)
  await fitsViewport(page)
  await shot('staff-missing')
  const sections = page.getByRole('navigation', { name: 'Event sections' })
  await sections.getByRole('button').click()
  await expect(page.getByRole('dialog').getByRole('link', { name: 'Attendees' })).toHaveAttribute(
    'aria-current',
    'page',
  )
})
