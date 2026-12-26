import type { Page } from '@playwright/test'
import { redPng } from '@venuta/core/testing'
import {
  addMember,
  cancelTicket,
  createEvent,
  createOrg,
  endEvent,
  publishEvent,
  register,
  renameEvent,
  signedInPerson,
  signInPage,
} from './arrange'
import { fillEventTimes } from './event-times'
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
  placeOf,
  quadrants,
  red,
  removeOf,
  savedImage,
  withoutWebp,
  yellow,
} from './image-picker'
import { layoutShots } from './layout'
import { gotoHydrated, holdRequest } from './session'
import { screenshots } from './shots'

const coverGroup = (page: Page) => pickerOf(page, 'Cover')
const preview = (page: Page) => coverGroup(page).locator('img')
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** What covers the image on hover or focus. */
const replaceHint = (page: Page) => coverGroup(page).getByText('Replace').last()

async function applyCover(page: Page, action: 'Add' | 'Replace', buffer: Buffer) {
  await pick(coverGroup(page), action, 'cover.png', buffer)
  const saved = page.waitForResponse('**/api/rpc/event/setImage')
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await saved
  await expect(cropper(page)).toHaveCount(0)
}

/** Waits for the images on the page to be drawn, for a still that shows them. */
async function imagesDrawn(page: Page) {
  await expect
    .poll(() =>
      page
        .locator('main img')
        .evaluateAll((images) =>
          images.every((image) => image instanceof HTMLImageElement && image.naturalWidth > 0),
        ),
    )
    .toBe(true)
}

test('an owner creates an Event in two steps, and its cover colours the public page', async ({
  page,
  browser,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await owner.upload('org/setLogo', { orgSlug: org.slug }, redPng)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events`)
  await page.getByRole('link', { name: 'New Event' }).click()
  await page.getByLabel('Title').fill('Tech Summit')
  await fillEventTimes(page, { starts: '2099-05-20T09:00', ends: '2099-05-20T17:00' })
  await page.getByLabel('Venue').fill('Megaron')
  await page.getByLabel('Address').fill('Vasilissis Sofias, Athens')
  await shot('details')
  await button(page, 'Next').click()

  await expect(page).toHaveURL(/\/events\/tech-summit-[a-z2-9]{8}\/media$/)
  await expect(page.getByRole('heading', { name: 'Media' })).toBeVisible()
  await expect(button(page, 'Skip')).toBeVisible()
  await expect(button(page, 'Done')).toBeVisible()
  for (const name of ['Cover', 'Banner']) {
    const only = pickerOf(page, name).getByRole('button')
    await expect(only).toHaveAccessibleName(`Add image: ${name}`)
    await expect(only).toHaveAccessibleDescription('JPEG, PNG or WebP, up to 5 MB')
    await expect(only).toContainText('Add image')
  }
  await shot('media-empty')

  // Not back to the filled-in form, whose Next would create a second Event.
  await page.goBack()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}/events$`))
  await page.goForward()
  await expect(button(page, 'Skip')).toBeVisible()

  await pick(coverGroup(page), 'Add', 'cover.png', await quadrants(page))
  await expect(cropper(page)).toContainText('100%')
  const fixed = await boxOf(frame(page))
  expect(fixed.width / fixed.height).toBeCloseTo(16 / 9, 1)
  // The open crop keeps the rest of the page, Skip and Done included, out of reach.
  await expect(button(page, 'Skip')).toHaveCount(0)
  await expect(button(page, 'Done')).toHaveCount(0)
  await shot('crop')
  await cropper(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(button(page, 'Skip')).toBeVisible()
  await expect(preview(page)).toHaveCount(0)

  await applyCover(page, 'Add', await quadrants(page))
  await expect(preview(page)).toBeVisible()
  await expect(button(page, 'Skip')).toHaveCount(0)
  const saved = await savedImage(preview(page))
  expect(saved).toMatchObject({ type: 'image/webp', width: 1920, height: 1080 })
  expectColors(saved.corners, [red, green, blue, yellow])
  await imagesDrawn(page)
  await shot('media-cover')

  await expect(coverGroup(page).getByRole('button')).toHaveCount(2)
  await expect(replaceHint(page)).toHaveCSS('opacity', '0')
  await placeOf(coverGroup(page), 'Replace').hover()
  await expect(replaceHint(page)).toHaveCSS('opacity', '1')
  await shot('cover-hovered')

  await removeOf(coverGroup(page)).click()
  await expect(button(page, 'Skip')).toBeVisible()
  await expect(preview(page)).toHaveCount(0)
  await shot('media-removed')

  await applyCover(page, 'Add', await quadrants(page))
  await expect(button(page, 'Skip')).toHaveCount(0)
  await button(page, 'Done').click()
  await expect(page).toHaveURL(/\/events\/tech-summit-[a-z2-9]{8}$/)
  await button(page, 'Publish').click()
  await expect(page.getByText('Published', { exact: true })).toBeVisible()
  await shot('event-page')

  const publicPath = await page
    .getByRole('link', { name: 'View public page', exact: true })
    .getAttribute('href')
  const visitor = await (await browser.newContext()).newPage()
  await gotoHydrated(visitor, new URL(publicPath ?? '', page.url()).href)
  await expect(visitor.locator('[data-slot=cover-glow]')).toBeVisible()
  await expect(visitor.locator('[data-slot=event-cover]')).toHaveCount(0)
  await expect(visitor.getByRole('main').locator('[data-slot=org-logo]')).toBeVisible()
  await visitor.context().close()

  await page.emulateMedia({ colorScheme: null })
  await gotoHydrated(page, publicPath ?? '')
  await imagesDrawn(page)
  await layoutShots(page, shot, 'public-page')
})

