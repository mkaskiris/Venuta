import { randomUUID } from 'node:crypto'
import { type APIRequestContext, type Page, test } from '@playwright/test'
import { type OrderTickets, shortCodeOf } from '@venuta/core'
import {
  type Admission,
  datedAdmission,
  type PerformerKind,
  type QuestionInput,
  type QuestionPreset,
  type SeenSession,
  type SessionInput,
  type TicketAnswer,
  type TicketLook,
} from '@venuta/core/rules'
import { openRequestDb, schema } from '@venuta/db'
import { and, eq, inArray } from 'drizzle-orm'
import type { PromoCodeFormInput } from '../src/modules/event/promo-code-input'
import { newClientIp, setOwnClientIp } from './session'

// Arranges a test through Better Auth's /api/auth endpoints instead of the UI,
// so a spec's steps and screenshots show only the feature it tests.

/** A signed-in Person, who calls /api/auth with the cookies of their request context. */
export interface ApiPerson {
  email: string
  post: <T = unknown>(path: string, data: unknown) => Promise<T>
  /** Calls the oRPC procedure at `path` (e.g. `event/create`) through /api/rpc. */
  rpc: <T = unknown>(path: string, input: unknown) => Promise<T>
  /** Calls the oRPC procedure at `path` with a PNG as its `file` input. */
  upload: (path: string, input: Record<string, unknown>, png: Uint8Array) => Promise<void>
}

/** The password of every `personWithPassword`. */
export const password = 'correct horse battery staple'

/** An email address no other test uses. */
export function newEmail() {
  return `${randomUUID()}@example.com`
}

/**
 * Signs up a new Person through `request` (e.g. the `request` fixture), from their own client IP
 * so reruns aren't rate limited. Their code is saved where Better Auth's email OTP plugin keeps it
 * instead of emailed, so the test can still have the Person's one code email a minute.
 * For a Person who uses the page, see `signInPage`.
 */
export async function signedInPerson(
  request: APIRequestContext,
  name: string,
  ip = newClientIp(),
  email = newEmail(),
): Promise<ApiPerson> {
  const origin = test.info().project.use.baseURL ?? 'http://localhost:3000'
  const headers = { origin, 'cf-connecting-ip': ip }

  async function send(path: string, data: unknown): Promise<unknown> {
    const response = await request.post(path, { data, headers })
    if (!response.ok()) {
      throw new Error(`POST ${path}: ${response.status()} ${await response.text()}`)
    }
    return response.json()
  }
  const post = async <T>(path: string, data: unknown) => (await send(`/api/auth${path}`, data)) as T
  const rpc = async <T>(path: string, input: unknown) =>
    ((await send(`/api/rpc/${path}`, { json: input })) as { json: T }).json
  // oRPC's multipart form: the input, `maps` naming where each file goes in it, then the files.
  async function upload(path: string, input: Record<string, unknown>, png: Uint8Array) {
    const response = await request.post(`/api/rpc/${path}`, {
      headers,
      multipart: {
        data: JSON.stringify({ json: { ...input, file: {} }, meta: [], maps: [['file']] }),
        0: { name: 'image.png', mimeType: 'image/png', buffer: Buffer.from(png) },
      },
    })
    if (!response.ok()) throw new Error(`${path}: ${response.status()} ${await response.text()}`)
  }

  const otp = '123456'
  await inAppDb((db) =>
    db.insert(schema.verification).values({
      id: randomUUID(),
      identifier: `sign-in-otp-${email}`,
      value: `${otp}:0`,
      expiresAt: new Date(Date.now() + 60_000),
    }),
  )
  await post('/sign-in/email-otp', { email, otp, name })
  return { email, post, rpc, upload }
}

/** A `signedInPerson` who can also sign in with `password`. Hashing it is the slowest call in a test's setup. */
export async function personWithPassword(request: APIRequestContext, name: string, email?: string) {
  const person = await signedInPerson(request, name, undefined, email)
  await person.rpc('password/set', { password })
  return person
}

/**
 * A new Person signed in in the page's browser context: `page.request` shares
 * its cookies, and the page and its API calls share one client IP.
 */
export async function signInPage(page: Page, name: string, email?: string) {
  const ip = newClientIp()
  await setOwnClientIp(page, ip)
  return signedInPerson(page.request, name, ip, email)
}

