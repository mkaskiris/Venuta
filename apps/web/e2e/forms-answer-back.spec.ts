import type { Locator, Page } from '@playwright/test'
import { addSpeaker, createEvent, createOrg, signInPage } from './arrange'
import { closePicker, fillEventTimes } from './event-times'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { fitsViewport, settled } from './layout'
import { gotoHydrated, holdRequest } from './session'
import { screenshots } from './shots'

/** The running animations of `element` that move or fade it. */
const animating = (element: Locator) =>
  element.evaluate(
    (el) => el.getAnimations().filter(({ playState }) => playState === 'running').length,
  )

const count = (scope: Page | Locator) =>
  scope.locator('[data-slot=character-count]').filter({ visible: true })
const errors = (scope: Page | Locator) => scope.locator('[data-slot=field-error]')

async function newEvent(page: Page) {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  await gotoHydrated(page, `/orgs/${org.slug}/events/new`)
}

async function ownEvent(page: Page) {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit' })
  return { owner, org, slug, url: `/orgs/${org.slug}/events/${slug}` }
}

test('an owner who presses Next on an incomplete Event sees what is missing, and again on every press', async ({
  page,
}) => {
  await newEvent(page)
  const shot = screenshots(page)
  const title = page.getByLabel('Title')
  const next = page.getByRole('button', { name: 'Next' })

  await expect(title).toHaveAccessibleName('Title')
  await expect(page.getByLabel('Category')).not.toHaveAttribute('required')
  for (const label of ['Title', 'Starts', 'Ends', 'Time zone', 'Venue', 'Address'])
    await expect(page.getByRole('main').getByLabel(label)).toHaveAttribute(
      label === 'Time zone' ? 'aria-required' : 'required',
    )
  await expect(page.locator('[data-slot=required-mark]')).toHaveCount(6)
  await title.fill('T')
  await title.fill('')
  await expect(errors(page)).toHaveCount(0)
  await shot('required')

  await next.click()
  await expect(errors(page)).toHaveText(['Add a title', 'Add a venue', 'Add an address'])
  await expect(title).toBeFocused()
  await expect(title).toHaveAccessibleDescription('Add a title')
  await shot('first-press')

  await settled(page)
  expect(await animating(title)).toBe(0)
  await next.click()
  await expect.poll(() => animating(title)).toBeGreaterThan(0)
  await expect.poll(() => animating(errors(page).first())).toBeGreaterThan(0)
  await expect(errors(page)).toHaveCount(3)

  await title.fill('Tech Summit')
  await expect(title).not.toHaveAttribute('aria-invalid')
  await expect(errors(page)).toHaveCount(2)
  await title.fill('')
  await expect(title).toHaveAccessibleDescription('Add a title')
  await title.fill('Tech Summit')

  await page.getByLabel('Starts').fill('')
  await page.getByLabel('End time').fill('')
  await expect(page.getByLabel('Starts')).toHaveAccessibleDescription(/Add a start$/)
  await expect(page.getByRole('combobox', { name: 'End time' })).toHaveAccessibleDescription(
    'Add a time',
  )

  const ends = page.getByLabel('Ends')
  await fillEventTimes(page, { starts: '2020-05-20T09:00', ends: '2020-05-20T08:00' })
  await expect(ends).toHaveAccessibleDescription('Must be after the start')
  await fillEventTimes(page, { ends: '2020-05-20T10:00' })
  await expect(ends).toHaveAccessibleDescription('This is in the past')
  await shot('end-in-the-past')
  for (const year of ['0202', '20266', '202610']) {
    await ends.fill(`20 May ${year}`)
    await expect(ends).toHaveAccessibleDescription('Use a year from 1900 to 9000')
  }
  await ends.fill('20 May 2020')
  await closePicker(page)
  await next.click()
  await expect(ends).toBeFocused()

  await page.setViewportSize({ width: 390, height: 844 })
  await fitsViewport(page)
  await ends.scrollIntoViewIfNeeded()
  await shot('on-a-phone')
})

test('an owner sees how much of the title and description is used while typing them', async ({
  page,
}) => {
  await newEvent(page)
  const shot = screenshots(page)
  const title = page.getByLabel('Title')
  const limitReached = page.getByText('Limit of 120 characters reached')

  await title.focus()
  await expect(count(page)).toHaveCount(0)
  await title.fill('t'.repeat(24))
  await expect(count(page)).toHaveText('24 / 120')
  const quiet = await count(page).evaluate((el) => getComputedStyle(el).color)
  await expect(count(page).locator('xpath=ancestor-or-self::*[@aria-live]')).toHaveCount(0)
  await shot('count')
  await title.fill('t'.repeat(107))
  await expect(count(page)).toHaveCSS('color', quiet)
  await title.fill('t'.repeat(108))
  await expect(count(page)).toHaveText('108 / 120')
  await expect(count(page)).toHaveClass(/text-warning/)
  await expect(limitReached).toHaveCount(0)
  await shot('near-the-limit')

  await title.press('End')
  await title.pressSequentially('t'.repeat(20))
  await expect(title).toHaveValue('t'.repeat(120))
  await expect(count(page)).toHaveText('120 / 120')
  await expect(count(page)).toHaveClass(/text-destructive/)
  await expect(limitReached).toHaveCount(1)
  await expect(limitReached).toHaveAttribute('aria-live', 'polite')
  await shot('at-the-limit')

  await page.getByLabel('Description').fill('Talks')
  await expect(count(page)).toHaveText('5 / 5,000')
  await page.getByLabel('Description').blur()
  await expect(count(page)).toHaveCount(0)
  await page.getByRole('radio', { name: 'Online' }).check()
  await page.getByLabel('Join link').fill('https://meet.example.com')
  await expect(count(page)).toHaveCount(0)
})