test('an owner skips the cover and comes back to Media later', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)
  await button(page, 'Skip').click()
  await expect(page).toHaveURL(new RegExp(`/events/${slug}$`))
  await expect(page.getByRole('heading', { name: 'Tech Summit' })).toBeVisible()
  await shot('skipped')

  await page.getByRole('link', { name: 'Event', exact: true }).click()
  await page.getByRole('link', { name: 'Media' }).click()
  await expect(button(page, 'Done')).toBeVisible()
  await layoutShots(page, shot, 'media')
})

test('the focus is on the image after cropping, cancelling and removing', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  const upload = placeOf(coverGroup(page), 'Add')
  const replace = placeOf(coverGroup(page), 'Replace')
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)

  await pick(coverGroup(page), 'Add', 'cover.png', await quadrants(page))
  await cropper(page).getByRole('button', { name: 'Cancel' }).press('Enter')
  await expect(cropper(page)).toHaveCount(0)
  await expect(upload).toBeFocused()
  await shot('focus-after-cancel')

  await pick(coverGroup(page), 'Add', 'cover.png', await quadrants(page))
  await expect(cropper(page)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(cropper(page)).toHaveCount(0)
  await expect(upload).toBeFocused()

  await pick(coverGroup(page), 'Add', 'cover.png', await quadrants(page))
  const apply = cropper(page).getByRole('button', { name: 'Apply' })
  // Unlike a click, press doesn't wait for the button to be enabled.
  await expect(apply).toBeEnabled()
  await apply.press('Enter')
  await expect(preview(page)).toBeVisible()
  await expect(replace).toBeFocused()
  await imagesDrawn(page)
  await expect(replaceHint(page)).toHaveCSS('opacity', '1')
  await shot('focus-after-apply')

  await page.keyboard.press('Tab')
  await expect(removeOf(coverGroup(page))).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(preview(page)).toHaveCount(0)
  await expect(upload).toBeFocused()
  await shot('focus-after-removal')
})

test.describe('on a touch screen', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test('the cover and the banner say Replace, and their ✕ removes them', async ({ page }) => {
    const owner = await signInPage(page, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const slug = await createEvent(owner, org, { title: 'Tech Summit' })
    const shot = screenshots(page)
    await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)

    for (const name of ['Cover', 'Banner']) {
      const picker = pickerOf(page, name)
      await expect(picker.getByText('Replace')).toHaveCount(0)
      await pick(picker, 'Add', 'image.png', await quadrants(page))
      await cropper(page).getByRole('button', { name: 'Apply' }).tap()
      await expect(cropper(page)).toHaveCount(0)
      await expect(picker.locator('img')).toBeVisible()
      await expect(picker.getByText('Replace').first()).toBeVisible()
      await expect(removeOf(picker)).toBeVisible()
    }
    await imagesDrawn(page)
    await shot('replace-labels')

    for (const name of ['Cover', 'Banner']) {
      const picker = pickerOf(page, name)
      await removeOf(picker).tap()
      await expect(picker.locator('img')).toHaveCount(0)
      await expect(placeOf(picker, 'Add')).toBeVisible()
    }
    await shot('removed')
  })
})

