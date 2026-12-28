import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import { redPng } from '@venuta/core/testing'
import {
  addMember,
  addPerformer,
  cancelEvent,
  createEvent,
  createOrg,
  endEvent,
  publishEvent,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport, isOnOneLine, refusalIsInView } from './layout'
import { gotoHydrated, refocus, reloadHydrated } from './session'
import { screenshots } from './shots'

const ada = {
  kind: 'speaker' as const,
  name: 'Ada Lovelace',
  headline: 'Mathematician',
  company: 'Analytical Engines',
  bio: 'Wrote the first program.',
}

const main = (page: Page) => page.getByRole('main')
const performers = (page: Page) => main(page).getByRole('listitem')
/** The heading over a public line-up, whatever the roles on it. */
const title = (page: Page) =>
  main(page).getByRole('heading', { name: /^(Speakers?|Instructors?|Hosts?|Artists?|Line-up)$/ })
const remove = (page: Page, name: string) => page.getByRole('button', { name: `Remove ${name}` })

test('an owner adds, edits and removes Performers of a Draft, and its preview and setup follow', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const url = `/orgs/${org.slug}/events/${slug}`
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const preview = page.getByRole('link', { name: 'Preview', exact: true })

  await gotoHydrated(page, url)
  await page.getByRole('link', { name: /^Line-up Optional$/ }).click()
  await expect(page.getByText('Nobody on the line-up yet.')).toBeVisible()
  await shot('no-performers')

  await preview.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Tech Summit' })).toBeVisible()
  await expect(title(page)).toHaveCount(0)
  await page.goBack()

  await page.getByRole('button', { name: 'Add person' }).click()
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(dialog.getByText('Add a name')).toBeVisible()
  await dialog.getByLabel('Name').fill('Grace Hopper')
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(dialog).toHaveCount(0)

  await page.getByRole('button', { name: 'Add person' }).click()
  await dialog.getByLabel('Name').fill('Ada')
  await dialog.getByLabel('Headline').fill(ada.headline)
  await dialog.getByLabel('Company').fill(ada.company)
  await dialog.getByLabel('Bio').fill(ada.bio)
  await shot('adding')
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(performers(page)).toHaveText([/Grace Hopper/, /Mathematician · Analytical Engines/])

  await page.getByRole('button', { name: 'Edit Ada' }).click()
  await expect(dialog.getByLabel('Bio')).toHaveValue(ada.bio)
  await dialog.getByLabel('Name').fill(ada.name)
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(performers(page)).toHaveText([/Grace Hopper/, /Ada Lovelace/])
  await shot('added')

  await preview.click()
  await expect(title(page)).toBeVisible()
  await expect(performers(page).filter({ hasText: 'Grace Hopper' })).toBeVisible()
  await performers(page).filter({ hasText: ada.name }).scrollIntoViewIfNeeded()
  await shot('preview')
  await page.goBack()

  await remove(page, 'Grace Hopper').click()
  const confirm = page.getByRole('alertdialog', { name: 'Remove Grace Hopper?' })
  await shot('confirm-remove')
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(performers(page)).toHaveText([/Ada Lovelace/])

  await page
    .getByRole('navigation', { name: 'Event sections' })
    .getByRole('link', { name: 'Overview' })
    .click()
  await expect(page.getByRole('link', { name: /^Line-up 1 added Done$/ })).toBeVisible()
  await shot('setup')
})

