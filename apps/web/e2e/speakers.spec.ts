import type { Locator, Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import { redPng } from '@venuta/core/testing'
import {
  addMember,
  addSpeaker,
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
import { fitsViewport } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const ada = {
  name: 'Ada Lovelace',
  headline: 'Mathematician',
  company: 'Analytical Engines',
  bio: 'Wrote the first program.',
}

const main = (page: Page) => page.getByRole('main')
const speakers = (page: Page) => main(page).getByRole('listitem')
const title = (page: Page) => main(page).getByRole('heading', { name: 'Speakers', exact: true })
/** Waits for a dialog to finish fading in, so a still shows it whole. */
const settled = (dialog: Locator) =>
  dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
const remove = (page: Page, name: string) => page.getByRole('button', { name: `Remove ${name}` })

test('an owner adds, edits and removes Speakers of a Draft, and its preview and setup follow', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const url = `/orgs/${org.slug}/events/${slug}`
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const preview = page.getByRole('link', { name: 'Preview public page' })

  await gotoHydrated(page, url)
  await page.getByRole('link', { name: /^Speakers Optional$/ }).click()
  await expect(page.getByText('No Speakers yet.')).toBeVisible()
  await shot('no-speakers')

  await preview.click()
  await expect(page.getByRole('heading', { level: 1, name: 'Tech Summit' })).toBeVisible()
  await expect(title(page)).toHaveCount(0)
  await page.goBack()

  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(dialog.getByText('Enter a name of up to 120 characters.')).toBeVisible()
  await dialog.getByLabel('Name').fill('Grace Hopper')
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(dialog).toHaveCount(0)

  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await dialog.getByLabel('Name').fill('Ada')
  await dialog.getByLabel('Headline').fill(ada.headline)
  await dialog.getByLabel('Company').fill(ada.company)
  await dialog.getByLabel('Bio').fill(ada.bio)
  await settled(dialog)
  await shot('adding')
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(speakers(page)).toHaveText([/Grace Hopper/, /Mathematician · Analytical Engines/])

  await page.getByRole('button', { name: 'Edit Ada' }).click()
  await expect(dialog.getByLabel('Bio')).toHaveValue(ada.bio)
  await dialog.getByLabel('Name').fill(ada.name)
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(speakers(page)).toHaveText([/Grace Hopper/, /Ada Lovelace/])
  await shot('added')

  await preview.click()
  await expect(title(page)).toBeVisible()
  await expect(speakers(page).filter({ hasText: 'Grace Hopper' })).toBeVisible()
  await speakers(page).filter({ hasText: ada.name }).scrollIntoViewIfNeeded()
  await shot('preview')
  await page.goBack()

  await remove(page, 'Grace Hopper').click()
  const confirm = page.getByRole('alertdialog', { name: 'Remove Grace Hopper?' })
  await settled(confirm)
  await shot('confirm-remove')
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(confirm).toHaveCount(0)
  await expect(speakers(page)).toHaveText([/Ada Lovelace/])

  await page
    .getByRole('navigation', { name: 'Event sections' })
    .getByRole('link', { name: 'Overview' })
    .click()
  await expect(page.getByRole('link', { name: /^Speakers 1 added Done$/ })).toBeVisible()
  await shot('setup')
})

test('a visitor sees the Speakers in order as soon as they are added, and no Speakers part before', async ({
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

  await addSpeaker(owner, org, slug, ada)
  await addSpeaker(owner, org, slug, { name: 'Grace Hopper', headline: 'g'.repeat(160) })
  await addSpeaker(owner, org, slug, { name: 'H'.repeat(120), company: 'Bell Labs' })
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
  await title(page).scrollIntoViewIfNeeded()
  await shot('public')

  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await title(page).scrollIntoViewIfNeeded()
  await shot('public-on-a-phone')
})

test('an owner moves Speakers up and down with the keyboard, and visitors see the new order', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addSpeaker(owner, org, slug, ada)
  await addSpeaker(owner, org, slug, { name: 'Grace Hopper' })
  await addSpeaker(owner, org, slug, { name: 'Hedy Lamarr' })
  const shot = screenshots(page)
  const move = (name: string, to: 'up' | 'down') =>
    page.getByRole('button', { name: `Move ${name} ${to}` })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await expect(move('Ada Lovelace', 'up')).toBeDisabled()
  await expect(move('Hedy Lamarr', 'down')).toBeDisabled()
  await shot('added-order')

  await move('Hedy Lamarr', 'up').focus()
  await page.keyboard.press('Enter')
  await expect(speakers(page)).toHaveText([/Ada Lovelace/, /Hedy Lamarr/, /Grace Hopper/])
  await expect(move('Hedy Lamarr', 'up')).toBeFocused()
  await expect(move('Hedy Lamarr', 'up')).toBeEnabled()
  await page.keyboard.press('Enter')
  await expect(speakers(page)).toHaveText([/Hedy Lamarr/, /Ada Lovelace/, /Grace Hopper/])
  await expect(move('Hedy Lamarr', 'up')).toBeDisabled()
  await expect(move('Hedy Lamarr', 'up')).toBeFocused()

  await move('Ada Lovelace', 'down').focus()
  await page.keyboard.press('Space')
  await expect(speakers(page)).toHaveText([/Hedy Lamarr/, /Grace Hopper/, /Ada Lovelace/])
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

test('an owner who moves a Speaker after one was added elsewhere sees the current list instead', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addSpeaker(owner, org, slug, ada)
  await addSpeaker(owner, org, slug, { name: 'Grace Hopper' })
  const shot = screenshots(page)
  const moveUp = page.getByRole('button', { name: 'Move Grace Hopper up' })

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await expect(speakers(page)).toHaveCount(2)
  await addSpeaker(owner, org, slug, { name: 'Hedy Lamarr' })
  await moveUp.click()
  await expect(main(page).getByRole('alert')).toContainText('This is the current list.')
  await expect(speakers(page)).toHaveText([/Ada Lovelace/, /Grace Hopper/, /Hedy Lamarr/])
  await shot('order-refused')

  await moveUp.click()
  await expect(speakers(page)).toHaveText([/Grace Hopper/, /Ada Lovelace/, /Hedy Lamarr/])
  await expect(main(page).getByRole('alert')).toHaveCount(0)
})

test('an owner puts the same Speaker on two Events, and a visitor goes from one to the other through their page', async ({
  page,
  browser,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const earlier = await createEvent(owner, org, { title: 'Tech Summit 2098' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const dialog = page.getByRole('dialog')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${earlier}/speakers`)
  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await dialog.getByLabel('Name').fill(ada.name)
  await dialog.getByLabel('Headline').fill(ada.headline)
  await dialog.getByLabel('Company').fill(ada.company)
  await dialog.getByLabel('Bio').fill(ada.bio)
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(speakers(page)).toHaveText([/Ada Lovelace/])
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await dialog.getByLabel('Name').fill('ada')
  await dialog.getByRole('listitem').getByRole('button', { name: ada.name }).click()
  await expect(speakers(page)).toHaveText([/Ada Lovelace/])

  await page.getByRole('link', { name: 'Preview public page' }).click()
  await expect(title(page)).toBeVisible()
  await expect(main(page).getByText(ada.name)).toBeVisible()
  await expect(main(page).getByRole('link', { name: ada.name })).toHaveCount(0)

  await publishEvent(owner, org, earlier)
  await publishEvent(owner, org, slug)
  const visitor = await (await browser.newContext()).newPage()
  const shot = screenshots(visitor)
  await gotoHydrated(visitor, `/events/${slug}`)
  await main(visitor).getByRole('link', { name: ada.name }).scrollIntoViewIfNeeded()
  await shot('event-with-speaker')
  // The name's link covers the photo, so force the click past the check that the photo gets it.
  await main(visitor).locator('[data-slot=avatar]').click({ force: true })

  await expect(visitor.getByRole('heading', { level: 1, name: ada.name })).toBeVisible()
  await expect(visitor).toHaveTitle('Ada Lovelace · Tech Summit · Venuta')
  await expect(main(visitor).getByText('Mathematician · Analytical Engines')).toBeVisible()
  await expect(main(visitor).getByText(ada.bio)).toBeVisible()
  await expect(visitor.getByRole('heading', { name: 'Other events by Acme' })).toBeVisible()
  await expect(speakers(visitor)).toHaveText([/^Tech Summit 2098May 20, 2099/])
  await shot('speaker-page')

  await main(visitor).getByRole('link', { name: 'Tech Summit 2098' }).click()
  await expect(visitor).toHaveURL(`/events/${earlier}`)
  await expect(visitor.getByRole('heading', { level: 1, name: 'Tech Summit 2098' })).toBeVisible()
  await visitor.context().close()
})

test('a visitor opens the shared page of a Speaker with no other Events, under the Event as it is named now', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const name = 'H'.repeat(120)
  const speaker = { name, headline: 'g'.repeat(160), bio: `First line.\n${'b'.repeat(300)}` }
  const { id, version } = await addSpeaker(owner, org, slug, speaker)
  const target = { orgSlug: org.slug, code: shortCodeOf(slug), speakerId: id, version }
  await owner.upload('event/setSpeakerPhoto', target, redPng)
  await renameEvent(owner, org, slug, 'Tech Summit Athens')
  await endEvent(slug)
  const shot = screenshots(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await gotoHydrated(page, `/events/${slug}/speakers/${id}`)
  await expect(page).toHaveURL(new RegExp(`/events/tech-summit-athens-[^/]+/speakers/${id}$`))
  await expect(main(page).locator('[data-slot=avatar] img')).toBeVisible()
  await expect(main(page).getByRole('heading')).toHaveText([name])
  await fitsViewport(page)
  await shot('no-other-events-on-a-phone')
  await main(page).getByRole('link', { name: 'Tech Summit Athens' }).click()
  await expect(page.getByText('Ended', { exact: true })).toBeVisible()
  await main(page).getByRole('link', { name }).click()
  await expect(main(page).getByRole('heading')).toHaveText([name])

  expect((await request.get(`/events/${slug}/speakers/no-such-speaker`)).status()).toBe(404)
})

test('an owner whose Speaker changed elsewhere reloads and then saves or removes them', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { id: speakerId } = await addSpeaker(owner, org, slug, ada)
  await addSpeaker(owner, org, slug, { name: 'Grace Hopper' })
  const changeElsewhere = (version: number, name: string) =>
    owner.rpc('event/updateSpeaker', { ...event, speakerId, version, speaker: { ...ada, name } })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const confirm = page.getByRole('alertdialog')
  const changed = 'This Speaker changed since you opened it. Reload to see the latest version.'

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  await changeElsewhere(0, 'Ada King')
  await dialog.getByLabel('Headline').fill('Countess')
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(dialog.getByRole('alert')).toContainText(changed)
  await expect(dialog.getByLabel('Headline')).toHaveValue('Countess')
  await shot('edit-refused')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(dialog.getByLabel('Name')).toHaveValue('Ada King')
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await dialog.getByLabel('Headline').fill('Countess')
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(speakers(page).first()).toContainText('Countess')

  await remove(page, 'Ada King').click()
  await changeElsewhere(2, 'Ada Byron')
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(confirm.getByRole('alert')).toContainText(changed)
  await confirm.getByRole('button', { name: 'Reload' }).click()
  await expect(confirm).toHaveAccessibleName('Remove Ada Byron?')
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(speakers(page)).toHaveText([/Grace Hopper/])
})

test('a refetch under an open dialog neither removes an unseen edit nor drops what is typed', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { id: speakerId } = await addSpeaker(owner, org, slug, ada)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const confirm = page.getByRole('alertdialog')
  const changed = 'This Speaker changed since you opened it.'
  /** Comes back to the tab once the list is stale, which refetches it. */
  const refocus = async () => {
    await page.clock.fastForward(31_000)
    const refetched = page.waitForResponse('**/api/rpc/event/speakers*')
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')))
    await (await refetched).finished()
  }

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await remove(page, ada.name).click()
  const speaker = { ...ada, headline: 'Countess', bio: 'Rewritten elsewhere.' }
  await owner.rpc('event/updateSpeaker', { ...event, speakerId, version: 0, speaker })
  await refocus()
  await expect(page.getByText('Countess')).toBeAttached()
  await confirm.getByRole('button', { name: 'Remove' }).click()
  await expect(confirm.getByRole('alert')).toContainText(changed)
  await shot('remove-refused')
  await confirm.getByRole('button', { name: 'Keep them' }).click()

  await page.getByRole('button', { name: `Edit ${ada.name}` }).click()
  await dialog.getByLabel('Bio').fill('A long draft.')
  await addSpeaker(owner, org, slug, { name: 'Grace Hopper' })
  await owner.rpc('event/removeSpeaker', { ...event, speakerId, version: 1 })
  await refocus()
  await expect(page.getByText('Grace Hopper')).toBeAttached()
  await expect(dialog.getByLabel('Bio')).toHaveValue('A long draft.')
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(dialog.getByRole('alert')).toContainText(changed)
  await expect(dialog.getByLabel('Bio')).toHaveValue('A long draft.')
  await shot('draft-kept')
  await dialog.getByRole('button', { name: 'Reload' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(speakers(page)).toHaveText([/Grace Hopper/])
})

test('an owner picks a Speaker from an earlier Event by name, or adds a new one of that name', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const earlier = await createEvent(owner, org, { title: 'Tech Summit 2098' })
  const { id: speakerId, version } = await addSpeaker(owner, org, earlier, ada)
  const target = { orgSlug: org.slug, code: shortCodeOf(earlier), speakerId, version }
  await owner.upload('event/setSpeakerPhoto', target, redPng)
  const adam = await addSpeaker(owner, org, earlier, { name: 'Adam Smith' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addSpeaker(owner, org, slug, { name: 'Grace Hopper' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const matches = dialog.getByRole('listitem')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await dialog.getByLabel('Name').fill('ada')
  await expect(matches).toHaveText([/Ada Lovelace.*Mathematician/, /Adam Smith/])
  await expect(matches.first().locator('img')).toBeVisible()
  await settled(dialog)
  await shot('matches')

  await matches.getByRole('button', { name: /Ada Lovelace/ }).click()
  await expect(dialog).toHaveCount(0)
  await expect(speakers(page)).toHaveText([/Grace Hopper/, /Ada Lovelace.*Mathematician/])
  await expect(speakers(page).last().locator('img')).toBeVisible()
  await shot('picked')
  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  await expect(dialog.getByLabel('Bio')).toHaveValue(ada.bio)
  await dialog.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await dialog.getByLabel('Name').fill('Adam Smith')
  await expect(matches).toHaveText([/Adam Smith/])
  await dialog.getByLabel('Headline').fill('Another Adam')
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(speakers(page)).toHaveText([/Grace Hopper/, /Ada Lovelace/, /Another Adam/])

  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await dialog.getByLabel('Name').fill('Adam')
  await expect(matches).toHaveText([/Adam Smith/])
  const event = { orgSlug: org.slug, code: shortCodeOf(slug) }
  await owner.rpc('event/copySpeaker', { ...event, speakerId: adam.id })
  await matches.getByRole('button').click()
  await expect(dialog.getByRole('alert')).toContainText('This Speaker is already on this Event.')
  await expect(matches).toHaveCount(0)
  await shot('already-added')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(speakers(page)).toHaveCount(4)
})

test('an owner loads the matches past the first page without saving the form', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const earlier = await createEvent(owner, org, { title: 'Tech Summit 2098' })
  const numbers = Array.from({ length: 21 }, (_, index) => String(index + 1).padStart(2, '0'))
  await Promise.all(numbers.map((n) => addSpeaker(owner, org, earlier, { name: `Ada ${n}` })))
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const matches = dialog.getByRole('listitem')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await dialog.getByLabel('Name').fill('ada')
  await expect(matches).toHaveCount(20)
  await settled(dialog)
  await shot('first-page')
  await dialog.getByRole('button', { name: 'Load more' }).click()
  await expect(matches).toHaveCount(21)
  await matches.getByRole('button', { name: 'Ada 21' }).click()
  await expect(speakers(page)).toHaveText([/Ada 21/])
})

test('staff see the Speakers with their bio but cannot change them', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addSpeaker(owner, org, slug, ada)
  await addMember(owner, org, await signInPage(page, 'Sam Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(speakers(page)).toContainText(ada.bio)
  await expect(main(page).getByRole('button')).toHaveCount(0)
  await shot('read-only')
})

test('an owner cannot change the Speakers of a Cancelled Event', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await addSpeaker(owner, org, slug, ada)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  await cancelEvent(owner, org, slug)
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Save Speaker' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await shot('edit-refused-as-cancelled')

  await page.reload()
  await expect(speakers(page)).toContainText(ada.name)
  await expect(main(page).getByRole('button')).toHaveCount(0)
})
