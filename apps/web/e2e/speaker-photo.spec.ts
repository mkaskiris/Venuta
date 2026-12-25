import type { Page } from '@playwright/test'
import { shortCodeOf } from '@venuta/core/rules'
import { redPng } from '@venuta/core/testing'
import {
  addSpeaker,
  createEvent,
  createOrg,
  publishEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import {
  blue,
  boxOf,
  cropper,
  expectColors,
  frame,
  green,
  pick,
  pickerOf,
  quadrants,
  red,
  savedImage,
  yellow,
} from './image-picker'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const editing = (page: Page) => page.getByRole('dialog', { name: /^Edit / })
const picker = (page: Page) => pickerOf(page, 'Photo')
const preview = (page: Page) => picker(page).locator('[data-slot=avatar] img')
const row = (page: Page, name: string) =>
  page.getByRole('main').getByRole('listitem').filter({ hasText: name })
const photoIn = (page: Page, name: string) => row(page, name).locator('[data-slot=avatar] img')
const apply = (page: Page) => cropper(page).getByRole('button', { name: 'Apply' })

test("an owner adds, replaces and removes a Speaker's photo beside unsaved text", async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await expect(page.getByText('You can add a photo once the Speaker is saved.')).toBeVisible()
  await page.getByLabel('Name').fill('Ada Lovelace')
  await page.getByRole('button', { name: 'Save Speaker' }).click()
  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  await expect(picker(page)).toContainText('AL')
  await expect(picker(page).getByRole('button', { name: 'Remove' })).toHaveCount(0)
  // Fully faded in, so the still shows it whole.
  await editing(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await shot('initials')

  await editing(page).getByLabel('Headline').fill('Mathematician')
  await pick(picker(page), 'Upload', 'ada.png', await quadrants(page))
  await expect(cropper(page)).toContainText('100%')
  const square = await boxOf(frame(page))
  expect(square.width).toBeCloseTo(square.height, 0)
  await shot('crop')
  await page.keyboard.press('Escape')
  await expect(cropper(page)).toHaveCount(0)
  await expect(picker(page).getByRole('button', { name: 'Upload' })).toBeFocused()

  await pick(picker(page), 'Upload', 'ada.png', await quadrants(page))
  await apply(page).click()
  await expect(cropper(page)).toHaveCount(0)
  await expect(preview(page)).toBeVisible()
  await expect(picker(page).getByRole('button', { name: 'Replace' })).toBeFocused()
  const saved = await savedImage(preview(page))
  expect(saved).toMatchObject({ type: 'image/webp', width: 1024, height: 1024 })
  expectColors(saved.corners, [red, green, blue, yellow])
  await expect(editing(page).getByLabel('Headline')).toHaveValue('Mathematician')
  await shot('photo-added')

  await editing(page).getByRole('button', { name: 'Save Speaker' }).click()
  await expect(editing(page)).toHaveCount(0)
  await expect(row(page, 'Ada Lovelace')).toContainText('Mathematician')
  await expect(photoIn(page, 'Ada Lovelace')).toBeVisible()
  await shot('listed')

  const toPreview = page.getByRole('link', { name: 'Preview', exact: true })
  await toPreview.click()
  // The workspace lists the photo too, so first wait to have left it.
  await expect(toPreview).toHaveCount(0)
  await expect(photoIn(page, 'Ada Lovelace')).toBeVisible()
  await row(page, 'Ada Lovelace').scrollIntoViewIfNeeded()
  await shot('preview')
  await page.goBack()

  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  const first = (await preview(page).getAttribute('src')) ?? ''
  const other = await quadrants(page, [yellow, blue, green, red])
  await pick(picker(page), 'Replace', 'other.png', other)
  await apply(page).click()
  await expect(preview(page)).not.toHaveAttribute('src', first)
  expectColors((await savedImage(preview(page))).corners, [yellow, blue, green, red])
  expect((await page.request.get(first)).ok()).toBe(false)

  await picker(page).getByRole('button', { name: 'Remove' }).click()
  await expect(preview(page)).toHaveCount(0)
  await expect(picker(page)).toContainText('AL')
  await expect(picker(page).getByRole('button', { name: 'Upload' })).toBeVisible()
  await shot('photo-removed')
})

test("a visitor sees each Speaker's photo, or their initials", async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  const ada = await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  await addSpeaker(owner, org, slug, { name: 'Grace Hopper' })
  await owner.upload(
    'event/setSpeakerPhoto',
    { orgSlug: org.slug, code: shortCodeOf(slug), speakerId: ada.id, version: ada.version },
    redPng,
  )
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)
  await expect(photoIn(page, 'Ada Lovelace')).toBeVisible()
  await expect(photoIn(page, 'Grace Hopper')).toHaveCount(0)
  await expect(row(page, 'Grace Hopper')).toContainText('GH')
  await row(page, 'Grace Hopper').scrollIntoViewIfNeeded()
  await shot('public')
})

test('a photo is refused when the Speaker changed elsewhere, until the owner reloads', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const { id: speakerId } = await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  const target = { orgSlug: org.slug, code: shortCodeOf(slug), speakerId }
  const changeElsewhere = (version: number, name: string) =>
    owner.rpc('event/updateSpeaker', { ...target, version, speaker: { name } })
  const changed = 'This Speaker changed since you opened it. Reload to see the latest version.'
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/speakers`)
  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  await changeElsewhere(0, 'Ada King')
  await pick(picker(page), 'Upload', 'ada.png', await quadrants(page))
  await apply(page).click()
  await expect(cropper(page).getByRole('alert')).toContainText(changed)
  await shot('photo-refused')
  await cropper(page).getByRole('button', { name: 'Reload' }).click()
  await expect(cropper(page)).toHaveCount(0)
  await expect(editing(page).getByLabel('Name')).toHaveValue('Ada King')

  await pick(picker(page), 'Upload', 'ada.png', await quadrants(page))
  await apply(page).click()
  await expect(preview(page)).toBeVisible()

  await changeElsewhere(2, 'Ada Byron')
  await picker(page).getByRole('button', { name: 'Remove' }).click()
  await expect(editing(page).getByRole('alert')).toContainText(changed)
  await editing(page).getByRole('button', { name: 'Reload' }).click()
  await expect(editing(page).getByLabel('Name')).toHaveValue('Ada Byron')
  await expect(editing(page).getByRole('alert')).toHaveCount(0)
  await expect(preview(page)).toBeVisible()
})