test('an owner adds an Instructor to a Session, and a visitor finds them under that role and opens their page', async ({
  page,
  browser,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Pottery Class' })
  const url = `/orgs/${org.slug}/events/${slug}`
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')

  await gotoHydrated(page, `${url}/line-up`)
  await page.getByRole('button', { name: 'Add person' }).click()
  await expect(dialog.getByLabel('Role')).toHaveValue('speaker')
  await dialog.getByLabel('Name').fill(ada.name)
  await dialog.getByLabel('Role').selectOption('Instructor')
  await shot('adding-an-instructor')
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(performers(page)).toHaveText([/Ada Lovelace Instructor/])
  await shot('instructor-added')

  await gotoHydrated(page, `${url}/agenda`)
  await page.getByRole('button', { name: 'Add Session' }).click()
  await dialog.getByLabel('Title').fill('Throwing a bowl')
  await dialog.getByLabel('Starts').fill('10:00')
  await dialog.getByLabel('Ends').fill('11:00')
  await dialog.getByRole('group', { name: 'Line-up' }).getByLabel(ada.name).check()
  await shot('picked-for-a-session')
  await dialog.getByRole('button', { name: 'Save Session' }).click()
  await expect(dialog).toHaveCount(0)
  await page.getByRole('button', { name: 'Show to visitors' }).click()
  await expect(page.getByRole('button', { name: 'Hide from visitors' })).toBeEnabled()
  await page.getByRole('button', { name: 'Publish' }).click()
  await expect(page.getByRole('button', { name: 'Publish' })).toHaveCount(0)

  const visitor = await (await browser.newContext()).newPage()
  const visitorShot = screenshots(visitor)
  await gotoHydrated(visitor, `/events/${slug}`)
  await expect(title(visitor)).toHaveText('Instructor')
  await performers(visitor).filter({ hasText: ada.name }).first().scrollIntoViewIfNeeded()
  await visitorShot('public-one-instructor')
  await main(visitor).getByRole('link', { name: ada.name }).first().click()
  await expect(visitor.getByRole('heading', { level: 1, name: ada.name })).toBeVisible()
  await expect(main(visitor).getByText('Instructor', { exact: true })).toBeVisible()
  await expect(main(visitor).getByText('Throwing a bowl')).toBeVisible()
  await visitorShot('instructor-page')

  await addPerformer(owner, org, slug, { name: 'Grace Hopper', kind: 'host' })
  await addPerformer(owner, org, slug, { name: 'H'.repeat(60), kind: 'artist' })
  await gotoHydrated(visitor, `/events/${slug}`)
  await expect(title(visitor)).toHaveText('Line-up')
  await expect(main(visitor).getByText('Ada Lovelace Instructor')).toBeVisible()
  await expect(main(visitor).getByText('Grace Hopper Host')).toBeVisible()
  await performers(visitor).filter({ hasText: ada.name }).first().scrollIntoViewIfNeeded()
  const artist = main(visitor).getByText('Artist', { exact: true })
  await artist.scrollIntoViewIfNeeded()
  await expect(artist).toBeInViewport({ ratio: 1 })
  await visitorShot('public-mixed-roles')
  await visitor.context().close()
})

test('a visitor sees the Performers in order as soon as they are added, and no Performers part before', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    description: 'Talks and workshops.',
  })
  await publishEvent(owner, org, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByText('Talks and workshops.')).toBeVisible()
  await expect(title(page)).toHaveCount(0)

  await addPerformer(owner, org, slug, ada)
  await addPerformer(owner, org, slug, { name: 'Grace Hopper', headline: 'g'.repeat(60) })
  await addPerformer(owner, org, slug, { name: 'H'.repeat(60), company: 'Bell Labs' })
  await gotoHydrated(page, `/events/${slug}`)
  const shown = main(page)
    .locator('section', { has: page.getByRole('heading', { name: 'Speakers', exact: true }) })
    .getByRole('listitem')
  await expect(shown).toHaveText([
    /^ALAda LovelaceMathematician · Analytical Engines$/,
    /Grace Hopper/,
    /Bell Labs$/,
  ])
  await expect(page.getByText(ada.bio)).toHaveCount(0)
  for (const line of [shown.getByRole('link').last(), shown.getByText(/^g+$/)]) {
    await isOnOneLine(line)
  }
  await title(page).scrollIntoViewIfNeeded()
  await shot('public')

  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await title(page).scrollIntoViewIfNeeded()
  await shot('public-on-a-phone')
})

