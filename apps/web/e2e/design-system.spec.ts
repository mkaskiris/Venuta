import { expect, test } from './fixtures'
import { boxOf } from './image-picker'
import { focusIsVisible, layoutShots } from './layout'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

test('the design system page shows every shared component', async ({ page }) => {
  const shot = screenshots(page)
  await gotoHydrated(page, '/design-system')
  for (const name of [
    'Colors',
    'Type',
    'Button',
    'Fields',
    'Avatar',
    'StatusText',
    'Alert',
    'Card',
    'Ticket',
    'Table',
    'Dialog and AlertDialog',
  ]) {
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
  }
  await layoutShots(page, shot, 'design-system')
})

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the ticket has five looks and fits a long name in ${colorScheme} mode`, async ({
    page,
  }) => {
    const shot = screenshots(page)
    await page.emulateMedia({ colorScheme })
    await page.setViewportSize({ width: 1280, height: 1200 })
    await gotoHydrated(page, '/design-system')
    await page.evaluate(() => document.fonts.ready)
    const tickets = page.locator('[data-slot=ticket]')
    for (const look of ['aurora', 'gold', 'frost', 'ember', 'violet']) {
      const ticket = tickets.and(page.locator(`[data-look=${look}]`)).first()
      for (const text of ['Northwind', 'Standard', '21', 'Jan', 'Thu · 2027', '8:00 AM GMT+1']) {
        await expect(ticket.getByText(text, { exact: true })).toBeVisible()
      }
    }
    // A long name is cut short instead of pushing the other off the ticket.
    for (const ticket of await tickets.filter({ hasText: 'Early bird' }).all()) {
      const edge = await ticket.boundingBox()
      for (const name of [/^The Northwind/, /^Early bird/]) {
        const text = await ticket.getByText(name).boundingBox()
        expect(text?.width).toBeGreaterThan((edge?.width ?? 0) / 3)
        expect((text?.x ?? 0) + (text?.width ?? 0)).toBeLessThan(
          (edge?.x ?? 0) + (edge?.width ?? 0),
        )
      }
    }
    // The day, time and zone are never cut short, however small the ticket.
    for (const [text, count] of [
      ['Wed · 2027', 4],
      ['10:30 PM GMT+5:30', 5],
    ] as const) {
      const parts = tickets.getByText(text, { exact: true })
      await expect(parts).toHaveCount(count)
      for (const part of await parts.all()) {
        expect(await part.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
      }
    }
    // The banner stays square and uncut, and leaves room for the date and the bottom line above the stub.
    const framed = tickets.filter({ has: page.locator('img'), hasText: '10:30 PM' })
    await expect(framed).toHaveCount(3)
    for (const ticket of await framed.all()) {
      const edge = await boxOf(ticket)
      const banner = await boxOf(ticket.locator('img'))
      const date = await boxOf(ticket.getByText('Jan', { exact: true }))
      const time = await boxOf(ticket.getByText('10:30 PM GMT+5:30'))
      expect(banner.width).toBeCloseTo(banner.height, 0)
      expect(banner.width).toBeGreaterThan(edge.width * 0.55)
      expect(banner.x).toBeGreaterThan(edge.x)
      expect(date.y).toBeGreaterThanOrEqual(banner.y + banner.height - 1)
      expect(time.y).toBeGreaterThan(date.y + date.height)
      expect(time.y + time.height).toBeLessThan(edge.y + edge.height - edge.width * 0.25)
    }
    // The dates of several days stay inside the ticket.
    const dates = tickets.getByText(/^(29–31|29 Jan –|2 Feb)$/)
    await expect(dates).toHaveCount(5)
    for (const date of await dates.all()) {
      const edge = await boxOf(date.locator('xpath=ancestor::*[@data-slot="ticket"]'))
      const text = await boxOf(date)
      expect(text.x).toBeGreaterThan(edge.x + edge.width * 0.05)
      expect(text.x + text.width).toBeLessThan(edge.x + edge.width * 0.95)
    }
    // Every Session's slot stays between the ticket's top and bottom lines.
    const picking = tickets.filter({ has: page.locator('[data-slot=ticket-session]') })
    await expect(picking).toHaveCount(4)
    for (const ticket of await picking.all()) {
      const area = await boxOf(ticket.locator('[data-slot=ticket-slots]'))
      const slots = ticket.locator('[data-slot=ticket-slots] > *')
      const [first, last] = [await boxOf(slots.first()), await boxOf(slots.last())]
      expect(first.y).toBeGreaterThanOrEqual(area.y)
      expect(last.y + last.height).toBeLessThanOrEqual(area.y + area.height)
    }
    await page
      .getByRole('heading', { name: 'Ticket', exact: true })
      .evaluate((heading) => heading.scrollIntoView())
    await shot(`tickets-${colorScheme}`)
  })

  test(`every shared control shows keyboard focus in ${colorScheme} mode`, async ({ page }) => {
    const shot = screenshots(page)
    await page.emulateMedia({ colorScheme })
    await gotoHydrated(page, '/design-system')
    await focusIsVisible(page)
    await page.getByRole('button', { name: 'default' }).first().focus()
    await shot(`focus-${colorScheme}`)

    for (const [trigger, role] of [
      ['Open Dialog', 'dialog'],
      ['Open AlertDialog', 'alertdialog'],
    ] as const) {
      await page.getByRole('button', { name: trigger, exact: true }).press('Enter')
      await expect(page.getByRole(role)).toBeVisible()
      await focusIsVisible(page, `[role="${role}"]`)
      await shot(`${role}-${colorScheme}`)
      await page.keyboard.press('Escape')
      await expect(page.getByRole(role)).toHaveCount(0)
    }
  })
}