export interface ApiOrg {
  id: string
  name: string
  slug: string
}

/** The support email of every Org `createOrg` makes. */
export const supportEmail = 'help@acme.example'

/** Creates an Org owned by `owner`, with a slug no other test uses. */
export function createOrg(owner: ApiPerson, data: { name: string; termsUrl?: string }) {
  const slug = `org-${randomUUID().slice(0, 8)}`
  return owner.post<ApiOrg>('/organization/create', { supportEmail, ...data, slug })
}

/** `inviter` invites `email` to the Org with `role`, which emails the invitation link. */
export function invite(inviter: ApiPerson, org: ApiOrg, email: string, role: 'admin' | 'staff') {
  return inviter.post<{ id: string }>('/organization/invite-member', {
    email,
    role,
    organizationId: org.id,
  })
}

/**
 * Makes `person` a Member of the Org with `role`: the owner invites them and they
 * accept, through the organization plugin's public endpoints. The invitation id
 * comes from the invite's response rather than the email.
 */
export async function addMember(
  owner: ApiPerson,
  org: ApiOrg,
  person: ApiPerson,
  role: 'admin' | 'staff',
) {
  const invitation = await invite(owner, org, person.email, role)
  await person.post('/organization/accept-invitation', { invitationId: invitation.id })
}

/** `owner` gives the Org's Member `person` another `role`. */
export async function changeRole(
  owner: ApiPerson,
  org: ApiOrg,
  person: ApiPerson,
  role: 'admin' | 'staff',
) {
  const { items } = await owner.rpc<{ items: { id: string; email: string }[] }>(
    'member/listOfOrg',
    { orgSlug: org.slug },
  )
  const memberId = items.find(({ email }) => email === person.email)?.id
  await owner.post('/organization/update-member-role', { memberId, role, organizationId: org.id })
}

type TicketType = { id: string; name: string; version: number }

type EventLocation =
  | { kind: 'online'; url: string }
  | { kind: 'in_person'; venueName: string; address: string }

/**
 * `manager` (an owner or admin) creates a Draft Event in the Org, its free
 * Ticket Type holding `capacity`, no limit by default, and described as
 * `ticketDescription` in its `look`, for the whole Event or what it `admits` to; returns its URL segment.
 */
export async function createEvent(
  manager: ApiPerson,
  org: ApiOrg,
  {
    capacity = null,
    ticketDescription = '',
    look,
    admits,
    ...event
  }: {
    title: string
    category?: string
    description?: string
    capacity?: number | null
    ticketDescription?: string
    look?: TicketLook
    admits?: Admission<string>
    namedTickets?: boolean
    startsAt?: string
    endsAt?: string
    timeZone?: string
    location?: EventLocation
  },
) {
  const created = await manager.rpc<{ slug: string; shortCode: string }>('event/create', {
    orgSlug: org.slug,
    event: { ...defaultEvent, ...event },
  })
  if (capacity !== null || ticketDescription || look || admits) {
    const code = created.shortCode
    const [ticket] = await manager.rpc<TicketType[]>('event/ticketTypes', {
      orgSlug: org.slug,
      code,
    })
    if (!ticket) throw new Error('No Ticket Type')
    await manager.rpc('event/updateTicketType', {
      orgSlug: org.slug,
      code,
      ticketTypeId: ticket.id,
      version: ticket.version,
      ticketType: {
        name: ticket.name,
        description: ticketDescription,
        priceCents: 0,
        vatRateBp: 0,
        capacity,
        look,
        ...alwaysOnSale,
        ...(admits ? { admits } : {}),
      },
    })
  }
  return created.slug
}

/** A Published Event with General admission and a free Ticket Type for each of `names`, and the images given. */
export async function eventWithFreeTicketTypes(
  request: APIRequestContext,
  {
    names = ['VIP'],
    cover,
    banner,
    ...event
  }: {
    names?: string[]
    cover?: Uint8Array | undefined
    banner?: Uint8Array | undefined
    namedTickets?: boolean
    startsAt?: string
    endsAt?: string
    timeZone?: string
  } = {},
) {
  const owner = await signedInPerson(request, 'Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    category: 'Conference',
    description: 'Talks and workshops.',
    ...event,
  })
  for (const name of names) {
    await addTicketType(owner, org, slug, { name, priceCents: 0, vatRateBp: 0 })
  }
  for (const [slot, image] of Object.entries({ cover, banner })) {
    if (image) await setEventImage(owner, org, slug, slot, image)
  }
  await publishEvent(owner, org, slug)
  return slug
}

