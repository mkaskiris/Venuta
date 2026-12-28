import { password, personWithPassword, signInPage } from './arrange'
import { expect, test } from './fixtures'
import { layoutShots } from './layout'
import { gotoHydrated, refocus, reloadHydrated, setOwnClientIp, signIn } from './session'
import { screenshots } from './shots'

test('a signed-in Person edits their Profile', async ({ page, request }) => {
  const { email } = await personWithPassword(request, 'Grace Hopper')
  const shot = screenshots(page)
  await setOwnClientIp(page)

  await gotoHydrated(page, '/profile')
  await expect(page).toHaveURL(/\/sign-in\?redirect=%2Fprofile$/)
  await signIn(page, email, password)
  await expect(page).toHaveURL(/\/profile$/)
  await expect(page.getByLabel('Name')).toHaveValue('Grace Hopper')
  await layoutShots(page, shot, 'new-profile')

  await page.getByLabel('Name').fill('Grace Brewster Hopper')
  await page.getByLabel('Headline').fill('Rear admiral')
  await page.getByLabel('Company').fill('US Navy')
  await expect(page.getByLabel('Photo URL')).toHaveCount(0)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Profile saved.')).toBeVisible()
  await shot('profile-saved')

  await page.getByRole('link', { name: 'Back to home' }).click()
  await expect(page.getByText('Signed in as Grace Brewster Hopper')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Grace Brewster Hopper' })).toContainText('GH')
  await shot('home-shows-new-name')

  await page.getByRole('button', { name: 'Grace Brewster Hopper' }).click()
  await page.getByRole('link', { name: 'Your profile' }).click()
  await reloadHydrated(page)
  await expect(page.getByLabel('Name')).toHaveValue('Grace Brewster Hopper')
  await expect(page.getByLabel('Headline')).toHaveValue('Rear admiral')
  await expect(page.getByLabel('Company')).toHaveValue('US Navy')
  await shot('saved-after-reload')

  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Profile saved.')).toBeVisible()
  await shot('saved-with-nothing-edited')
})

test('saving the Profile form changes only what was typed, and shows what changed elsewhere', async ({
  page,
}) => {
  const grace = await signInPage(page, 'Grace Hopper')
  const shot = screenshots(page)

  await page.clock.install()
  await gotoHydrated(page, '/profile')
  await page.getByLabel('Headline').fill('Rear admiral')
  await grace.rpc('profile/update', {
    name: 'Grace Brewster Hopper',
    headline: 'Countess',
    company: 'US Navy',
  })
  await refocus(page, 'profile/get')
  await expect(page.getByLabel('Name')).toHaveValue('Grace Hopper')
  await expect(page.getByLabel('Headline')).toHaveValue('Rear admiral')
  await shot('typed-text-kept')

  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Profile saved.')).toBeVisible()
  await expect(page.getByLabel('Name')).toHaveValue('Grace Brewster Hopper')
  await expect(page.getByLabel('Headline')).toHaveValue('Rear admiral')
  await expect(page.getByLabel('Company')).toHaveValue('US Navy')
  await shot('both-changes-saved')
  await reloadHydrated(page)
  await expect(page.getByLabel('Headline')).toHaveValue('Rear admiral')
  await expect(page.getByLabel('Company')).toHaveValue('US Navy')
})

test('the Profile form drops what was typed when another Person signs in elsewhere', async ({
  page,
}) => {
  await signInPage(page, 'Alice Admin')
  const shot = screenshots(page)

  await page.clock.install()
  await gotoHydrated(page, '/profile')
  await page.getByLabel('Headline').fill("Alice's headline")
  await signInPage(page, 'Bob Buyer')
  await refocus(page, 'profile/get')
  await expect(page.getByLabel('Name')).toHaveValue('Bob Buyer')
  await expect(page.getByLabel('Headline')).toHaveValue('')
  await shot('other-person')
})
