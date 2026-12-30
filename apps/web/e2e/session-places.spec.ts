import type { APIRequestContext, Page } from '@playwright/test'
import {
  addMember,
  addSession,
  createEvent,
  createOrg,
  publishEvent,
  register,
  showAgenda,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport } from './layout'
import { choose } from './menu'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const workshop = {
  title: 'Prototyping workshop',
  day: 1,
  startsAt: '10:00',
  endsAt: '12:00',
  room: 'Studio 2',
}

const threeDays = { startsAt: '2099-05-20T09:00', endsAt: '2099-05-22T17:00' }

const row = (page: Page, title: string) =>
  page.getByRole('main').getByRole('listitem').filter({ hasText: title })

/** A Published three-day Event with one Session, on two tickets. */
async function chosenByTwo(request: APIRequestContext) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Product Craft Days', ...threeDays })
  await publishEvent(owner, org, slug)
  await addSession(owner, org, slug, workshop)
  await register(owner, slug, 2)
  return { owner, org, slug, agenda: `/orgs/${org.slug}/events/${slug}/agenda` }
}

test('an admin limits a Session, sees how many chose it, and opens another to everyone', async ({
  page,
  request,
}) => {
  const { owner, org, agenda } = await chosenByTwo(request)
  await addMember(owner, org, await signInPage(page, 'Ada Admin'), 'admin')
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const limit = dialog.getByLabel('Limit')
  const chosen = dialog.getByLabel('People choose this Session')
  const newToHolders = dialog.getByText(
    'People who already have a ticket need to choose this session.',
  )
  const save = dialog.getByRole('button', { name: 'Save Session' })
  const edit = page.getByRole('button', { name: `Edit ${workshop.title}` })

  await gotoHydrated(page, agenda)
  await expect(row(page, workshop.title)).toContainText('2 chose this')
  await shot('without-limit')

  await edit.click()
  await expect(chosen).toBeChecked()
  await expect(newToHolders).toHaveCount(0)
  await limit.fill('0')
  await save.click()
  await expect(dialog.getByText('Use a whole number above 0, or leave it empty')).toBeVisible()
  await limit.fill('1')
  await save.click()
  await expect(
    dialog.getByText("2 already chose this Session, so its limit can't be lower than that."),
  ).toBeInViewport({ ratio: 1 })
  await shot('limit-refused')
  await limit.fill('24')
  await save.click()
  await expect(dialog).toHaveCount(0)
  await expect(row(page, workshop.title)).toContainText('2 of 24')

  await page.getByRole('button', { name: 'Add Session' }).click()
  await expect(chosen).toBeChecked()
  await expect(newToHolders).toBeVisible()
  await dialog.getByLabel('Title').fill('Lunch')
  await dialog.getByLabel('Starts').fill('12:30')
  await dialog.getByLabel('Ends').fill('13:30')
  await shot('added-after-sales')
  await chosen.uncheck()
  await expect(limit).toHaveCount(0)
  await expect(newToHolders).toHaveCount(0)
  await shot('open-to-everyone')
  await save.click()
  await expect(row(page, 'Lunch')).toContainText('Open to everyone')
  await shot('with-limit')
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await shot('with-limit-phone')
  await page.setViewportSize({ width: 1280, height: 720 })

  await edit.click()
  await chosen.uncheck()
  await save.click()
  await expect(row(page, workshop.title)).toContainText('Open to everyone')
  await shot('choosing-turned-off')
  await edit.click()
  await chosen.check()
  await expect(newToHolders).toBeVisible()
  await save.click()
  await expect(row(page, workshop.title)).toContainText('2 chose this')
  await shot('places-shown-again')

  // Without a reload: cancelling frees every place.
  await choose(page, 'Product Craft Days', 'Cancel Event')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel Event' }).click()
  await expect(row(page, workshop.title)).toContainText('0 chose this')
})

test('staff see how many chose each Session and its limit, without changing them', async ({
  page,
  request,
}) => {
  const { owner, org, slug, agenda } = await chosenByTwo(request)
  await addSession(owner, org, slug, { ...workshop, title: 'Masterclass', places: 12 })
  await addSession(owner, org, slug, { ...workshop, title: 'Lunch', entry: 'open' })
  await addMember(owner, org, await signInPage(page, 'Sam Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, agenda)

  await expect(row(page, workshop.title)).toContainText('2 chose this')
  await expect(row(page, 'Masterclass')).toContainText('0 of 12')
  await expect(row(page, 'Lunch')).toContainText('Open to everyone')
  await expect(page.getByRole('main').getByRole('button')).toHaveCount(0)
  await shot('staff')
})

test('My tickets lists the Sessions of each ticket by day and time, with the room', async ({
  page,
  request,
}) => {
  const { owner, org, slug } = await chosenByTwo(request)
  await addSession(owner, org, slug, {
    ...workshop,
    title: 'Closing party with live music from the community orchestra',
    day: 3,
    startsAt: '22:30',
    endsAt: '01:30',
    room: 'The Old Telephone Exchange, second floor',
  })
  await addSession(owner, org, slug, {
    ...workshop,
    title: 'Welcome coffee',
    startsAt: '09:00',
    endsAt: '09:30',
    room: '',
  })
  await addSession(owner, org, slug, { ...workshop, title: 'Lunch', day: 2, entry: 'open' })
  const ada = await signInPage(page, 'Ada King')
  await register(ada, slug)
  const shot = screenshots(page)
  const tickets = page.getByRole('region', { name: 'Tickets' })
  const list = tickets.getByRole('group')
  const yours = `/my-tickets?event=${slug}`

  await gotoHydrated(page, yours)
  await expect(tickets.getByText('Your ticket')).toBeVisible()
  await expect(list).toHaveCount(0)

  await showAgenda(owner, org, slug)
  await gotoHydrated(page, yours)
  await expect(list.getByRole('heading')).toHaveText([
    'Day 1 · Wednesday 20 May',
    'Day 3 · Friday 22 May',
  ])
  await expect(list.getByRole('listitem')).toHaveText([
    /^9:00.AM – 9:30.AM Welcome coffee$/,
    /^10:00.AM – 12:00.PM Prototyping workshop · Studio 2$/,
    /^10:30.PM – 1:30.AM \(next day\) Closing party .* · The Old Telephone Exchange, second floor$/,
  ])
  await list.scrollIntoViewIfNeeded()
  await shot('one-ticket')
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await list.scrollIntoViewIfNeeded()
  await shot('one-ticket-phone')
  await page.setViewportSize({ width: 1280, height: 720 })

  await register(ada, slug, 1, [], true)
  await gotoHydrated(page, yours)
  await expect(list).toHaveCount(2)
  await expect(list.getByRole('listitem')).toHaveCount(0)
  await list.last().getByText('3 Sessions').click()
  await expect(list.getByRole('listitem')).toHaveCount(3)
  await list.last().scrollIntoViewIfNeeded()
  await shot('several-tickets')
})