/**
 * Tech Summit of an Org with terms, whose Stripe account exists only in the database: free General
 * admission, and `types` each at its price. A new Person owns it unless `organizer` does.
 */
export async function summit(
  request: APIRequestContext,
  {
    types = { Standard: { priceCents: 3500 }, Gold: { priceCents: 6000 } },
    organizer,
    ...event
  }: {
    organizer?: ApiPerson
    types?: Record<string, { priceCents: number; capacity?: number }>
    namedTickets?: boolean
    capacity?: number
  } = {},
) {
  const owner = organizer ?? (await signedInPerson(request, 'Olive Owner'))
  const org = await createOrg(owner, { name: 'Acme', termsUrl: 'https://acme.example/terms' })
  await connectStripe(org, 'acct_e2e')
  const slug = await createEvent(owner, org, { title: 'Tech Summit', ...event })
  for (const [name, { capacity }] of Object.entries(types)) {
    await addTicketType(owner, org, slug, {
      name,
      priceCents: 0,
      vatRateBp: 0,
      ...(capacity && { capacity }),
    })
  }
  await publishEvent(owner, org, slug)
  // Adding or publishing a paid one asks Stripe about the account.
  for (const [name, { priceCents }] of Object.entries(types)) {
    await priceTicketTypes(slug, priceCents, name)
  }
  return { owner, org, slug }
}

/** `person` registers for the Published Event at URL segment `slug`, on its first Ticket Type, with `answers` on every ticket and each in its own `sessions`. */
export async function register(
  person: ApiPerson,
  slug: string,
  tickets: number | NonNullable<OrderTickets[number]['attendees']> = 1,
  answers: TicketAnswer[] = [],
  repeat = false,
  promoCode: string | null = null,
  sessions?: SeenSession[][],
) {
  const code = shortCodeOf(slug)
  const { event } = await person.rpc<{
    event: {
      startsAt: string
      endsAt: string
      timeZone: string
      ticketTypes: (TicketType & { admits: Admission; sessions: SeenSession[] })[]
    }
  }>('event/getPublished', { code })
  const [ticket] = event.ticketTypes
  if (!ticket) throw new Error('No Ticket Type')
  const times = {
    startsAt: new Date(event.startsAt),
    endsAt: new Date(event.endsAt),
    timeZone: event.timeZone,
  }
  const line =
    typeof tickets === 'number'
      ? { quantity: tickets }
      : { quantity: tickets.length, attendees: tickets }
  const { admits } = ticket
  const picked = admits.kind === 'sessions' ? ticket.sessions.slice(0, admits.count) : undefined
  await person.rpc('event/register', {
    code,
    times: { startsAt: event.startsAt, endsAt: event.endsAt },
    tickets: [
      {
        ticketTypeId: ticket.id,
        admits: datedAdmission(admits, times),
        ...line,
        sessions:
          sessions?.slice(0, line.quantity) ?? (picked && Array(line.quantity).fill(picked)),
        answers: Array(line.quantity).fill(answers),
      },
    ],
    repeat,
    promoCode,
  })
}

/** `person` cancels their first active ticket, a free one, for the Event at URL segment `slug`. */
export async function cancelTicket(person: ApiPerson, slug: string) {
  const code = shortCodeOf(slug)
  const { tickets } = await person.rpc<{ tickets: { id: string; cancelled: boolean }[] }>(
    'event/getTickets',
    { code },
  )
  const ticket = tickets.find(({ cancelled }) => !cancelled)
  if (!ticket) throw new Error('No ticket')
  await person.rpc('event/cancelRegistration', { code, registrationId: ticket.id })
}

/** What `createEvent` sets on an Event unless told otherwise. */
const defaultEvent = {
  description: '',
  startsAt: '2099-05-20T09:00',
  endsAt: '2099-05-20T17:00',
  timeZone: 'Europe/Athens',
  location: { kind: 'in_person', venueName: 'Megaron', address: 'Vasilissis Sofias, Athens' },
  currency: 'EUR',
}

function getEvent(manager: ApiPerson, org: ApiOrg, slug: string) {
  return manager.rpc<{ version: number }>('event/get', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
  })
}

