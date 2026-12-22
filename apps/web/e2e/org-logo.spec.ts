import type { Page } from '@playwright/test'
import { redPng } from '@venuta/core/testing'
import {
  addMember,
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
import { layoutShots } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const orgLogo = '[data-slot=org-logo]'
const logoPicker = (page: Page) => pickerOf(page, 'Logo')
const preview = (page: Page) => logoPicker(page).locator(orgLogo)
const headerLogo = (page: Page) => page.getByRole('banner').locator(orgLogo)
const apply = (page: Page) => cropper(page).getByRole('button', { name: 'Apply' }).click()

test('an owner crops, replaces and removes the Org logo', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme Events' })
  const event = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, event)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await expect(logoPicker(page).getByRole('button', { name: 'Upload' })).toBeVisible()
  await expect(logoPicker(page).getByRole('button', { name: 'Remove' })).toHaveCount(0)
  await expect(page.locator(orgLogo)).toHaveCount(0)
  await shot('no-logo')
  await page.getByLabel('Name').fill('Not saved yet')

  await pick(logoPicker(page), 'Upload', 'logo.png', await quadrants(page))
  await expect(cropper(page)).toContainText('100%')
  const { width, height } = await boxOf(frame(page))
  expect(width).toBeCloseTo(height, 0)
  await expect(frame(page)).toHaveCSS('border-radius', '0px')
  await shot('crop')

  await apply(page)
  await expect(cropper(page)).toHaveCount(0)
  await expect(preview(page)).toBeVisible()
  await expect(headerLogo(page)).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveValue('Not saved yet')
  const saved = await savedImage(preview(page))
  expect(saved).toMatchObject({ type: 'image/webp', width: 1024, height: 1024 })
  expectColors(saved.corners, [red, green, blue, yellow])
  await shot('saved')

  const first = (await preview(page).getAttribute('src')) ?? ''
  await gotoHydrated(page, `/events/${event}`)
  const hosted = page.getByRole('main').locator(orgLogo)
  await expect(hosted).toHaveAttribute('src', first)
  await hosted.scrollIntoViewIfNeeded()
  await shot('public-event')

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await expect(headerLogo(page)).toHaveAttribute('src', first)
  await shot('org-page')

  await page.getByRole('link', { name: 'Settings' }).click()
  const other = await quadrants(page, [yellow, blue, green, red])
  await pick(logoPicker(page), 'Replace', 'other.png', other)
  await cropper(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(cropper(page)).toHaveCount(0)
  await expect(preview(page)).toHaveAttribute('src', first)
  await shot('replacement-cancelled')

  await pick(logoPicker(page), 'Replace', 'other.png', other)
  await apply(page)
  await expect(preview(page)).not.toHaveAttribute('src', first)
  await expect(preview(page)).toBeVisible()
  expect((await page.request.get(first)).ok()).toBe(false)
  await shot('replaced')

  await logoPicker(page).getByRole('button', { name: 'Remove' }).click()
  await expect(preview(page)).toHaveCount(0)
  await expect(headerLogo(page)).toHaveCount(0)
  await expect(logoPicker(page).getByRole('button', { name: 'Upload' })).toBeVisible()
  await shot('removed')
})

test('an admin uploads the Org logo, and settings fit desktop and mobile', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await pick(logoPicker(page), 'Upload', 'logo.png', await quadrants(page))
  await apply(page)
  await expect(cropper(page)).toHaveCount(0)
  await expect(preview(page)).toBeVisible()
  await layoutShots(page, shot, 'saved')
})

test('staff see the Org logo without the picker', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await owner.upload('org/setLogo', { orgSlug: org.slug }, redPng)
  await addMember(owner, org, await signInPage(page, 'Stacy Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await expect(page.getByRole('heading', { name: 'Logo' })).toBeVisible()
  await expect(page.getByRole('main').locator(orgLogo)).toBeVisible()
  await expect(logoPicker(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^(Upload|Replace|Remove)$/ })).toHaveCount(0)
  await shot('logo-for-staff')
})
