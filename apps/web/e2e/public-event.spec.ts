import type { APIRequestContext, Locator, Page } from '@playwright/test'
import {
  priceTicketTypes,
  publishedEvent,
  register,
  registerAsSold,
  signedInPerson,
  signInPage,
} from './arrange'
import { expect, test } from './fixtures'
import { gotoHydrated } from './session'
import { screenshots } from './shots'

const desktop = { width: 1280, height: 800 }
const phone = { width: 390, height: 844 }

/** Tech Summit, a Published in-person Conference in Athens run by Acme Events. */
function summit(request: APIRequestContext, capacity: number | null = null, logo?: string) {
  return publishedEvent(
    request,
    {
      title: 'Tech Summit',
      category: 'Conference',
      description: 'Talks and workshops.',
      ticketDescription: 'Main hall seating',
      capacity,
    },
    { name: 'Acme Events', ...(logo && { logo }) },
  )
}

const panel = (page: Page) => page.getByRole('region', { name: 'Tickets' })

/** Shoots `name` at desktop and phone widths, light and dark, scrolled to `target` if given. */
async function shootEveryLook(
  page: Page,
  shot: ReturnType<typeof screenshots>,
  name: string,
  target?: Locator,
) {
  for (const [size, viewport] of [
    ['desktop', desktop],
    ['phone', phone],
  ] as const) {
    await page.setViewportSize(viewport)
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme })
      // Buttons fade between schemes; shoot the settled colours.
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)))
      if (target) await target.scrollIntoViewIfNeeded()
      await shot(`${name}-${size}-${colorScheme}`)
    }
  }
  await page.setViewportSize(desktop)
  await page.emulateMedia({ colorScheme: null })
}

test('a visitor sees the Event’s poster, ticket stub, time, venue, host and description', async ({
  page,
  request,
}) => {
  const slug = await summit(request)
  const shot = screenshots(page)

  await page.setViewportSize(desktop)
  await gotoHydrated(page, `/events/${slug}`)

  await expect(page.getByRole('heading', { level: 1, name: 'Tech Summit' })).toBeVisible()
  await expect(page.getByText('Conference · In person')).toBeVisible()
  const stub = page.locator('[data-slot="stub-panel"]')
  await expect(stub).toContainText('Acme Events')
  await expect(stub).toContainText('20 May')
  await expect(stub).toContainText('2099')
  await expect(page.getByText(/May 20, 2099, 9:00\sAM GMT\+3/)).toBeVisible()
  await expect(page.getByText('Megaron')).toBeVisible()
  await expect(page.getByText('Vasilissis Sofias, Athens')).toBeVisible()
  await expect(page.getByText('Hosted by Acme Events')).toBeVisible()
  await expect(page.getByText('AE', { exact: true })).toBeVisible()
  await expect(page.getByText('Talks and workshops.')).toBeVisible()
  const ticket = panel(page).getByRole('listitem').filter({ hasText: 'General admission' })
  await expect(ticket).toContainText('Main hall seating')
  await expect(ticket).toContainText('Free')
  await expect(panel(page).getByText('Prices include VAT.')).toHaveCount(0)
  await shootEveryLook(page, shot, 'event')
})

test('the host block shows the Org’s logo instead of its monogram', async ({ page, request }) => {
  const logo = `${test.info().project.use.baseURL}/venuta.svg`
  const slug = await summit(request, null, logo)
  const shot = screenshots(page)

  await gotoHydrated(page, `/events/${slug}`)

  const host = page.getByText('Hosted by Acme Events')
  await expect(page.locator(`img[src="${logo}"]`)).toBeVisible()
  await expect(page.getByText('AE', { exact: true })).toHaveCount(0)
  await host.scrollIntoViewIfNeeded()
  await shot('host-logo')
})

/** Each Registration state of a viewer, arranged on Tech Summit, and what its ticket panel says. */
const states = [
  {
    state: 'signed out',
    arrange: async () => {},
    shows: [/^Sign in to register$/],
  },
  {
    state: 'registered (free)',
    arrange: async (page: Page, slug: string) => register(await signInPage(page, 'Ada'), slug),
    shows: ["You're registered", 'Free', 'Cancel registration'],
  },
  {
    state: 'registered (paid)',
    arrange: async (page: Page, slug: string) => {
      const ada = await signInPage(page, 'Ada')
      await registerAsSold(ada, slug, { status: 'active', priceCents: 12100 })
      await priceTicketTypes(slug, 12100)
    },
    shows: ["You're registered", 'Paid', 'To cancel a paid registration, write to the organizers.'],
  },
  {
    state: 'payment pending',
    arrange: async (page: Page, slug: string) => {
      const ada = await signInPage(page, 'Ada')
      await registerAsSold(ada, slug, { status: 'pending', priceCents: 12100 })
      await priceTicketTypes(slug, 12100)
    },
    shows: ['Payment in progress', 'Payment pending', 'Pay again', 'Prices include VAT.'],
  },
  {
    state: 'cancelled',
    arrange: async (page: Page, slug: string) => {
      const ada = await signInPage(page, 'Ada')
      await registerAsSold(ada, slug, { status: 'cancelled', priceCents: 0 })
    },
    shows: ['Your registration was cancelled', 'Cancelled', /^Register$/],
  },
  {
    state: 'sold out',
    arrange: async (page: Page, slug: string, request: APIRequestContext) => {
      await register(await signedInPerson(request, 'First'), slug)
      await signInPage(page, 'Ada')
    },
    capacity: 1,
    shows: ['Sold out'],
  },
]

for (const { state, arrange, shows, capacity = null } of states) {
  test(`the ticket panel reads clearly when ${state}`, async ({ page, request }) => {
    const slug = await summit(request, capacity)
    await arrange(page, slug, request)
    const shot = screenshots(page)

    await page.setViewportSize(desktop)
    await gotoHydrated(page, `/events/${slug}`)

    for (const text of shows) {
      await expect(panel(page).getByText(text, { exact: true }).first()).toBeVisible()
    }
    await shootEveryLook(
      page,
      shot,
      state.replace(/\W+/g, ' ').trim().replaceAll(' ', '-'),
      panel(page),
    )
  })
}

test.describe('on a 390px phone', () => {
  test.use({ viewport: phone })

  test('the page stacks into one column with no sideways scrolling, and registering works', async ({
    page,
    request,
  }) => {
    const slug = await summit(request)
    await signInPage(page, 'Ada')
    const shot = screenshots(page)

    await gotoHydrated(page, `/events/${slug}`)
    await expect(page.getByRole('heading', { level: 1, name: 'Tech Summit' })).toBeVisible()
    await shot('top')

    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      phone.width,
    )
    const heading = await page.getByRole('heading', { level: 1 }).boundingBox()
    const tickets = await panel(page).boundingBox()
    // One column: the ticket panel sits below the headline, not beside it.
    expect(tickets?.y).toBeGreaterThan((heading?.y ?? 0) + (heading?.height ?? 0))
    expect((tickets?.x ?? 0) + (tickets?.width ?? 0)).toBeLessThanOrEqual(phone.width)

    const button = panel(page).getByRole('button', { name: 'Register' })
    await button.scrollIntoViewIfNeeded()
    await expect(button).toBeInViewport({ ratio: 1 })
    expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(40)
    await shot('register')
    await button.click()
    await expect(panel(page).getByText("You're registered")).toBeVisible()
    await shot('registered')
  })
})