/** `manager` sets the cover or banner of the Org's Event at URL segment `slug`. */
export async function setEventImage(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  slot: string,
  image: Uint8Array,
) {
  const { version } = await getEvent(manager, org, slug)
  const target = { orgSlug: org.slug, code: shortCodeOf(slug), version }
  await manager.upload('event/setImage', { ...target, slot }, image)
}

/** `manager` publishes the Org's Draft Event at URL segment `slug`. */
export async function publishEvent(manager: ApiPerson, org: ApiOrg, slug: string) {
  const { version } = await getEvent(manager, org, slug)
  await manager.rpc('event/changeStatus', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    version,
    status: 'published',
  })
}

type PromoCodeEntry = Partial<PromoCodeFormInput> & Pick<PromoCodeFormInput, 'code'>

/** What the promo code form sends for `promoCode`: no discount or limits unless it has them. */
export const promoCodeEntry = (promoCode: PromoCodeEntry): PromoCodeFormInput => ({
  discount: null,
  ticketTypeIds: null,
  maxTickets: null,
  startsAt: null,
  endsAt: null,
  timeZone: defaultEvent.timeZone,
  ...promoCode,
})

/** `manager` adds a promo code to the Org's Event at URL segment `slug`: no discount or limits unless `promoCode` has them. */
export async function addPromoCode(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  promoCode: PromoCodeEntry,
) {
  await manager.rpc('event/addPromoCode', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    promoCode: promoCodeEntry(promoCode),
  })
}

/** `manager` closes the details of the Org's Event at URL segment `slug` `daysBefore` days before it starts. */
export async function closeDetails(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  daysBefore: number | null,
) {
  const { version } = await getEvent(manager, org, slug)
  const input = { orgSlug: org.slug, code: shortCodeOf(slug), version, daysBefore }
  await manager.rpc('event/setDetailsClose', input)
}

/** Times 3 days from now, so that details closing 7 days before are closed already. */
export function inThreeDays() {
  const day = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  return { startsAt: `${day}T09:00`, endsAt: `${day}T17:00` }
}

/** `manager` cancels the Org's Published Event at URL segment `slug`. */
export async function cancelEvent(manager: ApiPerson, org: ApiOrg, slug: string) {
  const { version } = await getEvent(manager, org, slug)
  await manager.rpc('event/cancel', { orgSlug: org.slug, code: shortCodeOf(slug), version })
}

type AppDb = ReturnType<typeof openRequestDb>['db']

/** Runs `write` on the app's database, for state no procedure arranges. */
async function inAppDb<T>(write: (db: AppDb) => Promise<T>) {
  const { db, close } = openRequestDb(process.env.DATABASE_URL ?? '')
  try {
    return await write(db)
  } finally {
    await close()
  }
}

/** As `inAppDb`, with the id of the Event at URL segment `slug`. */
function onEventInAppDb<T>(slug: string, write: (db: AppDb, eventId: string) => Promise<T>) {
  return inAppDb(async (db) => {
    const [found] = await db
      .select({ id: schema.event.id })
      .from(schema.event)
      .where(eq(schema.event.shortCode, shortCodeOf(slug) ?? ''))
    if (!found) throw new Error(`No Event at ${slug}`)
    return write(db, found.id)
  })
}

/**
 * Moves the Event at URL segment `slug` into the past, to `day`, straight in the app's database:
 * no procedure accepts an end that has passed.
 */
export function endEvent(slug: string, day = '2025-05-20') {
  return moveEvent(slug, {
    startsAt: new Date(`${day}T06:00:00Z`),
    endsAt: new Date(`${day}T14:00:00Z`),
  })
}

/** Starts the Event at URL segment `slug`, which `createEvent` ends in 2099, without ending it. */
export function startEvent(slug: string) {
  return moveEvent(slug, { startsAt: new Date('2025-05-20T06:00:00Z') })
}

/** Moves the Event at URL segment `slug` so that it lasts three days and today is Day `day`: 0 is the day before it. */
export function moveToDay(slug: string, day: number) {
  const startsAt = Date.now() - (day - 1) * 86_400_000
  return moveEvent(slug, {
    startsAt: new Date(startsAt),
    endsAt: new Date(startsAt + 2 * 86_400_000 + 3_600_000),
  })
}

async function moveEvent(slug: string, times: { startsAt: Date; endsAt?: Date }) {
  await onEventInAppDb(slug, (db, eventId) =>
    db.update(schema.event).set(times).where(eq(schema.event.id, eventId)),
  )
}

