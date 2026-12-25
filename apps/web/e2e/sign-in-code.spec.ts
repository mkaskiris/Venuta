import { eventWithFreeTicketTypes, newEmail, personWithPassword, publishedEvent } from './arrange'
import { chooseTickets, quantityOf } from './buying'
import { expect, test } from './fixtures'
import { codeFor, emailTo } from './mailpit'
import { gotoHydrated, setOwnClientIp } from './session'
import { screenshots } from './shots'

test('a new visitor signs in by code without leaving the Event and can register', async ({
  page,
  request,
}) => {
  const slug = await eventWithFreeTicketTypes(request)
  const email = newEmail()
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, `/events/${slug}`)
  const tickets = page.getByRole('region', { name: 'Tickets' })
  const address = tickets.getByLabel('Email')
  await chooseTickets(tickets, 'General admission', 3)
  await chooseTickets(tickets, 'VIP', 2)
  await shot('signed-out')

  await tickets.getByRole('button', { name: 'Continue · Free' }).click()
  await tickets.getByRole('button', { name: 'Continue as guest' }).click()
  await address.fill(email)
  await tickets.getByRole('button', { name: 'Email me a code' }).click()
  const field = tickets.getByLabel('6-digit code')
  await expect(field).toBeVisible()
  await expect(page).toHaveURL(`/events/${slug}`)
  await tickets.scrollIntoViewIfNeeded()
  await shot('enter-code')

  const code = await codeFor(email)
  await tickets.getByRole('button', { name: 'Change email or request a new code' }).click()
  await expect(address).toHaveValue(email)
  await tickets.getByRole('button', { name: 'Email me a code' }).click()
  await field.fill(code)
  await tickets.getByRole('button', { name: 'Continue', exact: true }).click()
  const register = tickets.getByRole('button', { name: 'Register' })
  await expect(register).toBeVisible()
  await expect(page).toHaveURL(`/events/${slug}`)
  await expect(
    page.getByRole('banner').getByRole('button', { name: email.slice(0, email.indexOf('@')) }),
  ).toBeVisible()
  await expect(tickets.getByText('3 × General admission, 2 × VIP')).toBeVisible()
  await tickets.scrollIntoViewIfNeeded()
  await shot('signed-in')
  await register.click()
  await expect(tickets.getByText("You're registered")).toBeVisible()
  await expect(tickets.locator('ol')).toHaveCount(0)
  await expect(tickets.getByRole('img', { name: /QR code/ })).toHaveCount(0)
  await page.getByRole('link', { name: 'View your tickets' }).click()
  await expect(tickets.getByText('Unnamed', { exact: true })).toHaveCount(4)
  await expect(tickets.getByText('Your ticket', { exact: true })).toBeVisible()
  await shot('registered')
  const confirmation = await emailTo(email, "You're registered for Tech Summit")
  expect(confirmation.Text.match(/General admission/g)).toHaveLength(3)
  expect(confirmation.Text.match(/VIP/g)).toHaveLength(2)
  await page.getByRole('link', { name: 'View the Event' }).click()
  await chooseTickets(tickets, 'VIP', 1)
  await tickets.getByRole('button', { name: 'Get more tickets' }).click()
  await expect(quantityOf(tickets, 'VIP')).toHaveText('0')
  await page.getByRole('link', { name: 'View your tickets' }).click()
  await expect(tickets.getByText('Unnamed', { exact: true })).toHaveCount(5)
  await expect(tickets.getByText('Order 2')).toBeVisible()
  await shot('another-order')
})

test('a Person with a password can correct a wrong code and return to their Profile', async ({
  page,
  request,
}) => {
  const { email } = await personWithPassword(request, 'Grace Hopper')
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, '/profile')
  const useCode = page.getByRole('button', { name: 'Email me a code instead' })
  await expect(useCode).toBeVisible()
  await shot('choose-code')

  await useCode.click()
  await page.getByLabel('Email').fill(email)
  await page.getByRole('button', { name: 'Email me a code' }).click()
  const field = page.getByLabel('6-digit code')
  await expect(field).toBeVisible()
  const code = await codeFor(email)
  await field.fill(code === '000000' ? '111111' : '000000')
  const submit = page.getByRole('button', { name: 'Sign in', exact: true })
  await submit.click()
  await expect(page.getByRole('alert')).toContainText('That code is incorrect or has expired.')
  await shot('wrong-code')

  await field.fill(code)
  await submit.click()
  await expect(page).toHaveURL('/profile')
  await expect(page.getByLabel('Name')).toHaveValue('Grace Hopper')
  await shot('signed-in')
})

for (const screen of ['sign-in', 'Event']) {
  test(`the ${screen} page explains when too many codes were requested`, async ({
    page,
    request,
  }) => {
    const shot = screenshots(page)
    await setOwnClientIp(page)
    await page.route('/api/auth/email-otp/send-verification-otp', (route) =>
      route.fulfill({ status: 429, json: { code: 'TOO_MANY_SIGN_IN_CODES' } }),
    )
    if (screen === 'Event') {
      const slug = await publishedEvent(request, { title: 'Tech Summit' })
      await gotoHydrated(page, `/events/${slug}`)
      await page.getByRole('button', { name: 'Continue · Free' }).click()
      await page.getByRole('button', { name: 'Continue as guest' }).click()
    } else {
      await gotoHydrated(page, '/sign-in')
      await page.getByRole('button', { name: 'Email me a code instead' }).click()
    }
    await page.getByLabel('Email').fill(newEmail())
    await shot('request-code')
    await page.getByRole('button', { name: 'Email me a code' }).click()
    const alert = page.getByRole('alert')
    await expect(alert).toContainText("You've requested too many codes. Try again later.")
    await alert.scrollIntoViewIfNeeded()
    await shot('too-many-codes')
  })
}

test('switching sign-in methods clears the previous password error', async ({ page }) => {
  const shot = screenshots(page)
  await setOwnClientIp(page)
  await gotoHydrated(page, '/sign-in')
  await page.getByLabel('Email').fill(newEmail())
  await page.getByLabel('Password').fill('wrong password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Incorrect email or password.')
  await shot('password-error')
  await page.getByRole('button', { name: 'Email me a code instead' }).click()
  await page.getByRole('button', { name: 'Use a password' }).click()
  await expect(page.getByLabel('Password')).toHaveValue('')
  await expect(page.getByRole('alert')).toHaveCount(0)
  await shot('password-form')
})