test('an admin changes the cover and then saves other fields without a conflict', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  const shot = screenshots(page)
  const save = button(page, 'Save')

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await page.getByLabel('Description').fill('Talks and workshops.')
  await page.getByRole('link', { name: 'Media' }).click()
  const releaseUpload = await holdRequest(page, '**/api/rpc/event/setImage')
  await pick(coverGroup(page), 'Add', 'cover.png', await quadrants(page))
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await expect(cropper(page).getByRole('button', { name: 'Uploading…' })).toBeVisible()
  await expect(cropper(page).getByRole('button', { name: 'Close' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(cropper(page)).toBeVisible()
  await shot('uploading')
  releaseUpload()
  await expect(cropper(page)).toHaveCount(0)
  await expect(preview(page)).toBeVisible()

  await page.getByRole('link', { name: 'Details' }).click()
  await expect(page.getByLabel('Description')).toHaveValue('Talks and workshops.')
  await save.click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await shot('saved-after-upload')

  await page.getByRole('link', { name: 'Media' }).click()
  await expect(preview(page)).toBeVisible()

  const releaseRemoval = await holdRequest(page, '**/api/rpc/event/setImage')
  await removeOf(coverGroup(page)).click()
  await expect(button(page, 'Removing image: Cover')).toBeDisabled()
  await expect(placeOf(coverGroup(page), 'Replace')).toBeDisabled()
  await expect(placeOf(pickerOf(page, 'Banner'), 'Add')).toBeDisabled()
  await shot('removing')
  await page.getByRole('link', { name: 'Details' }).click()
  await expect(save).toBeDisabled()
  releaseRemoval()
  await expect(save).toBeEnabled()
  await page.getByLabel('Title').fill('Tech Summit 2027')
  await save.click()
  await expect(page.getByRole('heading', { name: 'Tech Summit 2027' })).toBeVisible()
  await shot('saved-after-removal')
  await page.getByRole('link', { name: 'Media' }).click()
  await expect(button(page, 'Skip')).toBeVisible()
  await expect(preview(page)).toHaveCount(0)
})

test('a cover from an outdated copy is refused, and Reload lets it through', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)
  await renameEvent(owner, org, slug, 'Tech Summit by Olive')
  await pick(coverGroup(page), 'Add', 'cover.png', await quadrants(page))
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await expect(cropper(page).getByRole('alert')).toContainText(
    'This Event changed since you opened it. Reload to see the latest version.',
  )
  await shot('conflict')

  await cropper(page).getByRole('button', { name: 'Reload' }).click()
  await expect(cropper(page)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Tech Summit by Olive' })).toBeVisible()
  await applyCover(page, 'Add', await quadrants(page))
  await expect(preview(page)).toBeVisible()
})

test('staff see the cover and the banner but cannot change them', async ({ page, request }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)
  await applyCover(page, 'Add', await quadrants(page))
  await expect(preview(page)).toBeVisible()
  await pick(pickerOf(page, 'Banner'), 'Add', 'banner.png', await quadrants(page))
  await cropper(page).getByRole('button', { name: 'Apply' }).click()
  await expect(page.getByRole('img', { name: 'Banner of Tech Summit' })).toBeVisible()
  const staff = await signedInPerson(request, 'Stacy Staff')
  await addMember(owner, org, staff, 'staff')
  await page.context().clearCookies()
  await page.context().addCookies((await request.storageState()).cookies)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)
  await expect(page.getByText('Only owners and admins can change this Event.')).toBeVisible()
  await expect(page.locator('main [data-slot=event-cover]')).toBeVisible()
  await expect(page.getByRole('img', { name: 'Banner of Tech Summit' })).toBeVisible()
  await expect(coverGroup(page)).toHaveCount(0)
  await expect(pickerOf(page, 'Banner')).toHaveCount(0)
  await expect(button(page, 'Done')).toHaveCount(0)
  await expect(button(page, 'Skip')).toHaveCount(0)
  await imagesDrawn(page)
  await shot('read-only')
})

test('an attendee sees covers beside the titles of their other past Events', async ({
  page,
  request,
}) => {
  const attendee = await signInPage(page, 'Ada Attendee')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const covered = await createEvent(owner, org, { title: 'Tech Summit' })
  const plain = await createEvent(owner, org, { title: 'Design Assembly' })
  const organizer = await (await page.context().browser()?.newContext())?.newPage()
  if (!organizer) throw new Error('No browser')
  await organizer.context().addCookies((await request.storageState()).cookies)
  await gotoHydrated(
    organizer,
    new URL(
      `/orgs/${org.slug}/events/${covered}/media`,
      test.info().project.use.baseURL ?? 'http://localhost:3000',
    ).href,
  )
  await applyCover(organizer, 'Add', await quadrants(organizer))
  await expect(preview(organizer)).toBeVisible()
  await organizer.context().close()
  for (const slug of [covered, plain]) {
    await publishEvent(owner, org, slug)
    await register(attendee, slug)
    await cancelTicket(attendee, slug)
    await endEvent(slug)
  }
  const shot = screenshots(page)

  await gotoHydrated(page, '/my-tickets?tab=past')
  const card = (title: string) => page.getByRole('listitem').filter({ hasText: title })
  await expect(card('Tech Summit').locator('img')).toBeVisible()
  await expect(card('Design Assembly')).toBeVisible()
  await expect(card('Design Assembly').locator('img')).toHaveCount(0)
  await imagesDrawn(page)
  await layoutShots(page, shot, 'past-events')
})

test('a browser that cannot encode WebP uploads a detailed cover as a JPEG', async ({ page }) => {
  await withoutWebp(page)
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  const shot = screenshots(page)
  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/media`)

  await applyCover(page, 'Add', await quadrants(page))

  await expect(preview(page)).toBeVisible()
  expect(await savedImage(preview(page))).toMatchObject({
    type: 'image/jpeg',
    width: 1920,
    height: 1080,
  })
  await imagesDrawn(page)
  await shot('uploaded')
})