/** Ends the promo code `promoCode` of the Event at URL segment `slug`, straight in the app's database: no procedure accepts an end that has passed. */
export async function endPromoCode(slug: string, promoCode: string) {
  await onEventInAppDb(slug, (db, eventId) =>
    db
      .update(schema.promoCode)
      .set({ endsAt: new Date('2026-01-01T00:00:00Z') })
      .where(and(eq(schema.promoCode.code, promoCode), eq(schema.promoCode.eventId, eventId))),
  )
}

/**
 * Prices every Ticket Type of the Event at URL segment `slug`, or its one called `name`, at `priceCents`,
 * straight in the app's database: a paid price needs a Stripe account.
 */
export async function priceTicketTypes(slug: string, priceCents: number, name?: string) {
  await onEventInAppDb(slug, (db, eventId) =>
    db
      .update(schema.ticketType)
      .set({ priceCents })
      .where(
        and(
          eq(schema.ticketType.eventId, eventId),
          name === undefined ? undefined : eq(schema.ticketType.name, name),
        ),
      ),
  )
}

/** Changes when the Ticket Type `name` of the Event at URL segment `slug` is on sale, straight in the app's database. */
export async function setSales(
  slug: string,
  name: string,
  period: { salesStartAt?: Date; salesEndAt?: Date },
) {
  await onEventInAppDb(slug, (db, eventId) =>
    db
      .update(schema.ticketType)
      .set(period)
      .where(and(eq(schema.ticketType.eventId, eventId), eq(schema.ticketType.name, name))),
  )
}

/** Limits the Ticket Type `name` of the Event at URL segment `slug` to exactly `sessions`, straight in the app's database. */
export async function limitToSessions(slug: string, name: string, sessions: { id: string }[]) {
  await onEventInAppDb(slug, async (db, eventId) => {
    const [type] = await db
      .update(schema.ticketType)
      .set({ sessionScope: 'listed' })
      .where(and(eq(schema.ticketType.eventId, eventId), eq(schema.ticketType.name, name)))
      .returning()
    if (!type) throw new Error(`No Ticket Type ${name}`)
    const { id: ticketTypeId, organizationId } = type
    await db
      .delete(schema.ticketTypeSession)
      .where(eq(schema.ticketTypeSession.ticketTypeId, ticketTypeId))
    await db
      .insert(schema.ticketTypeSession)
      .values(sessions.map(({ id }) => ({ organizationId, eventId, ticketTypeId, sessionId: id })))
  })
}

/**
 * Marks the live ticket naming `attendeeEmail` checked in, straight in the app's database:
 * no procedure checks a ticket in yet.
 */
export async function checkIn(attendeeEmail: string) {
  await inAppDb((db) =>
    db
      .update(schema.registration)
      .set({ checkedInAt: new Date() })
      .where(
        and(
          eq(schema.registration.attendeeEmail, attendeeEmail),
          eq(schema.registration.status, 'active'),
        ),
      ),
  )
}

/** `member` undoes the Check-in of the live ticket naming `attendeeEmail` at the Org's Event at URL segment `slug`. */
export async function undoCheckIn(
  member: ApiPerson,
  org: ApiOrg,
  slug: string,
  attendeeEmail: string,
) {
  const target = { orgSlug: org.slug, code: shortCodeOf(slug) }
  const { items } = await member.rpc<{ items: { id: string; email: string; version: number }[] }>(
    'event/listRegistrations',
    target,
  )
  const seat = items.find(({ email }) => email === attendeeEmail)
  if (!seat) throw new Error(`No ticket of ${attendeeEmail}`)
  await member.rpc('event/undoCheckIn', {
    ...target,
    registrationId: seat.id,
    version: seat.version,
  })
}

/** The developer's pre-onboarded Stripe test account, or undefined when this machine has none. */
export function testStripeAccount() {
  return process.env.STRIPE_SECRET_KEY ? process.env.STRIPE_TEST_CONNECTED_ACCOUNT : undefined
}

/**
 * Connects the Stripe test account `accountId` to the Org, straight in the
 * app's database: onboarding a new account needs a real Stripe login.
 */
