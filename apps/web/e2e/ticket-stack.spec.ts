import type { Page } from '@playwright/test'
import { redPng } from '@venuta/core/testing'
import {
  addTicketType,
  createEvent,
  createOrg,
  eventWithFreeTicketTypes,
  newEmail,
  publishEvent,
  register,
  signedInPerson,
  signInPage,
} from './arrange'
import { chooseTickets, motionOnClick, panel, quantityOf } from './buying'
import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { fitsViewport, settled } from './layout'
import { codeFor } from './mailpit'
import { gotoHydrated, setOwnClientIp } from './session'
import { screenshots } from './shots'

const desktop = { width: 1280, height: 900 }
const phone = { width: 390, height: 844 }
const seven = ['VIP', 'Student', 'Speaker', 'Sponsor', 'Press', 'Volunteer', 'Workshop']

const stack = (page: Page) => page.locator('main [data-slot=ticket-stack]').first()
const inStack = (page: Page, name: string) =>
  stack(page).getByRole('radio', { name: new RegExp(`^${name}, `) })
const inList = (page: Page, name: string) => panel(page).getByRole('radio', { name, exact: true })
const slotOf = (page: Page, name: string) =>
  stack(page)
    .locator('.ticket-slot')
    .filter({ has: page.getByRole('radio', { name: new RegExp(`^${name}, `) }) })

/** The names of the animations running on the ticket called `name`. */
const animationsOf = (page: Page, name: string) =>
  slotOf(page, name).evaluate((slot) =>
    slot
      .getAnimations({ subtree: true })
      .filter((animation) => animation instanceof CSSAnimation)
      .map((animation) => animation.animationName),
  )

/** The ticket called `name` is in front, and the stack and the list both say it is chosen. */
async function expectChosen(page: Page, name: string) {
  await expect(inStack(page, name)).toBeChecked()
  await expect(stack(page).getByRole('radio', { checked: true })).toHaveCount(1)
  await expect(slotOf(page, name)).toHaveAttribute('data-position', '0')
  if (await panel(page).isVisible()) await expect(inList(page, name)).toBeChecked()
}

/** Drags sideways across the stack with a finger. */
async function swipe(page: Page, to: 'left' | 'right') {
  const box = await boxOf(stack(page))
  const y = box.y + box.height / 2
  const middle = box.x + box.width / 2
  const way = to === 'left' ? -1 : 1
  const cdp = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: x === undefined ? [] : [{ x, y }] })
  await touch('touchStart', middle)
  for (const step of [20, 50, 80]) await touch('touchMove', middle + way * step)
  await touch('touchEnd')
  await cdp.detach()
}

test('choosing a Ticket Type pulls its ticket to the front of the stack', {
  tag: '@motion',
}, async ({ page, request }) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student'] })
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)

  await expectChosen(page, 'General admission')
  await expect(stack(page).getByRole('radio')).toHaveCount(3)
  const looks = await stack(page)
    .locator('[data-slot=ticket]')
    .evaluateAll((tickets) => tickets.map((ticket) => ticket.getAttribute('data-look')))
  expect(new Set(looks).size).toBe(3)
  expect(await animationsOf(page, 'General admission')).toEqual([])
  await shot('first-ticket')

  await panel(page).getByText('Student', { exact: true }).click()
  await expect.poll(() => animationsOf(page, 'Student')).toContain('ticket-pull')
  await expectChosen(page, 'Student')
  await settled(page)
  await expect(slotOf(page, 'Student')).not.toHaveAttribute('data-pulled')
  await shot('chosen-in-the-list')

  // The edge of the ticket behind on the right, the last one chosen.
  const behind = await boxOf(stack(page))
  await page.mouse.click(behind.x + behind.width + 6, behind.y + 60)
  await expectChosen(page, 'General admission')
  await settled(page)
  await shot('pressed-behind')

  const box = await boxOf(stack(page))
  const middle = { x: box.x + box.width / 2, y: box.y + 200 }
  await page.mouse.move(middle.x, middle.y)
  await page.mouse.down()
  await page.mouse.move(middle.x - 60, middle.y, { steps: 4 })
  await page.mouse.up()
  await settled(page)
  await expectChosen(page, 'VIP')
  await panel(page).getByText('Student', { exact: true }).click()
  await expectChosen(page, 'Student')

  await chooseTickets(page, 'VIP', 2)
  await expectChosen(page, 'VIP')
  await settled(page)
  await shot('chosen-by-quantity')
})

