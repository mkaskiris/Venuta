import { randomInt, randomUUID } from 'node:crypto'
import { type EmailMessage, imageUrls } from '@venuta/core'
import { InMemoryImageStore, InMemoryMailer, InMemoryPayments } from '@venuta/core/testing'
import { type Db, schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { type Auth, createAuth } from '#/auth/auth.server'
import type { ORPCContext } from '#/orpc/procedures'
import { secondTestDb, testDb } from './db'

export const testBaseUrl = 'http://localhost:3000'
export const testSecret = 'test-secret-at-least-32-chars-long!!'

/** Where the tests' images are served from, with the transformations of a deployed app. */
export const testImageUrl = imageUrls({
  baseUrl: 'https://images.venuta.test',
  transformations: true,
})

/** A real Better Auth instance on the test database, with mail, images and Stripe in memory. */
export function createTestAuth() {
  const db = testDb()
  const mailer = new InMemoryMailer()
  const auth = createAuth({
    db,
    mailer,
    imageUrl: testImageUrl,
    baseUrl: testBaseUrl,
    secret: testSecret,
  })
  return {
    auth,
    db,
    mailer,
    imageStore: new InMemoryImageStore(),
    payments: new InMemoryPayments(),
  }
}

export function createBurstAuth() {
  const mailer = new BurstMailer()
  const auth = createAuth({
    db: testDb(),
    mailer,
    imageUrl: testImageUrl,
    baseUrl: testBaseUrl,
    secret: testSecret,
  })
  return { auth, mailer }
}

class BurstMailer extends InMemoryMailer {
  #outstanding = 0
  #deliver = () => {}
  readonly #delivering = new Promise<void>((resolve) => {
    this.#deliver = resolve
  })

  /** Starts `requests` at once; emails go out when each request has sent one or been answered. */
  burst<T>(requests: (() => Promise<T>)[]) {
    this.#outstanding = requests.length
    return Promise.all(requests.map((request) => request().finally(() => this.#arrive())))
  }

  override async send(message: EmailMessage) {
    this.#arrive()
    await this.#delivering
    await super.send(message)
  }

  #arrive() {
    this.#outstanding -= 1
    if (this.#outstanding === 0) this.#deliver()
  }
}

/**
 * The context on a second pool, so two calls in a race are sure to hold
 * separate connections.
 */
export function onOwnConnection(context: ORPCContext): ORPCContext {
  const db = secondTestDb()
  return { ...context, getDb: () => db }
}

/** The oRPC context for a call made with `headers`. */
export function testContext(
  { auth, db, mailer, imageStore, payments }: ReturnType<typeof createTestAuth>,
  headers = new Headers(),
): ORPCContext {
  return {
    getDb: () => db,
    getAuth: () => auth,
    mailer,
    imageStore,
    imageUrl: testImageUrl,
    payments,
    baseUrl: testBaseUrl,
    headers,
  }
}

type SignUpInput = ReturnType<typeof newSignUp>

/** A sign-up input with an address no other test uses. */
export function newSignUp(name = 'Ada Lovelace') {
  return { name, email: `${randomUUID()}@example.com`, password: 'correct horse battery staple' }
}

/** A client IP no other test uses, so rate limits don't leak between tests. */
export function newClientIp() {
  return `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`
}

/** A JSON POST to a Better Auth endpoint through its HTTP handler (rate limits apply). */
export function authPost(
  auth: Auth,
  path: string,
  body: unknown,
  ip = newClientIp(),
  headers?: Headers,
) {
  return auth.handler(
    new Request(`${testBaseUrl}/api/auth${path}`, {
      method: 'POST',
      headers: {
        ...Object.fromEntries(headers ?? []),
        'content-type': 'application/json',
        origin: testBaseUrl,
        'cf-connecting-ip': ip,
      },
      body: JSON.stringify(body),
    }),
  )
}

export async function personByEmail(db: Db, email: string) {
  const [person] = await db.select().from(schema.person).where(eq(schema.person.email, email))
  return person
}

/** Every email sent to `email`, oldest first. */
export function sentTo(mailer: InMemoryMailer, email: string) {
  return mailer.sent.filter((m) => m.to.some((to) => to.email === email))
}

export function lastCodeSentTo(mailer: InMemoryMailer, email: string) {
  const code = sentTo(mailer, email)
    .at(-1)
    ?.text?.match(/\b\d{6}\b/)?.[0]
  if (!code) throw new Error(`No sign-in code sent to ${email}`)
  return code
}

/** The link in the most recent email sent to `email`. */
export function lastLinkSentTo(mailer: InMemoryMailer, email: string): string {
  const link = sentTo(mailer, email)
    .at(-1)
    ?.text?.match(/https?:\/\/\S+/)?.[0]
  if (!link) throw new Error(`No link sent to ${email}`)
  return link
}

/** Signs up as the app does: an emailed code, then a password. Returns the session's request headers. */
export async function signUpVerifiedAndSignIn(
  auth: Auth,
  mailer: InMemoryMailer,
  { name, email, password }: SignUpInput,
): Promise<Headers> {
  const headers = await signInByCode(auth, mailer, email, name)
  await auth.api.setPassword({ body: { newPassword: password }, headers })
  return headers
}

/** Signs in with an emailed code, which creates a new Person. Returns the session's request headers. */
export async function signInByCode(
  auth: Auth,
  mailer: InMemoryMailer,
  email: string,
  name?: string,
): Promise<Headers> {
  await auth.api.sendVerificationOTP({ body: { email, type: 'sign-in' } })
  const { headers } = await auth.api.signInEmailOTP({
    body: { email, otp: lastCodeSentTo(mailer, email), ...(name === undefined ? {} : { name }) },
    returnHeaders: true,
  })
  const cookie = headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ')
  return new Headers({ cookie })
}

/** The oRPC context of a newly signed-up, verified and signed-in Person. */
export async function signedInPerson(name: string) {
  const services = createTestAuth()
  const headers = await signInByCode(services.auth, services.mailer, newSignUp().email, name)
  return testContext(services, headers)
}

/**
 * A newly signed-up, verified and signed-in Person, added to the Org as a
 * Member with `role` through the organization plugin's server-only addMember.
 */
export async function signedInMember(organizationId: string, role: 'admin' | 'staff') {
  const context = await signedInPerson(`An ${role}`)
  const userId = await idOf(context)
  await context.getAuth().api.addMember({ body: { userId, role, organizationId } })
  return context
}

/** Each caller and the error they get; only staff differ between reading and changing. */
export function refusals(forStaff: 'FORBIDDEN' | null) {
  return [
    ['owner', null],
    ['admin', null],
    ['staff', forStaff],
    ['non-Member', 'NOT_FOUND'],
    ['signed out', 'UNAUTHORIZED'],
  ] as const
}

type Caller = ReturnType<typeof refusals>[number][0]

/** The context of someone with `caller`'s relation to the Org, on the owner's Stripe, as every request shares Stripe. */
export async function contextOf(caller: Caller, org: { owner: ORPCContext; orgId: string }) {
  const context = await personOf(caller, org)
  return { ...context, payments: org.owner.payments }
}

async function personOf(caller: Caller, org: { owner: ORPCContext; orgId: string }) {
  switch (caller) {
    case 'owner':
      return org.owner
    case 'admin':
    case 'staff':
      return signedInMember(org.orgId, caller)
    case 'non-Member':
      return signedInPerson('Stranger')
    case 'signed out':
      return testContext(createTestAuth())
  }
}

/** The id of the context's signed-in Person. */
export async function idOf(context: ORPCContext) {
  const session = await context.getAuth().api.getSession({ headers: context.headers })
  if (!session) throw new Error('Not signed in')
  return session.user.id
}

/** The email address of the context's signed-in Person. */
export async function emailOf(context: ORPCContext) {
  const session = await context.getAuth().api.getSession({ headers: context.headers })
  if (!session) throw new Error('Not signed in')
  return session.user.email
}

/** A valid Org slug no other test uses. */
export function newSlug(prefix = 'org') {
  return `${prefix}-${randomUUID().slice(0, 8)}`
}

/** Creates an Org as the context's Person, through Better Auth's endpoint. */
export function createOrg(
  context: ORPCContext,
  body: { name: string; slug: string; supportEmail?: string; termsUrl?: string },
) {
  return context.getAuth().api.createOrganization({
    body: { supportEmail: 'help@acme.example', ...body },
    headers: context.headers,
  })
}

/**
 * An Org named Acme, owned by a new signed-in Person. `mailer` records what
 * the owner's requests send, starting empty; `payments` is the owner's Stripe.
 */
export async function ownedOrg() {
  const services = createTestAuth()
  const headers = await signInByCode(services.auth, services.mailer, newSignUp().email, 'Owner')
  const owner = testContext(services, headers)
  const slug = newSlug()
  const created = await createOrg(owner, { name: 'Acme', slug })
  if (!created) throw new Error('Org not created')
  services.mailer.clear()
  return { owner, mailer: services.mailer, payments: services.payments, orgId: created.id, slug }
}