export async function connectStripe(org: ApiOrg, accountId: string) {
  await inAppDb((db) =>
    db
      .update(schema.organization)
      .set({
        paymentProvider: 'stripe',
        paymentAccountId: accountId,
        paymentConnectedAt: new Date(),
      })
      .where(eq(schema.organization.slug, org.slug)),
  )
}

/** Leaves the Org's paid Ticket Types on sale with no Stripe account, as a race can (VEN-58). */
export async function disconnectStripe(org: ApiOrg) {
  await inAppDb((db) =>
    db
      .update(schema.organization)
      .set({ paymentConnectedAt: null })
      .where(eq(schema.organization.slug, org.slug)),
  )
}

/** A Published Event run by a new Org that Olive Owner owns; returns its URL segment. */
export async function publishedEvent(
  request: APIRequestContext,
  event: Parameters<typeof createEvent>[2],
  orgFields: { name?: string } = {},
) {
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme', ...orgFields })
  const slug = await createEvent(owner, org, event)
  await publishEvent(owner, org, slug)
  return slug
}

/** `manager` edits the Org's Event at URL segment `slug`; what `event` leaves out is as `createEvent` sets it. */
export async function editEvent(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  event: {
    title: string
    startsAt?: string
    endsAt?: string
    namedTickets?: boolean
    location?: EventLocation
    timeZone?: string
  },
) {
  const { version } = await getEvent(manager, org, slug)
  await manager.rpc('event/update', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    version,
    event: { ...defaultEvent, ...event },
  })
}

/** `manager` renames the Org's Event at URL segment `slug`, keeping the rest as `createEvent` sets it. */
export function renameEvent(manager: ApiPerson, org: ApiOrg, slug: string, title: string) {
  return editEvent(manager, org, slug, { title })
}

/**
 * Registers `person` for the Event at URL segment `slug` as sold at `priceCents`
 * and now `status`, set straight in the app's database: buying needs Stripe.
 */
export async function registerAsSold(
  person: ApiPerson,
  slug: string,
  sold: { status: 'active' | 'cancelled'; priceCents: number },
  guest?: { name: string; email: string },
) {
  await register(person, slug, guest ? [guest] : 1)
  await setRegistrations(person, slug, sold)
}

/** Makes every Registration `person` bought for the Event at URL segment `slug` as `sold` says, straight in the app's database. */
export async function setRegistrations(
  person: ApiPerson,
  slug: string,
  sold: { status: 'pending' | 'active' | 'cancelled'; priceCents: number },
) {
  await onEventInAppDb(slug, (db, eventId) =>
    db
      .update(schema.registration)
      .set({ ...sold, cancelledAt: sold.status === 'cancelled' ? new Date() : null })
      .where(
        and(
          eq(schema.registration.eventId, eventId),
          inArray(
            schema.registration.orderId,
            db
              .select({ id: schema.order.id })
              .from(schema.order)
              .innerJoin(schema.person, eq(schema.person.id, schema.order.personId))
              .where(eq(schema.person.email, person.email)),
          ),
        ),
      ),
  )
}

/** An unpaid Checkout: the Order, its Registration and its payment are all pending. */
export async function arrangePendingCheckout(buyer: ApiPerson, slug: string, priceCents: number) {
  const accountId = 'acct_e2e'
  const checkoutId = `cs_${randomUUID()}`
  await register(buyer, slug)
  await setRegistrations(buyer, slug, { status: 'pending', priceCents })
  const orderId = await recordPayment(buyer, { accountId, checkoutId, amountCents: priceCents })
  return { accountId, checkoutId, orderId }
}

/**
 * `buyer` buys one more ticket, for `guest`, and its payment isn't confirmed yet. `confirm` does
 * that, set straight in the app's database as Stripe's webhook would.
 */
export async function buyUnconfirmed(
  buyer: ApiPerson,
  slug: string,
  guest: { name: string; email: string },
  priceCents: number,
) {
  await register(buyer, slug, [guest], [], true)
  const orderId = await inAppDb(async (db) => {
    const [bought] = await db
      .select({ orderId: schema.registration.orderId })
      .from(schema.registration)
      .where(eq(schema.registration.attendeeEmail, guest.email))
    if (!bought) throw new Error(`No ticket for ${guest.email}`)
    return bought.orderId
  })
  const set = (order: 'pending' | 'completed', registration: 'pending' | 'active') =>
    inAppDb((db) =>
      db.transaction(async (tx) => {
        await tx
          .update(schema.order)
          .set({ status: order, totalCents: priceCents })
          .where(eq(schema.order.id, orderId))
        await tx
          .update(schema.registration)
          .set({ status: registration, priceCents })
          .where(eq(schema.registration.orderId, orderId))
      }),
    )
  await set('pending', 'pending')
  return { orderId, confirm: () => set('completed', 'active') }
}

