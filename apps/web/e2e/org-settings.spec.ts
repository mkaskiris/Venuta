import { addMember, createOrg, signedInPerson, signInPage, supportEmail } from './arrange'
import { expect, test } from './fixtures'
import { fitsViewport, layoutShots } from './layout'
import { gotoHydrated, refocus, setOwnClientIp } from './session'
import { screenshots } from './shots'

test('an owner edits the Org name and support contact in its settings', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await expect(page.getByRole('heading', { name: 'Acme' })).toBeVisible()
  await shot('org-page-settings-link')

  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByLabel('Name')).toHaveValue('Acme')
  await expect(page.getByLabel('Logo URL')).toHaveCount(0)
  await shot('settings')

  await page.getByLabel('Name').fill('Acme Events')
  await expect(page.getByLabel('Support email')).toHaveValue(supportEmail)
  await page.getByLabel('Support email').fill('tickets@acme.example')
  await page.getByLabel('Terms URL').fill('https://acme.example/terms')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}$`))
  await expect(page.getByRole('heading', { name: 'Acme Events' })).toBeVisible()
  await page.getByRole('button', { name: /Acme Events owner/i }).click()
  const switcher = page.getByRole('navigation', { name: 'Your organizations' })
  await expect(switcher.getByRole('link', { name: 'Acme Events' })).toBeVisible()
  await shot('org-page-new-name')
  await page.keyboard.press('Escape')

  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByLabel('Support email')).toHaveValue('tickets@acme.example')
  await expect(page.getByLabel('Terms URL')).toHaveValue('https://acme.example/terms')
  await shot('settings-saved-contact')

  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}$`))
  await expect(page.getByRole('heading', { name: 'Acme Events' })).toBeVisible()
})

test("an owner's new support email keeps the Org name an admin changed meanwhile", async ({
  page,
  request,
}) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const admin = await signedInPerson(request, 'Adam Admin')
  await addMember(owner, org, admin, 'admin')
  const shot = screenshots(page)

  await page.clock.install()
  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await page.getByLabel('Support email').fill('tickets@acme.example')
  await admin.post('/organization/update', {
    organizationId: org.id,
    data: { name: 'Renamed by admin' },
  })
  await refocus(page, 'org/get')
  await expect(page.getByLabel('Support email')).toHaveValue('tickets@acme.example')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}$`))
  await expect(page.getByRole('heading', { name: 'Renamed by admin' })).toBeVisible()
  await shot('org-page-keeps-new-name')

  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await expect(page.getByLabel('Name')).toHaveValue('Renamed by admin')
  await expect(page.getByLabel('Support email')).toHaveValue('tickets@acme.example')
  await shot('both-changes-saved')
})

test('an owner sees how to connect Stripe in its settings', async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await expect(page.getByText('Not connected.')).toBeVisible()
  // Prefilled from the browser's region (Playwright's default locale is en-US).
  await expect(page.getByLabel('Country your organization is based in')).toHaveValue('US')
  const connect = page.getByRole('button', { name: 'Connect Stripe' })
  await expect(connect).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Disconnect Stripe' })).toHaveCount(0)
  await connect.scrollIntoViewIfNeeded()
  await shot('stripe-not-connected')
})

test("an owner's settings fit a phone, in light and dark", async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, {
    name: 'The Northwind Collective for Independent Designers',
    termsUrl: 'https://northwind-collective.example/legal/terms-and-conditions-of-sale',
  })
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await expect(page.getByLabel('Name')).toHaveValue(org.name)
  await expect(page.getByLabel('Terms URL')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect Stripe' })).toBeEnabled()
  await layoutShots(page, shot, 'settings')
})

test('an admin edits the Org name in its settings', async ({ page, request }) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, await signInPage(page, 'Adam Admin'), 'admin')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await expect(page.getByText('You are admin of this organization.')).toBeVisible()
  await shot('org-page-settings-link')

  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByText(supportEmail)).toBeVisible()
  await expect(page.getByLabel('Support email')).toHaveCount(0)
  await shot('settings-contact-read-only')
  await page.getByLabel('Name').fill('Renamed by admin')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page).toHaveURL(new RegExp(`/orgs/${org.slug}$`))
  await expect(page.getByRole('heading', { name: 'Renamed by admin' })).toBeVisible()
  await shot('org-page-new-name')
})

test("staff see the Org's Stripe status in its settings, but can't edit the Org", async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, {
    name: 'Acme',
    termsUrl: 'https://acme.example/legal/terms-and-conditions-of-sale-for-every-event',
  })
  await addMember(owner, org, await signInPage(page, 'Stacy Staff'), 'staff')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}`)
  await expect(page.getByText('You are staff of this organization.')).toBeVisible()
  await expect(page.getByRole('button', { name: /Acme staff/i })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Members' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Settings' }).click()

  await expect(page.getByText('Not connected.')).toBeVisible()
  await expect(page.getByText('Only the owner can connect or disconnect Stripe.')).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveCount(0)
  await expect(page.getByText(supportEmail)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Connect Stripe' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Disconnect Stripe' })).toHaveCount(0)
  await shot('settings-for-staff')
  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
})

test("a non-member gets Organization not found for an Org's settings", async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await signInPage(page, 'Nora Stranger')
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await expect(page.getByRole('heading', { name: 'Organization not found' })).toBeVisible()
  await shot('not-found')
})

test("a signed-out visitor is sent to sign in from an Org's settings", async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await setOwnClientIp(page)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await expect(page).toHaveURL(/\/sign-in/)
  await shot('sign-in')
})