test('an owner adding a Speaker gets the same errors and count, and closes with the ✕', async ({
  page,
}) => {
  const { url } = await ownEvent(page)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')
  const name = dialog.getByLabel('Name')
  const save = dialog.getByRole('button', { name: 'Save Speaker' })

  await gotoHydrated(page, `${url}/speakers`)
  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await expect(name).toHaveAccessibleName('Name')
  await save.click()
  await expect(name).toHaveAccessibleDescription('Add a name')
  await expect(name).toBeFocused()
  await shot('missing-name')
  await name.fill('Ada Lovelace')
  await expect(errors(dialog)).toHaveCount(0)
  await expect(count(dialog)).toHaveText('12 / 120')
  await name.fill('')
  await expect(name).toHaveAccessibleDescription('Add a name')
  await settled(page)
  await save.click()
  await expect.poll(() => animating(name)).toBeGreaterThan(0)

  await dialog.getByLabel('Bio').fill('b'.repeat(3000))
  await expect(count(dialog)).toHaveText('3,000 / 3,000')
  await expect(count(dialog)).toHaveClass(/text-destructive/)
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(dialog).toHaveCount(0)
})

for (const { section, add, save, marked } of [
  { section: 'speakers', add: 'Add Speaker', save: 'Save Speaker', marked: 1 },
  { section: 'agenda', add: 'Add Session', save: 'Save Session', marked: 3 },
  { section: 'tickets', add: 'Add ticket type', save: 'Save ticket type', marked: 3 },
  { section: 'questions', add: 'Write your own', save: 'Save question', marked: 1 },
]) {
  test(`the ${add} dialog closes with an ✕ at the top right and saves at the bottom right`, async ({
    page,
  }) => {
    const { url } = await ownEvent(page)
    const shot = screenshots(page)
    const dialog = page.getByRole('dialog')
    const close = dialog.getByRole('button', { name: 'Close' })

    await gotoHydrated(page, `${url}/${section}`)
    await page.getByRole('button', { name: add }).click()
    await expect(close).toHaveCount(1)
    await expect(dialog.locator('[data-slot=required-mark]')).toHaveCount(marked)
    await shot('dialog')
    for (const viewport of [
      { width: 1280, height: 1000 },
      { width: 390, height: 1000 },
    ]) {
      await page.setViewportSize(viewport)
      // The boxes are read one after another, so the dialog may still be moving between them.
      await expect(async () => {
        const edge = await boxOf(dialog)
        const corner = await boxOf(close)
        const main = await boxOf(dialog.getByRole('button', { name: save }))
        expect(edge.x + edge.width - (corner.x + corner.width)).toBeLessThan(30)
        expect(corner.y - edge.y).toBeLessThan(30)
        expect(edge.x + edge.width - (main.x + main.width)).toBeLessThan(30)
      }).toPass()
    }
    await shot('dialog-on-a-phone')
    await close.click()
    await expect(dialog).toHaveCount(0)
  })
}

test('an owner is told which capacity and VAT rate a Ticket Type takes', async ({ page }) => {
  const { url } = await ownEvent(page)
  const dialog = page.getByRole('dialog')
  await gotoHydrated(page, `${url}/tickets`)
  await page.getByRole('button', { name: 'Add ticket type' }).click()
  await dialog.getByLabel('Name').fill('VIP')
  await dialog.getByLabel('VAT rate').fill('7.125')
  await dialog.getByLabel('Capacity').fill('0')
  await dialog.getByRole('button', { name: 'Save ticket type' }).click()
  await expect(errors(dialog)).toHaveText([
    'Add a price',
    'Use 0 to 100, with up to 2 decimals',
    'Use a whole number above 0, or leave it empty',
  ])
  await expect(dialog.getByLabel('Price')).toBeFocused()
})

test('an owner who asks a question with choices is told at the one left blank', async ({
  page,
}) => {
  const { url } = await ownEvent(page)
  const shot = screenshots(page)
  const dialog = page.getByRole('dialog')

  await gotoHydrated(page, `${url}/questions`)
  await page.getByRole('button', { name: 'Write your own' }).click()
  await dialog.getByLabel('Question').fill('What do you eat?')
  await dialog.getByLabel('Answer').selectOption({ label: 'Pick one' })
  await expect(dialog.getByRole('group')).toHaveAccessibleName('Choices required')
  await dialog.getByLabel('Choice 1').fill('Everything')
  await expect(count(dialog)).toHaveText('10 / 100')
  await dialog.getByRole('button', { name: 'Save question' }).click()
  await expect(dialog.getByLabel('Choice 2')).toBeFocused()
  await expect(errors(dialog)).toHaveText(['Add at least 2 choices'])
  await shot('one-choice')
  await dialog.getByLabel('Choice 2').fill('Vegan')
  await expect(errors(dialog)).toHaveCount(0)
})