/** Records a pending Checkout or completed payment for `person`'s one Order, or their one for the Event at `slug`. */
export async function recordPayment(
  person: ApiPerson,
  payment: { accountId: string; amountCents: number } & (
    | { paymentId: string; invoiceId?: string }
    | { checkoutId: string }
  ),
  slug?: string,
) {
  return inAppDb(async (db) => {
    const [order] = await db
      .select({ id: schema.order.id, organizationId: schema.order.organizationId })
      .from(schema.order)
      .innerJoin(schema.person, eq(schema.person.id, schema.order.personId))
      .innerJoin(schema.event, eq(schema.event.id, schema.order.eventId))
      .where(
        and(
          eq(schema.person.email, person.email),
          slug ? eq(schema.event.shortCode, shortCodeOf(slug) ?? '') : undefined,
        ),
      )
    if (!order) throw new Error(`No Order of ${person.email}`)
    if ('checkoutId' in payment) {
      await db
        .update(schema.order)
        .set({ status: 'pending', totalCents: payment.amountCents })
        .where(
          and(eq(schema.order.organizationId, order.organizationId), eq(schema.order.id, order.id)),
        )
    }
    await db.insert(schema.payment).values({
      id: randomUUID(),
      organizationId: order.organizationId,
      orderId: order.id,
      provider: 'stripe',
      providerAccountId: payment.accountId,
      providerInvoiceId: 'invoiceId' in payment ? payment.invoiceId : null,
      providerPaymentId: 'paymentId' in payment ? payment.paymentId : null,
      providerCheckoutId: 'checkoutId' in payment ? payment.checkoutId : null,
      amountCents: payment.amountCents,
      currency: defaultEvent.currency,
      status: 'checkoutId' in payment ? 'pending' : 'succeeded',
    })
    return order.id
  })
}

/** `buyer`'s paid Order for the Event at URL segment `slug` gets a succeeded refund, set straight in the app's database as Stripe's webhook would. */
export async function recordRefund(buyer: ApiPerson, slug: string, amountCents: number) {
  await inAppDb(async (db) => {
    const [paid] = await db
      .select({ id: schema.payment.id, organizationId: schema.payment.organizationId })
      .from(schema.payment)
      .innerJoin(schema.order, eq(schema.order.id, schema.payment.orderId))
      .innerJoin(schema.person, eq(schema.person.id, schema.order.personId))
      .innerJoin(schema.event, eq(schema.event.id, schema.order.eventId))
      .where(
        and(
          eq(schema.person.email, buyer.email),
          eq(schema.event.shortCode, shortCodeOf(slug) ?? ''),
        ),
      )
    if (!paid) throw new Error(`No payment of ${buyer.email}`)
    await db.insert(schema.refund).values({
      id: randomUUID(),
      organizationId: paid.organizationId,
      paymentId: paid.id,
      providerRefundId: `re_${randomUUID()}`,
      amountCents,
      status: 'succeeded',
      createdAt: new Date(),
    })
  })
}

/** What the Ticket Type form sends for one without a start or an end of sales. */
export const alwaysOnSale = {
  admits: { kind: 'event' },
  salesStartAt: null,
  salesEndAt: null,
  timeZone: defaultEvent.timeZone,
}

/** `manager` adds a Ticket Type, without a limit unless told otherwise, to the Org's Draft Event at URL segment `slug`. */
export async function addTicketType(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  ticketType: {
    name: string
    priceCents: number
    vatRateBp: number
    capacity?: number
    admits?: Admission<string>
  },
) {
  await manager.rpc('event/addTicketType', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    ticketType: { ...alwaysOnSale, capacity: null, ...ticketType },
  })
}

/** `manager` adds a Performer to the Org's Event at URL segment `slug`. */
export function addPerformer(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  performer: {
    kind?: PerformerKind
    name: string
    headline?: string
    company?: string
    bio?: string
  },
) {
  return manager.rpc<{ id: string; version: number }>('event/addPerformer', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    performer: { kind: 'speaker', ...performer },
  })
}