test('an owner moves Performers up and down with the keyboard, and visitors see the new order', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addPerformer(owner, org, slug, ada)
  await addPerformer(owner, org, slug, { name: 'Grace Hopper' })
  await addPerformer(owner, org, slug, { name: 'Hedy Lamarr' })
  const shot = screenshots(page)
  const move = (name: string, to: 'up' | 'down') =>
    page.getByRole('button', { name: `Move ${name} ${to}` })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await expect(move('Ada Lovelace', 'up')).toBeDisabled()
  await expect(move('Hedy Lamarr', 'down')).toBeDisabled()
  await shot('added-order')

  await move('Hedy Lamarr', 'up').focus()
  await page.keyboard.press('Enter')
  await expect(performers(page)).toHaveText([/Ada Lovelace/, /Hedy Lamarr/, /Grace Hopper/])
  await expect(move('Hedy Lamarr', 'up')).toBeFocused()
  await expect(move('Hedy Lamarr', 'up')).toBeEnabled()
  await page.keyboard.press('Enter')
  await expect(performers(page)).toHaveText([/Hedy Lamarr/, /Ada Lovelace/, /Grace Hopper/])
  await expect(move('Hedy Lamarr', 'up')).toBeDisabled()
  await expect(move('Hedy Lamarr', 'up')).toBeFocused()

  await move('Ada Lovelace', 'down').focus()
  await page.keyboard.press('Space')
  await expect(performers(page)).toHaveText([/Hedy Lamarr/, /Grace Hopper/, /Ada Lovelace/])
  await expect(move('Ada Lovelace', 'down')).toBeDisabled()
  await expect(move('Ada Lovelace', 'down')).toBeFocused()
  await shot('moved')
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await shot('moved-on-a-phone')

  await gotoHydrated(page, `/events/${slug}`)
  await expect(title(page)).toBeVisible()
  await expect(
    main(page)
      .getByRole('listitem')
      .filter({ hasText: /Hedy Lamarr|Grace Hopper|Ada Lovelace/ }),
  ).toHaveText([/Hedy Lamarr/, /Grace Hopper/, /Ada Lovelace/])
  await title(page).scrollIntoViewIfNeeded()
  await shot('public-order')
})