test('only the pull moves a hidden ticket to the front, while it fades in and the others slide', async ({
  page,
  request,
}) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student', 'Press'] })
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)
  await expect(slotOf(page, 'Press')).toHaveCSS('opacity', '0')

  const slides = { animations: [], transitions: ['transform'] }
  expect(await motionOnClick(inStack(page, 'Press'))).toMatchObject({
    Press: { animations: ['ticket-pull'], transitions: ['opacity'], canTransition: 'opacity' },
    'General admission': slides,
    VIP: slides,
  })
  await settled(page)
  await expectChosen(page, 'Press')
  await expect(slotOf(page, 'Press')).toHaveCSS('opacity', '1')
})

test('the stack and the list work by keyboard', async ({ page, request }) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student'] })
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)

  await expect(stack(page)).toHaveRole('radiogroup')
  await inStack(page, 'General admission').focus()
  await page.keyboard.press('ArrowRight')
  await expect(inStack(page, 'VIP')).toBeFocused()
  await expect(inStack(page, 'VIP')).toHaveAccessibleName('VIP, Free')
  await expectChosen(page, 'VIP')
  await settled(page)
  await shot('stack-focus')

  await inList(page, 'VIP').focus()
  await page.keyboard.press('ArrowDown')
  await expectChosen(page, 'Student')
  await settled(page)
  await shot('list-focus')
})

test('a mouse tilts the front ticket, unless reduced motion is set', async ({ page, request }) => {
  const slug = await eventWithFreeTicketTypes(request, { names: ['VIP'] })
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)
  const tilted = slotOf(page, 'General admission').locator('.ticket-tilt')
  const flat = 'none'
  const transform = () => tilted.evaluate((ticket) => getComputedStyle(ticket).transform)
  const shine = () =>
    tilted
      .locator('.ticket-face')
      .evaluate((face) => getComputedStyle(face, '::after').backgroundPositionX)
  const box = await boxOf(stack(page))
  const hover = (x: number, y: number) =>
    page.mouse.move(box.x + box.width * x, box.y + box.height * y, {
      steps: 3,
    })

  await hover(0.8, 0.2)
  await expect.poll(transform).toContain('matrix3d')
  await expect.poll(shine).toBe('20%')
  await settled(page)
  await shot('tilted')
  await hover(0.3, 0.7)
  await expect.poll(shine).toBe('70%')
  await page.mouse.move(1200, 5)
  await expect.poll(shine).toBe('120%')

  await page.emulateMedia({ reducedMotion: 'reduce' })
  await hover(0.8, 0.2)
  expect(await transform()).toBe(flat)
  expect(await shine()).toBe('120%')
  await inList(page, 'VIP').check({ force: true })
  await expectChosen(page, 'VIP')
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0)
  await shot('reduced-motion')
})

test('eight Ticket Types can all be reached, on a wide screen and by swiping', async ({
  browser,
  request,
}) => {
  const slug = await eventWithFreeTicketTypes(request, { names: seven })
  const all = ['General admission', ...seven]
  const context = await browser.newContext({ hasTouch: true, viewport: desktop })
  const page = await context.newPage()
  const shot = screenshots(page)
  await gotoHydrated(page, `/events/${slug}`)

  await fitsViewport(page)
  await shot('desktop')
  for (const name of [...all].reverse()) {
    await panel(page).getByText(name, { exact: true }).click()
    await expectChosen(page, name)
    await fitsViewport(page)
  }

  await page.setViewportSize(phone)
  await expect(panel(page)).toBeHidden()
  await stack(page).scrollIntoViewIfNeeded()
  for (const name of [...all.slice(1), 'General admission']) {
    await swipe(page, 'left')
    await expectChosen(page, name)
    await fitsViewport(page)
  }
  await swipe(page, 'right')
  await expectChosen(page, 'Workshop')
  await settled(page)
  await shot('phone')
  await context.close()
})

test('a sold-out Ticket Type says so on its ticket and waits behind one still on sale', async ({
  page,
  request,
}) => {
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, { title: 'Tech Summit', capacity: 1 })
  await addTicketType(owner, org, slug, { name: 'VIP', priceCents: 0, vatRateBp: 0 })
  await publishEvent(owner, org, slug)
  await register(owner, slug)
  const shot = screenshots(page)
  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)

  await expectChosen(page, 'VIP')
  await panel(page).getByText('General admission', { exact: true }).click()
  await expectChosen(page, 'General admission')
  await expect(inStack(page, 'General admission')).toHaveAccessibleName(
    'General admission, Free, Sold out',
  )
  await settled(page)
  await shot('light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await shot('dark')
})

/** A plain PNG cover of `color`. */
async function plainCover(page: Page, color: string) {
  const url = await page.evaluate((color) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 900 })
    const context = canvas.getContext('2d')
    if (!context) throw new Error('No canvas')
    context.fillStyle = color
    context.fillRect(0, 0, 1600, 900)
    return canvas.toDataURL('image/png')
  }, color)
  return Buffer.from(url.split(',')[1] ?? '', 'base64')
}