export function addSession(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  session: {
    title: string
    day: number
    startsAt: string
    endsAt: string
    description?: string
    room?: string
    entry?: 'chosen' | 'open'
    places?: number | null
    performerIds?: string[]
  },
) {
  return manager.rpc<SessionInput & { id: string; version: number }>('event/addSession', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    session,
  })
}

/** `manager` changes the Session as `addSession` returned it. */
export async function editSession(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  session: Awaited<ReturnType<typeof addSession>>,
  change: Partial<SessionInput>,
) {
  const { id: sessionId, version, ...before } = session
  await manager.rpc('event/updateSession', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    sessionId,
    version,
    session: { ...before, ...change },
  })
}

/** `manager` shows the agenda of the Org's Event at URL segment `slug` to visitors, or hides it. */
export async function showAgenda(manager: ApiPerson, org: ApiOrg, slug: string, shown = true) {
  const { version } = await getEvent(manager, org, slug)
  const code = shortCodeOf(slug)
  await manager.rpc('event/setAgendaShown', { orgSlug: org.slug, code, version, shown })
}

/** `manager` adds the ready-made question `preset` to the Org's Event at URL segment `slug`. */
export function addPresetQuestion(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  preset: QuestionPreset,
) {
  return manager.rpc<{
    id: string
    version: number
    choices: { id: string; label: string }[]
  }>('event/addPresetQuestion', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    preset,
  })
}

/** `manager` adds a question of their own to the Org's Event at URL segment `slug`. */
export function addQuestion(
  manager: ApiPerson,
  org: ApiOrg,
  slug: string,
  question: QuestionInput,
) {
  return manager.rpc<{
    id: string
    version: number
    choices: { id: string; label: string }[]
  }>('event/addQuestion', {
    orgSlug: org.slug,
    code: shortCodeOf(slug),
    question,
  })
}

/** An in-person Event, with `sessions`, and the two codes its Buyer can show at the door. */
export async function ticketsAtDoor(
  page: Page,
  request: APIRequestContext,
  event: { endsAt?: string; admits?: Admission<string> } = {},
  sessions: Parameters<typeof addSession>[3][] = [],
) {
  const staff = await signInPage(page, 'Sam Staff')
  const owner = await signedInPerson(request, 'Olive Owner')
  const org = await createOrg(owner, { name: 'Acme' })
  const slug = await createEvent(owner, org, {
    title: 'Tech Summit',
    timeZone: 'Asia/Tokyo',
    ...event,
  })
  await publishEvent(owner, org, slug)
  for (const session of sessions) await addSession(owner, org, slug, session)
  // Only then can its Buyer pick Sessions.
  if (event.admits?.kind === 'sessions') await showAgenda(owner, org, slug)
  await addMember(owner, org, staff, 'staff')
  const buyer = await signedInPerson(request, 'Ada Buyer')
  await register(buyer, slug, 2)
  const code = shortCodeOf(slug)
  const viewer = await buyer.rpc<{ tickets: { id: string; own: boolean }[] }>('event/getTickets', {
    code,
  })
  const codes = await buyer.rpc<{ id: string; checkInToken: string }[]>('event/ticketCodes', {
    code,
  })
  function token(own: boolean) {
    const ticket = viewer.tickets.find((seat) => seat.own === own)
    const found = codes.find(({ id }) => id === ticket?.id)
    if (!found) throw new Error('Missing ticket code')
    return found.checkInToken
  }
  return {
    slug,
    url: `/orgs/${org.slug}/events/${slug}/attendees`,
    buyer,
    named: token(true),
    unnamed: token(false),
  }
}

type OwnTicket = { id: string; own: boolean; edit: { version: number } | null }

/** `person` gives their own ticket places in exactly `sessions`. */
export async function chooseSessions(person: ApiPerson, slug: string, sessions: { id: string }[]) {
  const code = shortCodeOf(slug)
  const { tickets } = await person.rpc<{ tickets: OwnTicket[] }>('event/getTickets', { code })
  const registrationId = tickets.find(({ own }) => own)?.id
  const { version } = await person.rpc<{ version: number }>('event/sessionChoices', {
    code,
    registrationId,
  })
  const sessionIds = sessions.map(({ id }) => id)
  await person.rpc('event/changeSessions', { code, registrationId, version, sessionIds })
}