test('an owner sees a spinner beside Saving…, and neither the ✕ nor Escape closes the dialog', async ({
  page,
}) => {
  const { owner, org, slug, url } = await ownEvent(page)
  await addSpeaker(owner, org, slug, { name: 'Ada Lovelace' })
  const dialog = page.getByRole('dialog')
  const saving = dialog.getByRole('button', { name: 'Saving…' })

  await gotoHydrated(page, `${url}/speakers`)
  await page.getByRole('button', { name: 'Edit Ada Lovelace' }).click()
  await dialog.getByLabel('Headline').fill('Countess')
  const answer = await holdRequest(page, '**/api/rpc/event/updateSpeaker')
  await dialog.getByRole('button', { name: 'Save Speaker' }).press('Enter')
  await expect(saving).toBeFocused()
  await expect(saving.locator('svg')).toBeVisible()
  await expect.poll(() => animating(saving.locator('svg'))).toBe(1)
  await screenshots(page)('saving')
  await dialog.getByRole('button', { name: 'Close' }).click({ force: true })
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()
  answer()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('main').getByRole('listitem')).toContainText('Countess')
})

test('an owner sees a button give way while it is pressed, and the errors shake each time', {
  tag: '@motion',
}, async ({ page }) => {
  const shot = screenshots(page)
  await newEvent(page)
  const next = page.getByRole('button', { name: 'Next' })
  await next.hover()
  await page.mouse.down()
  await expect(next).toHaveCSS('scale', '0.95')
  await expect(next).toHaveCSS('filter', 'brightness(0.9)')
  await shot('pressed')
  await page.mouse.up()
  await expect(page.getByLabel('Title')).toBeFocused()
  await expect(next).toHaveCSS('scale', 'none')
  await shot('refused')
  await next.click()
  await shot('refused-again')
})

test('nothing moves for an owner who asked for reduced motion, and a press still shows', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { url } = await ownEvent(page)
  const dialog = page.getByRole('dialog')
  const name = dialog.getByLabel('Name')
  const save = dialog.getByRole('button', { name: 'Save Speaker' })
  // Listens from before the press, so an animation too short to catch counts too.
  const moved = () =>
    page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((each) => !(each instanceof CSSTransition) || each.transitionProperty === 'scale')
          .length,
    )

  await gotoHydrated(page, `${url}/speakers`)
  await page.getByRole('button', { name: 'Add Speaker' }).click()
  await save.hover()
  await page.mouse.down()
  await expect(save).toHaveCSS('filter', 'brightness(0.9)')
  await expect(save).toHaveCSS('scale', 'none')
  await page.mouse.up()
  await expect(name).toBeFocused()
  expect(await moved()).toBe(0)
  await save.click()
  expect(await moved()).toBe(0)

  await name.fill('Ada Lovelace')
  const answer = await holdRequest(page, '**/api/rpc/event/addSpeaker')
  await save.click()
  await expect(dialog.getByRole('button', { name: 'Saving…' }).locator('svg')).toBeVisible()
  expect(await moved()).toBe(0)
  await screenshots(page)('saving-without-motion')
  answer()
  await expect(dialog).toHaveCount(0)
})

test("an owner's Org settings answer back too", async ({ page }) => {
  const owner = await signInPage(page, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const shot = screenshots(page)
  const name = page.getByLabel('Name')
  const terms = page.getByLabel('Terms URL')

  await gotoHydrated(page, `/orgs/${org.slug}/settings`)
  await name.fill('')
  await page.getByLabel('Support email').fill('')
  await terms.fill('acme.example')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(name).toBeFocused()
  await expect(errors(page)).toHaveText([
    'Add a name',
    'Add an email address',
    'Use a link such as https://example.com/terms',
  ])
  await shot('settings-errors')
  await name.fill('Acme Events')
  await expect(count(page)).toHaveText('11 / 100')
  await page.getByLabel('Support email').fill('help@acme.example')
  await expect(count(page)).toHaveCount(0)
  await terms.fill('')
  await expect(errors(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByRole('heading', { name: 'Acme Events' })).toBeVisible()
})

test.describe('an owner whose browser is set to a country Stripe does not serve', () => {
  test.use({ locale: 'en-AQ' })
  test('is asked to choose a country before connecting Stripe', async ({ page }) => {
    const owner = await signInPage(page, 'Olive Owner')
    const org = await createOrg(owner, { name: 'Acme' })
    const country = page.getByLabel('Country your organization is based in')
    await gotoHydrated(page, `/orgs/${org.slug}/settings`)
    await page.getByRole('button', { name: 'Connect Stripe' }).click()
    await expect(country).toBeFocused()
    await expect(country).toHaveAccessibleDescription(/Choose a country$/)
  })
})