/** The text on the page, except on tickets, that fails WCAG AA against the pixels really behind it. */
async function lowContrastText(page: Page) {
  const texts = await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const found: { text: string; color: string; large: boolean; box: DOMRect }[] = []
    while (walker.nextNode()) {
      const node = walker.currentNode
      const parent = node.parentElement
      if (!node.textContent?.trim() || !parent?.checkVisibility()) continue
      // WCAG leaves out controls that can't be used.
      if (parent.closest('[aria-hidden=true], .sr-only, :disabled, script, style')) {
        continue
      }
      const range = document.createRange()
      range.selectNode(node)
      const box = range.getBoundingClientRect()
      if (box.width < 2 || box.bottom > innerHeight || box.top < 0) continue
      const { color, fontSize } = getComputedStyle(parent)
      found.push({
        text: node.textContent,
        color,
        large: Number.parseFloat(fontSize) >= 24,
        box: box.toJSON(),
      })
    }
    return found
  })
  const style = await page.addStyleTag({
    content: '* { color: transparent !important; transition: none !important }',
  })
  const picture = (await page.screenshot({ scale: 'css' })).toString('base64')
  await style.evaluate((element) => element.parentNode?.removeChild(element))
  const low = await page.evaluate(
    async ({ picture, texts }) => {
      const image = new Image()
      image.src = `data:image/png;base64,${picture}`
      await image.decode()
      const canvas = Object.assign(document.createElement('canvas'), {
        width: image.width,
        height: image.height,
      })
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('No canvas')
      const luminance = (pixel: ArrayLike<number>) => {
        const [r = 0, g = 0, b = 0] = Array.from(pixel).map((channel) => {
          const c = channel / 255
          return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      return texts.flatMap(({ text, color, large, box }) => {
        context.fillStyle = color
        context.fillRect(0, 0, 1, 1)
        const ink = luminance(context.getImageData(0, 0, 1, 1).data)
        context.drawImage(image, 0, 0)
        const { data } = context.getImageData(box.x, box.y, box.width, box.height)
        let worst = 21
        for (let i = 0; i < data.length; i += 4) {
          const paper = luminance(data.subarray(i, i + 3))
          const ratio = (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05)
          worst = Math.min(worst, ratio)
        }
        return worst < (large ? 3 : 4.5) ? [`${text}: ${worst.toFixed(2)}`] : []
      })
    },
    { picture, texts },
  )
  return { checked: texts.map(({ text }) => text), low }
}

for (const [cover, color] of [
  ['white', '#ffffff'],
  ['black', '#000000'],
  ['vivid', '#e0185a'],
] as const) {
  test(`text stays readable over a ${cover} cover`, async ({ page, request }) => {
    const slug = await eventWithFreeTicketTypes(request, {
      names: ['VIP'],
      cover: await plainCover(page, color),
    })
    await signInPage(page, 'Ada')
    const shot = screenshots(page)
    for (const viewport of [desktop, phone]) {
      await page.setViewportSize(viewport)
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme })
        await gotoHydrated(page, `/events/${slug}`)
        await expect(page.locator('[data-slot=cover-glow]')).toBeVisible()
        await page.waitForLoadState('networkidle')
        const { checked, low } = await lowContrastText(page)
        expect(checked).toContain('Tech Summit')
        expect(checked).toContain('Conference · In person')
        expect(low).toEqual([])
        await shot(`${viewport.width}-${colorScheme}`)
      }
    }
  })
}