test('an owner who moves a Performer after one was added elsewhere sees the current list instead', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPerformer(owner, org, slug, ada)
  await addPerformer(owner, org, slug, { name: 'Grace Hopper' })
  const shot = screenshots(page)
  const moveUp = page.getByRole('button', { name: 'Move Grace Hopper up' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await expect(performers(page)).toHaveCount(2)
  await addPerformer(owner, org, slug, { name: 'Hedy Lamarr' })
  await moveUp.click()
  await expect(main(page).getByRole('alert')).toContainText('This is the current list.')
  await expect(performers(page)).toHaveText([/Ada Lovelace/, /Grace Hopper/, /Hedy Lamarr/])
  await shot('order-refused')

  await moveUp.click()
  await expect(performers(page)).toHaveText([/Grace Hopper/, /Ada Lovelace/, /Hedy Lamarr/])
  await expect(main(page).getByRole('alert')).toHaveCount(0)
})

test('an owner puts the same Performer on two Events, and a visitor goes from one to the other through their page', async ({
  page,
  browser,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const earlier = await createEvent(owner, org, { title: 'Tech Summit 2098' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const dialog = page.getByRole('dialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${earlier}/line-up`)
  await page.getByRole('button', { name: 'Add person' }).click()
  await dialog.getByLabel('Name').fill(ada.name)
  await dialog.getByLabel('Headline').fill(ada.headline)
  await dialog.getByLabel('Company').fill(ada.company)
  await dialog.getByLabel('Bio').fill(ada.bio)
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(performers(page)).toHaveText([/Ada Lovelace/])
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await page.getByRole('button', { name: 'Add person' }).click()
  await dialog.getByLabel('Name').fill('ada')
  await dialog.getByRole('listitem').getByRole('button', { name: ada.name }).click()
  await expect(performers(page)).toHaveText([/Ada Lovelace/])

  await page.getByRole('link', { name: 'Preview', exact: true }).click()
  await expect(title(page)).toBeVisible()
  await expect(main(page).getByText(ada.name)).toBeVisible()
  await expect(main(page).getByRole('link', { name: ada.name })).toHaveCount(0)

  await publishEvent(owner, org, earlier)
  await publishEvent(owner, org, slug)
  const visitor = await (await browser.newContext()).newPage()
  const shot = screenshots(visitor)
  await gotoHydrated(visitor, `/events/${slug}`)
  await main(visitor).getByRole('link', { name: ada.name }).scrollIntoViewIfNeeded()
  await shot('event-with-performer')
  // The name's link covers the photo, so force the click past the check that the photo gets it.
  await main(visitor).locator('[data-slot=avatar]').click({ force: true })

  await expect(visitor.getByRole('heading', { level: 1, name: ada.name })).toBeVisible()
  await expect(visitor).toHaveTitle('Ada Lovelace · Tech Summit · Venuta')
  await expect(main(visitor).getByText('Mathematician · Analytical Engines')).toBeVisible()
  await expect(main(visitor).getByText(ada.bio)).toBeVisible()
  await expect(visitor.getByRole('heading', { name: 'Other events by Acme' })).toBeVisible()
  await expect(performers(visitor)).toHaveText([/^Tech Summit 2098May 20, 2099/])
  await shot('performer-page')

  await main(visitor).getByRole('link', { name: 'Tech Summit 2098' }).click()
  await expect(visitor).toHaveURL(`/events/${earlier}`)
  await expect(visitor.getByRole('heading', { level: 1, name: 'Tech Summit 2098' })).toBeVisible()
  await visitor.context().close()
})

test('a visitor opens the shared page of a Performer with no other Events, under the Event as it is named now', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const name = 'H'.repeat(60)
  const performer = { name, headline: 'g'.repeat(60), bio: `First line.\n${'b'.repeat(300)}` }
  const { id, version } = await addPerformer(owner, org, slug, performer)
  const target = { orgSlug: org.slug, code: shortCodeOf(slug), performerId: id, version }
  await owner.upload('event/setPerformerPhoto', target, redPng)
  await renameEvent(owner, org, slug, 'Tech Summit Athens')
  await endEvent(slug)
  const shot = screenshots(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await gotoHydrated(page, `/events/${slug}/line-up/${id}`)
  await expect(page).toHaveURL(new RegExp(`/events/tech-summit-athens-[^/]+/line-up/${id}$`))
  await expect(main(page).locator('[data-slot=avatar] img')).toBeVisible()
  await expect(main(page).getByRole('heading')).toHaveText([name])
  await fitsViewport(page)
  await shot('no-other-events-on-a-phone')
  await main(page).getByRole('link', { name: 'Tech Summit Athens' }).click()
  await expect(page.getByText('Ended', { exact: true })).toBeVisible()
  await main(page).getByRole('link', { name }).click()
  await expect(main(page).getByRole('heading')).toHaveText([name])

  expect((await request.get(`/events/${slug}/line-up/no-such-performer`)).status()).toBe(404)
})

test('an owner whose Performer changed elsewhere reloads and then saves or removes them', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { id: performerId } = await addPerformer(owner, org, slug, ada)
  await addPerformer(owner, org, slug, { name: 'Grace Hopper' })
  const changeElsewhere = (version: number, name: string) =>
    owner.rpc('event/updatePerformer', {
      ...event,
      performerId,
      version,
      performer: { ...ada, name },
    })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const confirm = page.getByRole('alertdialog')
  const changed =
    "This person's details changed since you opened them. Reload to see the latest version."

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  await changeElsewhere(0, 'Ada King')
  await dialog.getByLabel('Headline').fill('Countess')
  const save = dialog.getByRole('button', { name: 'Save person' })
  await refusalIsInView(page, save, shot, 'edit-refused')
  await expect(dialog.getByRole('alert')).toContainText(changed)
  await expect(dialog.getByLabel('Headline')).toHaveValue('Countess')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(dialog.getByLabel('Name')).toHaveValue('Ada King')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await dialog.getByLabel('Headline').fill('Countess')
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(performers(page).first()).toContainText('Countess')

  await remove(page, 'Ada King').click()
  await changeElsewhere(2, 'Ada Byron')
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(confirm.getByRole('alert')).toContainText(changed)
  await confirm.getByRole('button', { name: 'Reload' }).click()
  await expect(confirm).toHaveAccessibleName('Remove Ada Byron?')
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(performers(page)).toHaveText([/Grace Hopper/])
})

test('a refetch under an open dialog neither removes an unseen edit nor drops what is typed', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { id: performerId } = await addPerformer(owner, org, slug, ada)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const confirm = page.getByRole('alertdialog')
  const changed = "This person's details changed since you opened them."

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await remove(page, ada.name).click()
  const performer = { ...ada, headline: 'Countess', bio: 'Rewritten elsewhere.' }
  await owner.rpc('event/updatePerformer', { ...event, performerId, version: 0, performer })
  await refocus(page, 'event/performers')
  await expect(page.getByText('Countess')).toBeAttached()
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(confirm.getByRole('alert')).toContainText(changed)
  await shot('remove-refused')
  await confirm.getByRole('button', { name: 'Keep them' }).click()

  await page.getByRole('button', { name: `Edit ${ada.name}` }).click()
  await dialog.getByLabel('Bio').fill('A long draft.')
  await addPerformer(owner, org, slug, { name: 'Grace Hopper' })
  await owner.rpc('event/removePerformer', { ...event, performerId, version: 1 })
  await refocus(page, 'event/performers')
  await expect(page.getByText('Grace Hopper')).toBeAttached()
  await expect(dialog.getByLabel('Bio')).toHaveValue('A long draft.')
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(dialog.getByRole('alert')).toContainText(changed)
  await expect(dialog.getByLabel('Bio')).toHaveValue('A long draft.')
  await shot('draft-kept')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(performers(page)).toHaveText([/Grace Hopper/])
})

test('an owner picks a Performer from an earlier Event by name, or adds a new one of that name', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const earlier = await createEvent(owner, org, { title: 'Tech Summit 2098' })
  const { id: performerId, version } = await addPerformer(owner, org, earlier, {
    ...ada,
    kind: 'instructor',
  })
  const target = { orgSlug: org.slug, code: shortCodeOf(earlier), performerId, version }
  await owner.upload('event/setPerformerPhoto', target, redPng)
  const adam = await addPerformer(owner, org, earlier, { name: 'Adam Smith' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPerformer(owner, org, slug, { name: 'Grace Hopper' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const matches = dialog.getByRole('listitem')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await page.getByRole('button', { name: 'Add person' }).click()
  await dialog.getByLabel('Name').fill('ada')
  await expect(matches).toHaveText([/Ada Lovelace Instructor.*Mathematician/, /Adam Smith Speaker/])
  await expect(matches.first().locator('img')).toBeVisible()
  await shot('matches')

  await matches.getByRole('button', { name: /Ada Lovelace/ }).click()
  await expect(dialog).toHaveCount(0)
  await expect(performers(page)).toHaveText([
    /Grace Hopper Speaker/,
    /Ada Lovelace Instructor.*Mathematician/,
  ])
  await expect(performers(page).last().locator('img')).toBeVisible()
  await shot('picked')
  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  await expect(dialog.getByLabel('Bio')).toHaveValue(ada.bio)
  await expect(dialog.getByLabel('Role')).toHaveValue('instructor')
  await dialog.getByLabel('Role').selectOption('Host')
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(performers(page)).toHaveText([/Grace Hopper Speaker/, /Ada Lovelace Host/])
  await shot('role-changed')

  await page.getByRole('button', { name: 'Add person' }).click()
  await dialog.getByLabel('Name').fill('Adam Smith')
  await expect(matches).toHaveText([/Adam Smith/])
  await dialog.getByLabel('Headline').fill('Another Adam')
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(performers(page)).toHaveText([/Grace Hopper/, /Ada Lovelace/, /Another Adam/])

  await page.getByRole('button', { name: 'Add person' }).click()
  await dialog.getByLabel('Name').fill('Adam')
  await expect(matches).toHaveText([/Adam Smith/])
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  await owner.rpc('event/copyPerformer', { ...event, performerId: adam.id })
  await matches.getByRole('button').click()
  await expect(dialog.getByRole('alert')).toContainText('This person is already on this Event.')
  await expect(matches).toHaveCount(0)
  await shot('already-added')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(performers(page)).toHaveCount(4)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${earlier}/line-up`)
  await expect(performers(page)).toHaveText([/Ada Lovelace Instructor/, /Adam Smith Speaker/])
  await shot('role-kept-on-the-earlier-event')
})

test('an owner loads the matches past the first page without saving the form', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const earlier = await createEvent(owner, org, { title: 'Tech Summit 2098' })
  const numbers = Array.from({ length: 21 }, (_, index) => String(index + 1).padStart(2, '0'))
  await Promise.all(numbers.map((n) => addPerformer(owner, org, earlier, { name: `Ada ${n}` })))
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const matches = dialog.getByRole('listitem')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await page.getByRole('button', { name: 'Add person' }).click()
  await dialog.getByLabel('Name').fill('ada')
  await expect(matches).toHaveCount(20)
  await shot('first-page')
  await dialog.getByRole('button', { name: 'Load more' }).click()
  await expect(matches).toHaveCount(21)
  await matches.getByRole('button', { name: 'Ada 21' }).click()
  await expect(performers(page)).toHaveText([/Ada 21/])
})

test('staff see the Performers with their bio but cannot change them', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addPerformer(owner, org, slug, ada)
  await addMember(owner, org, await signInPage(page, 'Sam Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(performers(page)).toContainText(ada.bio)
  await expect(main(page).getByRole('button')).toHaveCount(0)
  await shot('read-only')
})

test('an owner cannot change the Performers of a Cancelled Event', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addPerformer(owner, org, slug, ada)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/line-up`)
  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  await cancelEvent(owner, org, slug)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Save person' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await shot('edit-refused-as-cancelled')

  await reloadHydrated(page)
  await expect(performers(page)).toContainText(ada.name)
  await expect(main(page).getByRole('button')).toHaveCount(0)
})
