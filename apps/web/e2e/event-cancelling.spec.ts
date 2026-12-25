import {
  addMember,
  cancelEvent,
  checkIn,
  createEvent,
  createOrg,
  newEmail,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { emailTo } from './mailpit'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

test('an admin cancels an Event, its attendee is emailed and its public page says Cancelled', async ({
  page,
  request,
}) => {
  const admin = await signInPage(page, 'Adam Admin')
  // The owner and then the attendee share `request`'s cookies, so the owner finishes first.
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, admin, 'admin')
  const slug = await createEvent(admin, org, { title: 'Tech Summit' })
  await publishEvent(admin, org, slug)
  const attendee = await signedInPerson(request, 'Ada Attendee')
  await register(attendee, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await expect(page.getByLabel('Title')).toHaveValue('Tech Summit')
  await shot('published-event')

  await page.getByRole('button', { name: 'Cancel Event' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText("This can't be undone.")
  await expect(dialog).toContainText('Attendees will receive an email update (1 registered).')
  await expect(dialog).not.toContainText('Refunds are made in Stripe')
  await expect(dialog).not.toContainText('checked in')
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await shot('confirm-cancel')
  await dialog.getByRole('button', { name: 'Cancel Event' }).click()

  await expect(dialog).toBeHidden()
  await expect(page.locator('main > header').getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Cancel Event' })).toHaveCount(0)
  await expect(page.getByText("This Event was cancelled, so it can't be edited.")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
  await shot('cancelled')
  await page.getByRole('link', { name: 'Attendees' }).click()
  await expect(page.getByText('0 registered')).toBeVisible()
  await expect(page.getByRole('row', { name: /Ada Attendee/ })).toContainText('Cancelled')
  await expect(page.getByText(/need(s)? a refund/)).toHaveCount(0)

  const email = await emailTo(attendee.email, 'Tech Summit was cancelled')
  expect(email.Text).toContain(`/my-tickets?event=${slug}`)
  expect(email.Text).not.toContain('The organizer handles refunds')

  await gotoHydrated(page, `/events/${slug}`)
  await expect(page.getByText('Cancelled', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Register' })).toHaveCount(0)
  await shot('public-page-cancelled')
})

test("a staff Member sees that a Cancelled Event can't be edited", async ({ page, request }) => {
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, staff, 'staff')
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  await publishEvent(owner, org, slug)
  await cancelEvent(owner, org, slug)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await expect(page.getByText("This Event was cancelled, so it can't be edited.")).toBeVisible()
  await expect(page.getByRole('button', { name: 'Save' })).toHaveCount(0)
  await shot('cancelled-read-only')
})

test("an admin can't move an Event with a Check-in online, but can still edit and cancel it", async ({
  page,
  request,
}) => {
  const admin = await signInPage(page, 'Adam Admin')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await addMember(owner, org, admin, 'admin')
  const slug = await createEvent(owner, org, { title: 'Tech Summit', namedTickets: true })
  await publishEvent(owner, org, slug)
  const guest = newEmail()
  await register(owner, slug, [{ name: 'Grace Hopper', email: guest }])
  await checkIn(guest)
  const shot = screenshots(page)

  await gotoHydrated(page, `/orgs/${org.slug}/events/${slug}/details`)
  await shot('published-event')

  await page.getByLabel('Location').selectOption('online')
  await page.getByLabel('Join link').fill('https://meet.example.com/summit')
  await page.getByRole('button', { name: 'Save' }).click()
  const form = page.locator('form')
  await expect(
    form.getByText(
      'Someone has been checked in. Undo every Check-in first, then move this Event online.',
    ),
  ).toBeVisible()
  await shot('move-online-refused')

  await page.getByLabel('Location').selectOption('in_person')
  await page.getByLabel('Title').fill('Tech Summit 2099')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Event saved.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Tech Summit 2099' })).toBeVisible()
  await expect(page.getByLabel('Venue')).toHaveValue('Megaron')
  await shot('in-person-edit-saved')

  await page.getByRole('button', { name: 'Cancel Event' }).click()
  const dialog = page.getByRole('alertdialog')
  await expect(dialog).toContainText(
    'Checked-in tickets are cancelled too and keep their Check-in (1 checked in).',
  )
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)))
  await shot('confirm-cancel')
  await dialog.getByRole('button', { name: 'Cancel Event' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('main > header').getByText('Cancelled', { exact: true })).toBeVisible()
  await shot('cancelled')
})