test.describe('on a 390px phone', () => {
  test.use({ viewport: phone, hasTouch: true })

  test('the bar shows the chosen Ticket Type and opens the ticket choice from the bottom', async ({
    page,
    request,
  }) => {
    const slug = await eventWithFreeTicketTypes(request, { names: ['VIP', 'Student'] })
    await signInPage(page, 'Ada')
    const shot = screenshots(page)
    await gotoHydrated(page, `/events/${slug}`)
    const bar = page.locator('[data-slot=ticket-bar]')
    const sheet = page.getByRole('dialog', { name: 'Tickets' })

    await expect(bar).toContainText('General admission')
    await expect(bar).toContainText('Free')
    await expect(bar).toBeInViewport({ ratio: 1 })
    await shot('bar')
    await swipe(page, 'left')
    await expectChosen(page, 'VIP')
    await expect(bar).toContainText('VIP')

    await bar.getByRole('button', { name: 'Get ticket' }).click()
    await expect(sheet).toBeVisible()
    await settled(page)
    const box = await boxOf(sheet)
    expect(box.y + box.height).toBe(phone.height)
    await expect(inList(page, 'VIP')).toBeChecked()
    await expect(quantityOf(page, 'VIP')).toHaveText('1')
    await shot('sheet')
    await panel(page).getByText('Student', { exact: true }).click()
    await chooseTickets(page, 'Student', 2)
    await expect(sheet.getByRole('radio', { name: 'Student, Free' })).toBeChecked()
    // Beside the small stack is still the sheet.
    await page.mouse.click(30, box.y + 100)
    await expect(sheet).toBeVisible()
    await settled(page)
    await shot('sheet-chosen')

    // Each way to close it keeps what was chosen.
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await expect(bar).toContainText('3 tickets')
    await bar.getByRole('button').click()
    await expect(quantityOf(page, 'Student')).toHaveText('2')
    await sheet.getByRole('button', { name: 'Close' }).click()
    await expect(sheet).toBeHidden()
    await bar.getByRole('button').click()
    await settled(page)
    await page.mouse.click(195, 20)
    await expect(sheet).toBeHidden()
    await settled(page)

    // At the end of the page the bar is below the last content, not over it.
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    const last = await boxOf(page.getByText('Hosted by Acme'))
    const barBox = await boxOf(bar)
    expect(last.y + last.height).toBeLessThanOrEqual(barBox.y)
    await fitsViewport(page)
    await shot('end-of-the-page')

    await bar.getByRole('button').click()
    await page.setViewportSize(desktop)
    await expect(sheet).toHaveCount(0)
    await expect(panel(page)).toBeVisible()
  })

  for (const { uploaded, banner } of [
    { uploaded: 'no banner', banner: undefined },
    { uploaded: 'a banner', banner: redPng },
  ]) {
    test(`the small ticket of the buying steps fits its date and the longest time, with ${uploaded}`, async ({
      page,
      request,
    }) => {
      const slug = await eventWithFreeTicketTypes(request, {
        banner,
        startsAt: '2099-01-20T10:30',
        endsAt: '2099-01-20T17:00',
        timeZone: 'Australia/Adelaide',
      })
      const shot = screenshots(page)
      await gotoHydrated(page, `/events/${slug}`)
      await page.getByRole('button', { name: 'Get ticket' }).click()
      await panel(page).getByRole('button', { name: 'Continue · Free' }).click()
      await expect(
        panel(page).getByRole('heading', { name: 'How do you want to continue?' }),
      ).toBeFocused()
      await page.evaluate(() => document.fonts.ready)
      await settled(page)
      await shot('small-ticket')

      const ticket = page
        .getByRole('dialog', { name: 'Tickets' })
        .locator('[data-position="0"] [data-slot=ticket]')
      const box = (text: string) => boxOf(ticket.getByText(text, { exact: true }))
      const edge = await boxOf(ticket)
      const top = await boxOf(ticket.locator('p').first())
      const bottom = await boxOf(ticket.locator('p').last())
      const day = await box('20')
      const month = await box('Jan')
      const time = await box('10:30 AM GMT+10:30')
      expect(edge.width).toBe(112)
      expect(day.y).toBeGreaterThanOrEqual(top.y + top.height)
      expect(month.y + month.height).toBeLessThanOrEqual(bottom.y)
      expect(time.x).toBeGreaterThanOrEqual(bottom.x)
      expect(time.x + time.width).toBeLessThanOrEqual(bottom.x + bottom.width)
    })
  }

  test('a guest signs in with a code inside the open sheet and registers', async ({
    page,
    request,
  }) => {
    const slug = await eventWithFreeTicketTypes(request)
    const email = newEmail()
    const shot = screenshots(page)
    await setOwnClientIp(page)
    await gotoHydrated(page, `/events/${slug}`)
    const sheet = page.getByRole('dialog', { name: 'Tickets' })

    await swipe(page, 'left')
    await page.getByRole('button', { name: 'Get ticket' }).click()
    await chooseTickets(page, 'VIP', 2)
    await sheet.getByRole('button', { name: 'Continue · Free' }).click()
    await sheet.getByRole('button', { name: 'Continue as guest' }).click()
    await sheet.getByLabel('Email').fill(email)
    await sheet.getByRole('button', { name: 'Email me a code' }).click()
    await expect(sheet.getByLabel('6-digit code')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
    await page
      .locator('[data-slot=ticket-bar]')
      .getByRole('button', { name: 'Continue', exact: true })
      .click()
    await sheet.getByLabel('6-digit code').fill(await codeFor(email))
    await sheet.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(sheet.getByText('2 × VIP')).toBeVisible()
    await sheet.getByRole('button', { name: 'Register' }).click()
    await expect(sheet.getByText("You're registered")).toBeVisible()
    await settled(page)
    await shot('registered')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: 'See tickets' })).toBeVisible()
  })
})
