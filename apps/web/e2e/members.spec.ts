import type { Page } from '@playwright/test'
import {
  addMember,
  changeRole,
  createOrg,
  invite,
  newEmail,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { layoutShots, settled } from './layout'
import { choose, menuOf } from './menu'
import { gotoHydrated, holdRequest } from './session'
import { screenshots } from './shots'

function memberRow(page: Page, email: string) {
  return page.getByRole('listitem').filter({ hasText: email })
}

test("an owner changes a Member's role and removes them", async ({ page, request }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const staff = await signedInPerson(request, 'Stacy Staff')
  await addMember(owner, org, staff, 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  const role = page.getByLabel('Role of Stacy Staff')
  await expect(role).toHaveValue('staff')
  await expect(memberRow(page, owner.email).getByText('owner', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Role of Olive Owner')).toHaveCount(0)
  await expect(menuOf(page, 'Olive Owner')).toHaveCount(0)
  await shot('members-list')

  await role.selectOption('admin')
  await expect(role).toHaveValue('admin')
  await page.reload()
  await expect(page.getByLabel('Role of Stacy Staff')).toHaveValue('admin')
  await shot('role-changed')

  await menuOf(page, 'Stacy Staff').focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('menuitem', { name: 'Remove' })).toBeFocused()
  await settled(page)
  await shot('remove-in-menu')
  await page.keyboard.press('Enter')
  await expect(memberRow(page, staff.email)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Current members' })).toBeFocused()
  await shot('member-removed')
})

test('an owner is told when the Member they remove has already left', async ({ page, request }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const staff = await signedInPerson(request, 'Stacy Staff')
  await addMember(owner, org, staff, 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  await expect(menuOf(page, 'Stacy Staff')).toBeVisible()
  await staff.post('/organization/leave', { organizationId: org.id })
  await choose(page, 'Stacy Staff', 'Remove')
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await expect(memberRow(page, staff.email)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Current members' })).toBeFocused()
  await shot('already-left')
})

test("an admin manages staff but can't change the owner", async ({ page, request, browser }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  // Its own browser context: a second sign-in on `request` would replace the owner's cookies.
  await addMember(owner, org, await signInPage(await browser.newPage(), 'Stacy Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  await expect(memberRow(page, owner.email).getByText('owner', { exact: true })).toBeVisible()
  await expect(page.getByLabel('Role of Olive Owner')).toHaveCount(0)
  await expect(menuOf(page, 'Olive Owner')).toHaveCount(0)
  await expect(menuOf(page, 'Stacy Staff')).toBeVisible()
  const staffRole = page.getByLabel('Role of Stacy Staff')
  await expect(staffRole.getByRole('option')).toHaveText(['admin', 'staff'])
  await expect(page.getByLabel('Role of Adam Admin')).toHaveCount(0)
  await expect(menuOf(page, 'Adam Admin')).toHaveCount(0)
  await shot('admin-view')

  await staffRole.selectOption('admin')
  await expect(staffRole).toHaveValue('admin')
  await shot('staff-promoted')
})

for (const change of ['changing a role', 'removing someone'] as const) {
  test(`an admin demoted while on Members is refused ${change} without a wait`, async ({
    page,
    request,
    browser,
  }) => {
    const owner = await signedInPerson(request, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const admin = await signInPage(page, 'Adam Admin')
    await addMember(owner, org, admin, 'admin')
    await addMember(owner, org, await signInPage(await browser.newPage(), 'Stacy Staff'), 'staff')
    const shot = screenshots(page)

    await gotoHydrated(page, `/orgs/${org.slug}/members`)
    const role = page.getByLabel('Role of Stacy Staff')
    await expect(role).toHaveValue('staff')
    await changeRole(owner, org, admin, 'staff')
    await shot('before-refusal')

    const reads: string[] = []
    page.on('request', (sent) => {
      if (sent.url().includes('/api/rpc/member/listOfOrg')) reads.push(sent.url())
    })
    if (change === 'changing a role') await role.selectOption('admin')
    else await choose(page, 'Stacy Staff', 'Remove')
    await expect(page.getByText("You aren't allowed to change this member.")).toBeVisible()
    await expect(role).toBeEnabled()
    expect(reads).toHaveLength(1)
    await shot('refused')
  })
}

test('an owner keeps their place by keyboard while changing a role, also when it fails', async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, await signedInPerson(request, 'Stacy Staff'), 'staff')
  const shot = screenshots(page)
  const url = '**/api/auth/organization/update-member-role'
  const changes: string[] = []
  page.on('request', (sent) => {
    if (sent.url().endsWith('/update-member-role')) changes.push(sent.postDataJSON().role)
  })

  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  const role = page.getByLabel('Role of Stacy Staff')
  await expect(role).toHaveValue('staff')
  await role.focus()

  await page.route(url, (route) => route.fulfill({ status: 500 }), { times: 1 })
  const fail = await holdRequest(page, url)
  await page.keyboard.press('ArrowUp')
  await expect(role).toBeDisabled()
  await page.keyboard.press('ArrowUp')
  await shot('role-saving')
  fail()
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await expect(role).toBeEnabled()
  await expect(role).toBeFocused()
  await expect(role).toHaveValue('staff')
  expect(changes).toEqual(['admin'])
  await shot('role-change-failed')

  const save = await holdRequest(page, url)
  await page.keyboard.press('ArrowUp')
  await expect(role).toBeDisabled()
  await page.keyboard.press('ArrowUp')
  save()
  await expect(role).toHaveValue('admin')
  await expect(role).toBeEnabled()
  await expect(role).toBeFocused()
  expect(changes).toEqual(['admin', 'admin'])
  await shot('role-changed')
})

test('an owner keeps their place by keyboard while revoking invitations, also when it fails', async ({
  page,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const [first, last] = [newEmail(), newEmail()]
  await invite(owner, org, first, 'staff')
  await invite(owner, org, last, 'staff')
  const shot = screenshots(page)
  const url = '**/api/auth/organization/cancel-invitation'
  let revokes = 0
  page.on('request', (sent) => {
    if (sent.url().endsWith('/cancel-invitation')) revokes += 1
  })
  const revokeOf = (email: string) =>
    page.getByRole('button', { name: `Revoke the invitation for ${email}` })
  const heading = page.getByRole('heading', { name: 'Pending invitations' })

  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  await expect(revokeOf(last)).toBeVisible()
  await revokeOf(first).focus()
  const revoke = await holdRequest(page, url)
  await page.keyboard.press('Enter')
  await expect(revokeOf(first)).toBeDisabled()
  await page.keyboard.press('Enter')
  await shot('revoking')
  revoke()
  await expect(revokeOf(first)).toHaveCount(0)
  await expect(heading).toBeFocused()
  expect(revokes).toBe(1)
  await shot('revoked')

  await page.keyboard.press('Tab')
  await expect(revokeOf(last)).toBeFocused()
  await page.route(url, (route) => route.fulfill({ status: 500 }), { times: 1 })
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toHaveText('Something went wrong. Try again.')
  await expect(revokeOf(last)).toBeEnabled()
  await expect(revokeOf(last)).toBeFocused()
  await shot('revoke-failed')

  await page.keyboard.press('Enter')
  await expect(page.getByText('No pending invitations.')).toBeVisible()
  await expect(heading).toBeFocused()
  await shot('last-revoked')
})

test("an owner's Members screen fits a phone, in light and dark", async ({ page, request }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Northwind Collective' })
  await addMember(
    owner,
    org,
    await signedInPerson(request, 'Adelaide Abernathy-Whitfield'),
    'admin',
  )
  await addMember(owner, org, await signedInPerson(request, 'Stacy Staff'), 'staff')
  const email = `bartholomew.featherstonehaugh.${newEmail()}`
  await invite(owner, org, email, 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/members`)
  await expect(page.getByLabel('Role of Adelaide Abernathy-Whitfield')).toHaveValue('admin')
  await expect(page.getByLabel('Role of Stacy Staff')).toHaveValue('staff')
  await expect(
    page.getByRole('button', { name: `Revoke the invitation for ${email}` }),
  ).toBeVisible()
  await expect(page.getByRole('button', { name: 'Send invitation' })).toBeVisible()
  await layoutShots(page, shot, 'members')

  const cardOf = (name: string) =>
    boxOf(page.locator('[data-slot=card]', { has: page.getByRole('heading', { name }) }))
  const below = await cardOf('Pending invitations')
  expect((await cardOf('Invite a member')).y).toBeGreaterThan(below.y + below.height)
  await page.setViewportSize({ width: 1280, height: 844 })
  const beside = await cardOf('Current members')
  const inviting = await cardOf('Invite a member')
  expect(inviting.y).toBe(beside.y)
  expect(inviting.x).toBeGreaterThan(beside.x + beside.width)
})

test('the last owner is refused leaving', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await page.getByRole('button', { name: 'Leave organization' }).click()
  await expect(
    page.getByText('An organization needs at least one owner. Make someone else an owner first.'),
  ).toBeVisible()
  await shot('leave-refused')
})

test('a staff Member leaves the Org', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, await signInPage(page, 'Stacy Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await expect(page.getByText('You are staff of this organization.')).toBeVisible()
  await shot('org-page')

  await page.getByRole('button', { name: 'Leave organization' }).click()
  await expect(page).toHaveURL(/\/$/)
  await expect(
    page
      .getByRole('navigation', { name: 'Your organizations' })
      .getByRole('link', { name: 'Acme' }),
  ).toHaveCount(0)
  await shot('left')

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await expect(page.getByRole('heading', { name: 'Organization not found' })).toBeVisible()
  await shot('org-refused')
})
