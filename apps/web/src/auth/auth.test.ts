import type { EmailMessage } from '@venuta/core'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Auth, createAuth } from '#/auth/auth.server'
import {
  authPost,
  createTestAuth,
  lastCodeSentTo,
  lastLinkSentTo,
  newClientIp,
  newSignUp,
  personByEmail,
  sentTo,
  signUpVerifiedAndSignIn,
  testBaseUrl,
  testSecret,
} from '#/testing/auth'
import { testDb } from '#/testing/db'

describe('sign-up with email and password', () => {
  it('creates a Person and their Profile', async () => {
    const { auth, db } = createTestAuth()
    const input = newSignUp('Grace Hopper')

    await auth.api.signUpEmail({ body: input })

    const person = await personByEmail(db, input.email)
    expect(person).toMatchObject({ name: 'Grace Hopper', emailVerified: false })

    const profiles = await db
      .select()
      .from(schema.profile)
      .where(eq(schema.profile.personId, person?.id ?? ''))
    expect(profiles).toEqual([
      expect.objectContaining({
        name: 'Grace Hopper',
        headline: null,
        company: null,
        avatarUrl: null,
      }),
    ])
  })

  // Sign-up creates the Profile in Better Auth's user.create.after hook, which runs
  // after the Person is committed.
  describe('when the Profile cannot be created', () => {
    beforeAll(async () => {
      // Fault injection on the throwaway test database.
      const { db } = createTestAuth()
      await db.execute(sql`
        create function fail_profile() returns trigger language plpgsql as $$
        begin raise exception 'profile insert failed'; end $$;
        create trigger fail_profile before insert on profile
        for each row when (new.name = 'Profile Fails') execute function fail_profile();
      `)
    })

    it('still signs up the Person and sends the verification email', async () => {
      const { auth, db, mailer } = createTestAuth()
      const input = newSignUp('Profile Fails')

      const response = await authPost(auth, '/sign-up/email', input)

      expect(response.status).toBe(200)
      expect(await personByEmail(db, input.email)).toBeDefined()
      expect(lastLinkSentTo(mailer, input.email)).toContain('/api/auth/verify-email?token=')
    })
  })

  it('sends a verification email through the Mailer, without the name they typed', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp('<b>Mallory</b>')

    await auth.api.signUpEmail({ body: input })

    expect(mailer.sent).toHaveLength(1)
    const [email] = mailer.sent
    expect(email?.to).toEqual([{ email: input.email }])
    expect(`${email?.subject}${email?.text}${email?.html}`).not.toContain('Mallory')
    expect(lastLinkSentTo(mailer, input.email)).toContain('/api/auth/verify-email?token=')
  })

  it('answers a duplicate sign-up for a verified Person like a new one and emails the owner instead', async () => {
    const { auth, db, mailer } = createTestAuth()
    const input = newSignUp('Owner')
    await auth.api.signUpEmail({ body: input })
    await auth.handler(new Request(lastLinkSentTo(mailer, input.email)))
    const owner = await personByEmail(db, input.email)
    mailer.clear()

    const response = await auth.api.signUpEmail({
      body: { ...input, name: 'Intruder', password: 'another password entirely' },
    })

    expect(response).toMatchObject({ token: null, user: { email: input.email } })
    expect(sentTo(mailer, input.email).map((m) => m.subject)).toEqual([
      'You already have a Venuta account',
    ])
    expect(await personByEmail(db, input.email)).toEqual(owner)
    const profiles = await db
      .select()
      .from(schema.profile)
      .where(eq(schema.profile.personId, owner?.id ?? ''))
    expect(profiles).toEqual([expect.objectContaining({ name: 'Owner' })])
  })
})

// person keeps what sign-up was given (the app never shows it); the Profile
// starts from it, cleaned to the Profile's rules. Sign-up never rejects a name,
// so its answer can't tell whether an address is registered.
describe("a new Person's name and photo", () => {
  const signUps: [string, { name?: string; image?: string }][] = [
    ['a name over 100 characters', { name: 'a'.repeat(101) }],
    ['a blank name', { name: '   ' }],
    ['a padded name', { name: '  Ada ' }],
    ['a javascript: photo', { image: 'javascript:alert(1)' }],
  ]

  /** The response body as text, with the values that differ for any two sign-ups masked. */
  async function maskedBody(response: Response) {
    const body = await response.json()
    for (const field of ['id', 'email', 'createdAt', 'updatedAt']) body.user[field] = field
    return JSON.stringify(body)
  }

  it.each(
    signUps,
  )('with %s, answers a registered address exactly like a new one', async (_, change) => {
    const { auth } = createTestAuth()
    const registered = newSignUp()
    await auth.api.signUpEmail({ body: registered })

    const duplicate = await authPost(auth, '/sign-up/email', { ...registered, ...change })
    const fresh = await authPost(auth, '/sign-up/email', { ...newSignUp(), ...change })

    expect(duplicate.status).toBe(200)
    expect(fresh.status).toBe(200)
    expect(await maskedBody(duplicate)).toBe(await maskedBody(fresh))
  })

  it.each<[string, { name?: string; image?: string }, string, string | null]>([
    ['a name over 100 characters', { name: 'a'.repeat(101) }, 'a'.repeat(100), null],
    ['a padded name', { name: '  Ada ' }, 'Ada', null],
    ['a javascript: photo', { image: 'javascript:alert(1)' }, 'Ada Lovelace', null],
    [
      'an https photo',
      { image: 'https://example.com/ada.png' },
      'Ada Lovelace',
      'https://example.com/ada.png',
    ],
  ])('with %s, seeds a cleaned Profile and keeps person as given', async (_, change, name, avatarUrl) => {
    const { auth, db } = createTestAuth()
    const input = { ...newSignUp('Ada Lovelace'), ...change }

    const response = await authPost(auth, '/sign-up/email', input)

    expect(response.status).toBe(200)
    const person = await personByEmail(db, input.email)
    expect(person).toMatchObject({ name: input.name, image: input.image ?? null })
    const profiles = await db
      .select()
      .from(schema.profile)
      .where(eq(schema.profile.personId, person?.id ?? ''))
    expect(profiles).toEqual([expect.objectContaining({ name, avatarUrl })])
  })

  it("names the Profile after the email's local part when the name is blank", async () => {
    const { auth, db } = createTestAuth()
    const input = { ...newSignUp('   '), email: 'blank.name@example.com' }

    await authPost(auth, '/sign-up/email', input)

    const person = await personByEmail(db, input.email)
    expect(person?.name).toBe('   ')
    const profiles = await db
      .select()
      .from(schema.profile)
      .where(eq(schema.profile.personId, person?.id ?? ''))
    expect(profiles).toEqual([expect.objectContaining({ name: 'blank.name' })])
  })

  it("can't be changed through Better Auth's update-user (the app never writes person)", async () => {
    const { auth, db, mailer } = createTestAuth()
    const input = newSignUp()
    const headers = await signUpVerifiedAndSignIn(auth, mailer, input)

    const response = await auth.handler(
      new Request(`${testBaseUrl}/api/auth/update-user`, {
        method: 'POST',
        headers: {
          ...Object.fromEntries(headers),
          'content-type': 'application/json',
          origin: testBaseUrl,
        },
        body: JSON.stringify({ name: '', image: 'javascript:alert(1)' }),
      }),
    )

    expect(response.status).toBe(404)
    expect(await personByEmail(db, input.email)).toMatchObject({ name: input.name, image: null })
  })
})

describe('the existing-account email', () => {
  it('links to the forgot-password page', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })
    mailer.clear()

    await auth.api.signUpEmail({ body: input })

    expect(sentTo(mailer, input.email)[0]?.text).toContain(`${testBaseUrl}/forgot-password`)
  })

  it('goes to a Person at most once per 15 minutes, however many duplicate sign-ups', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })
    mailer.clear()

    const first = await auth.api.signUpEmail({ body: input })
    const second = await auth.api.signUpEmail({ body: input })

    expect(sentTo(mailer, input.email).map((m) => m.subject)).toEqual([
      'You already have a Venuta account',
    ])
    expect([first, second]).toEqual([
      expect.objectContaining({ token: null }),
      expect.objectContaining({ token: null }),
    ])
  })
})

// Anyone can sign up with someone else's address. The mailbox owner who signs
// up later gets no link that would verify the earlier sign-up's password.
describe('a sign-up for an address someone else signed up with first', () => {
  it('sends the owner only the existing-account email and leaves the first sign-up unverified', async () => {
    const { auth, db, mailer } = createTestAuth()
    const attacker = newSignUp('Intruder')
    const owner = { ...attacker, name: 'Owner', password: 'the owner chose this one' }
    await auth.api.signUpEmail({ body: attacker })
    mailer.clear()

    await auth.api.signUpEmail({ body: owner })

    expect(sentTo(mailer, owner.email).map((m) => m.subject)).toEqual([
      'You already have a Venuta account',
    ])
    expect(await personByEmail(db, owner.email)).toMatchObject({
      name: 'Intruder',
      emailVerified: false,
    })
    await expect(
      auth.api.signInEmail({ body: { email: owner.email, password: owner.password } }),
    ).rejects.toMatchObject({ status: 'UNAUTHORIZED' })
  })
})

describe('email verification', () => {
  it('verifies the address when the emailed link is opened', async () => {
    const { auth, db, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })

    await auth.handler(new Request(lastLinkSentTo(mailer, input.email)))

    expect((await personByEmail(db, input.email))?.emailVerified).toBe(true)
  })

  it('does not verify the address with a tampered link', async () => {
    const { auth, db, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })
    const link = new URL(lastLinkSentTo(mailer, input.email))
    const token = link.searchParams.get('token') ?? ''
    link.searchParams.set('token', `${token.slice(0, -2)}${token.endsWith('AA') ? 'BB' : 'AA'}`)

    const response = await auth.handler(new Request(link))

    expect(response.headers.get('location')).toContain('error=INVALID_TOKEN')
    expect((await personByEmail(db, input.email))?.emailVerified).toBe(false)
  })

  it.each([
    [
      '/verify-email?redirect=/events/summit-ab23cd45',
      '/verify-email?redirect=%2Fevents%2Fsummit-ab23cd45',
    ],
    ['/verify-email?redirect=//evil.example', '/verify-email'],
    ['/verify-email?redirect=https://evil.example', '/verify-email'],
    ['/somewhere-else?redirect=/events/summit-ab23cd45', '/verify-email'],
  ])('lands a sign-up from %s on %s', async (callbackURL, landing) => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: { ...input, callbackURL } })

    const verified = await auth.handler(new Request(lastLinkSentTo(mailer, input.email)))

    expect(verified.headers.get('location')).toBe(landing)
  })
})

// Resending is a sign-in: only someone who knows the password gets a new link.
describe('resending the verification email', () => {
  const signIn = (
    auth: ReturnType<typeof createTestAuth>['auth'],
    email: string,
    password: string,
  ) => authPost(auth, '/sign-in/email', { email, password })

  it('sends one fresh link that verifies the address when an unverified Person signs in', async () => {
    const { auth, db, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })
    mailer.clear()

    const response = await signIn(auth, input.email, input.password)
    const verified = await auth.handler(new Request(lastLinkSentTo(mailer, input.email)))

    expect(response.status).toBe(403)
    expect(mailer.sent).toHaveLength(1)
    expect((await personByEmail(db, input.email))?.emailVerified).toBe(true)
    // Sign-in takes no callbackURL (it would redirect after a successful
    // sign-in), yet the link still lands on the confirmation page.
    expect(verified.headers.get('location')).toBe('/verify-email')
  })

  it('sends nothing when the password is wrong', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })
    mailer.clear()

    const response = await signIn(auth, input.email, 'not the password')

    expect(response.status).toBe(401)
    expect(mailer.sent).toEqual([])
  })

  it('cannot be asked for without a password', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })
    mailer.clear()

    const response = await authPost(auth, '/send-verification-email', {
      email: input.email,
      callbackURL: '/verify-email',
    })

    expect(response.status).toBe(404)
    expect(mailer.sent).toEqual([])
  })
})

describe('sign-in', () => {
  it('refuses a wrong password with 401', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })
    await auth.handler(new Request(lastLinkSentTo(mailer, input.email)))

    await expect(
      auth.api.signInEmail({ body: { email: input.email, password: 'not the password' } }),
    ).rejects.toMatchObject({ status: 'UNAUTHORIZED' })
  })

  it('refuses sign-in with 403 until the address is verified', async () => {
    const { auth } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })

    await expect(
      auth.api.signInEmail({ body: { email: input.email, password: input.password } }),
    ).rejects.toMatchObject({ status: 'FORBIDDEN' })
  })

  it('answers repeated attempts from one client with 429', async () => {
    const { auth } = createTestAuth()
    const ip = newClientIp()
    const body = { email: newSignUp().email, password: 'not the password' }

    const statuses: number[] = []
    for (let attempt = 0; attempt < 4; attempt++) {
      statuses.push((await authPost(auth, '/sign-in/email', body, ip)).status)
    }

    expect(statuses).toEqual([401, 401, 401, 429])
  })
})

class FailsOnceMailer extends InMemoryMailer {
  failNext = false
  override async send(message: EmailMessage) {
    if (this.failNext) {
      this.failNext = false
      throw new Error('Mailer unavailable')
    }
    await super.send(message)
  }
}

function requestCode(auth: Auth, email: string) {
  return authPost(auth, '/email-otp/send-verification-otp', { email, type: 'sign-in' })
}

describe('sign-in with an emailed code', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  function advanceClock(ms: number) {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + ms)
  }

  it('verifies a claimed address without keeping an unverified password', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    const { email, password } = input
    await auth.api.signUpEmail({ body: input })
    await requestCode(auth, email)
    const otp = lastCodeSentTo(mailer, email)

    const response = await authPost(auth, '/sign-in/email-otp', { email, otp })
    expect(await response.json()).toMatchObject({ user: { emailVerified: true } })
    expect((await authPost(auth, '/sign-in/email', { email, password })).status).toBe(401)
  })

  it('keeps a verified Person’s identity and password when signing in by code', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    const { email, password, name } = input
    const headers = await signUpVerifiedAndSignIn(auth, mailer, input)
    const session = await auth.api.getSession({ headers })
    await requestCode(auth, email)
    const otp = lastCodeSentTo(mailer, email)
    const response = await authPost(auth, '/sign-in/email-otp', { email, otp, name: 'Other' })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ user: { id: session?.user.id, name } })
    await expect(auth.api.signInEmail({ body: { email, password } })).resolves.toMatchObject({
      user: { id: session?.user.id },
    })
    expect((await authPost(auth, '/sign-in/email-otp', { email, otp })).status).toBe(400)
  })

  it.each([
    ['wrong', 'INVALID_OTP'],
    ['expired', 'OTP_EXPIRED'],
  ])('rejects a %s code without creating a Person', async (reason, code) => {
    const { auth, db, mailer } = createTestAuth()
    const { email } = newSignUp()
    await requestCode(auth, email)
    let otp = lastCodeSentTo(mailer, email)
    if (reason === 'expired') {
      advanceClock(5 * 60_000 + 1)
    } else {
      otp = otp === '000000' ? '111111' : '000000'
    }

    const response = await authPost(auth, '/sign-in/email-otp', { email, otp })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ code })
    expect(response.headers.has('set-cookie')).toBe(false)
    expect(await personByEmail(db, email)).toBeUndefined()
  })

  it('limits concurrent requests across IPs to one email per address per minute and keeps the code usable', async () => {
    const { auth, mailer } = createTestAuth()
    const { email } = newSignUp()
    const other = newSignUp().email
    await Promise.all([requestCode(auth, email), requestCode(auth, email.toUpperCase())])
    await requestCode(auth, email)
    await requestCode(auth, other)
    expect(sentTo(mailer, email)).toHaveLength(1)
    expect(sentTo(mailer, other)).toHaveLength(1)
    const otp = lastCodeSentTo(mailer, email)
    expect((await authPost(auth, '/sign-in/email-otp', { email, otp })).status).toBe(200)

    advanceClock(61_000)
    await requestCode(auth, email)
    expect(sentTo(mailer, email)).toHaveLength(2)
  })

  it('waits a minute after a slow delivery before sending another code', async () => {
    class SlowMailer extends InMemoryMailer {
      override async send(message: EmailMessage) {
        vi.setSystemTime(Date.now() + 61_000)
        await super.send(message)
      }
    }
    const mailer = new SlowMailer()
    const auth = createAuth({ db: testDb(), mailer, baseUrl: testBaseUrl, secret: testSecret })
    const { email } = newSignUp()
    vi.useFakeTimers({ toFake: ['Date'] })
    await requestCode(auth, email)
    await requestCode(auth, email)
    expect(mailer.sent).toHaveLength(1)
    vi.setSystemTime(Date.now() + 60_000)
    await requestCode(auth, email)
    expect(mailer.sent).toHaveLength(2)
  })

  it('limits an address across IPs and letter cases to five code emails in any hour', async () => {
    const { auth, mailer } = createTestAuth()
    const { email } = newSignUp()
    vi.useFakeTimers({ toFake: ['Date'] })
    const start = Date.now()
    for (const minute of [0, 2, 4, 6, 8]) {
      vi.setSystemTime(start + minute * 60_000)
      await requestCode(auth, email)
    }
    expect(mailer.sent).toHaveLength(5)
    const otp = lastCodeSentTo(mailer, email)

    vi.setSystemTime(start + 9 * 60_000)
    const refused = await Promise.all(
      Array.from({ length: 10 }, (_, i) => requestCode(auth, i % 2 ? email.toUpperCase() : email)),
    )
    for (const response of refused) {
      expect(response.status).toBe(429)
      expect(await response.json()).toMatchObject({ code: 'TOO_MANY_SIGN_IN_CODES' })
    }
    expect(mailer.sent).toHaveLength(5)
    expect((await authPost(auth, '/sign-in/email-otp', { email, otp })).status).toBe(200)

    vi.setSystemTime(start + 60 * 60_000 - 1)
    expect((await requestCode(auth, email)).status).toBe(429)
    vi.setSystemTime(start + 60 * 60_000)
    expect((await requestCode(auth, email)).status).toBe(200)
    expect(mailer.sent).toHaveLength(6)
    vi.setSystemTime(start + 61 * 60_000)
    expect((await requestCode(auth, email)).status).toBe(429)
  })

  it('allows an immediate retry if delivery of the fifth code fails', async () => {
    const mailer = new FailsOnceMailer()
    const auth = createAuth({ db: testDb(), mailer, baseUrl: testBaseUrl, secret: testSecret })
    const { email } = newSignUp()
    vi.useFakeTimers({ toFake: ['Date'] })
    for (let i = 0; i < 4; i++) {
      await requestCode(auth, email)
      vi.setSystemTime(Date.now() + 60_000)
    }
    mailer.failNext = true
    await requestCode(auth, email)
    expect(mailer.sent).toHaveLength(4)

    // Better Auth selects the latest code by createdAt, even for failed deliveries.
    vi.setSystemTime(Date.now() + 1)
    await requestCode(auth, email)
    expect(mailer.sent).toHaveLength(5)
    expect((await requestCode(auth, email)).status).toBe(429)
    const otp = lastCodeSentTo(mailer, email)
    expect((await authPost(auth, '/sign-in/email-otp', { email, otp })).status).toBe(200)
  })

  it('only enables codes for sign-in', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    const { email } = input
    await auth.api.signUpEmail({ body: input })
    mailer.clear()
    const response = await authPost(auth, '/email-otp/send-verification-otp', {
      email,
      type: 'forget-password',
    })
    expect(response.status).toBe(400)
    expect((await authPost(auth, '/email-otp/request-password-reset', { email })).status).toBe(404)
    expect(sentTo(mailer, email)).toHaveLength(0)
  })

  it.each([
    [undefined, 'ada'],
    ['Grace Hopper', 'Grace Hopper'],
  ])('creates a verified Person from name %s with Profile name %s', async (name, expected) => {
    const { auth, db, mailer } = createTestAuth()
    const email = name ? newSignUp().email : 'ada@example.com'

    expect((await requestCode(auth, email)).status).toBe(200)
    expect(await personByEmail(db, email)).toBeUndefined()
    const otp = lastCodeSentTo(mailer, email)
    expect(mailer.sent[0]?.html).toContain(otp)

    const response = await authPost(auth, '/sign-in/email-otp', { email, otp, name })
    expect(response.status).toBe(200)
    expect(response.headers.get('set-cookie')).toContain('session_token')
    const person = await personByEmail(db, email)
    expect(person).toMatchObject({ emailVerified: true })
    const profiles = await db
      .select()
      .from(schema.profile)
      .where(eq(schema.profile.personId, person?.id ?? ''))
    expect(profiles).toMatchObject([{ name: expected }])
  })
})

describe('password reset', () => {
  const requestReset = (auth: Auth, email: string) =>
    authPost(auth, '/request-password-reset', { email, redirectTo: '/reset-password' })
  const resetPassword = (auth: Auth, token: string, newPassword: string) =>
    authPost(auth, '/reset-password', { token, newPassword })
  const newPassword = 'a brand new passphrase'

  /** Opens the emailed reset link and returns the token it lands on the reset page with. */
  async function tokenFromLink(auth: Auth, link: string) {
    const response = await auth.handler(new Request(link))
    const location = new URL(response.headers.get('location') ?? '', testBaseUrl)
    expect(location.pathname).toBe('/reset-password')
    const token = location.searchParams.get('token')
    if (!token) throw new Error(`No token in ${location}`)
    return token
  }

  /** Requests a reset for `email` and returns the token from the emailed link. */
  async function resetTokenFor(
    auth: Auth,
    mailer: ReturnType<typeof createTestAuth>['mailer'],
    email: string,
  ) {
    await requestReset(auth, email)
    return tokenFromLink(auth, lastLinkSentTo(mailer, email))
  }

  async function verifiedPerson() {
    const context = createTestAuth()
    const input = newSignUp()
    const headers = await signUpVerifiedAndSignIn(context.auth, context.mailer, input)
    context.mailer.clear()
    return { ...context, input, headers }
  }

  it('sets a first password for a Person created by code', async () => {
    const { auth, mailer } = createTestAuth()
    const { email } = newSignUp()
    await requestCode(auth, email)
    const otp = lastCodeSentTo(mailer, email)
    expect((await authPost(auth, '/sign-in/email-otp', { email, otp })).status).toBe(200)

    const token = await resetTokenFor(auth, mailer, email)
    expect((await resetPassword(auth, token, newPassword)).status).toBe(200)
    await expect(
      auth.api.signInEmail({ body: { email, password: newPassword } }),
    ).resolves.toMatchObject({
      user: { email },
    })
  })

  it('sends one email whose link sets a new password; the old one stops working', async () => {
    const { auth, mailer, input } = await verifiedPerson()

    const response = await requestReset(auth, input.email)
    expect(response.status).toBe(200)
    expect(mailer.sent.map((m) => m.subject)).toEqual(['Reset your Venuta password'])
    const token = await tokenFromLink(auth, lastLinkSentTo(mailer, input.email))
    expect((await resetPassword(auth, token, newPassword)).status).toBe(200)

    await expect(
      auth.api.signInEmail({ body: { email: input.email, password: newPassword } }),
    ).resolves.toMatchObject({ user: { email: input.email } })
    await expect(
      auth.api.signInEmail({ body: { email: input.email, password: input.password } }),
    ).rejects.toMatchObject({ status: 'UNAUTHORIZED' })
  })

  it('sends one email per Person per 15 minutes, however many requests; its link keeps working', async () => {
    const { auth, mailer, input } = await verifiedPerson()

    // Each request comes from its own client IP, so the per-IP limit doesn't apply.
    const statuses = []
    for (let request = 0; request < 3; request++) {
      statuses.push((await requestReset(auth, input.email)).status)
    }

    expect(statuses).toEqual([200, 200, 200])
    expect(sentTo(mailer, input.email).map((m) => m.subject)).toEqual([
      'Reset your Venuta password',
    ])
    const token = await tokenFromLink(auth, lastLinkSentTo(mailer, input.email))
    expect((await resetPassword(auth, token, newPassword)).status).toBe(200)
  })

  it('sends the email on a retry after the Mailer fails once', async () => {
    const mailer = new FailsOnceMailer()
    const auth = createAuth({ db: testDb(), mailer, baseUrl: testBaseUrl, secret: testSecret })
    const input = newSignUp()
    await signUpVerifiedAndSignIn(auth, mailer, input)
    mailer.clear()
    mailer.failNext = true

    // Better Auth logs the Mailer's error and answers as usual.
    const failed = await requestReset(auth, input.email)
    expect(failed.status).toBe(200)
    expect(mailer.sent).toEqual([])

    const retried = await requestReset(auth, input.email)

    expect(retried.status).toBe(200)
    expect(sentTo(mailer, input.email).map((m) => m.subject)).toEqual([
      'Reset your Venuta password',
    ])
    const token = await tokenFromLink(auth, lastLinkSentTo(mailer, input.email))
    expect((await resetPassword(auth, token, newPassword)).status).toBe(200)
  })

  it('answers an unknown address exactly like a known one and sends nothing', async () => {
    const { auth, mailer, input } = await verifiedPerson()

    const known = await requestReset(auth, input.email)
    mailer.clear()
    const unknown = await requestReset(auth, newSignUp().email)

    expect(mailer.sent).toEqual([])
    expect(unknown.status).toBe(known.status)
    expect(await unknown.text()).toBe(await known.text())
  })

  it('refuses a link that was already used', async () => {
    const { auth, mailer, input } = await verifiedPerson()
    const token = await resetTokenFor(auth, mailer, input.email)
    await resetPassword(auth, token, newPassword)

    const reopened = await auth.handler(new Request(lastLinkSentTo(mailer, input.email)))
    const reused = await resetPassword(auth, token, 'yet another passphrase')

    expect(reopened.headers.get('location')).toContain('/reset-password?error=INVALID_TOKEN')
    expect(reused.status).toBe(400)
    expect(await reused.json()).toMatchObject({ code: 'INVALID_TOKEN' })
  })

  it('refuses an expired link', async () => {
    const { auth, db, mailer, input } = await verifiedPerson()
    const token = await resetTokenFor(auth, mailer, input.email)
    await db
      .update(schema.verification)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(schema.verification.identifier, `reset-password:${token}`))

    const reopened = await auth.handler(new Request(lastLinkSentTo(mailer, input.email)))
    const response = await resetPassword(auth, token, newPassword)

    expect(reopened.headers.get('location')).toContain('/reset-password?error=INVALID_TOKEN')
    expect(response.status).toBe(400)
    await expect(
      auth.api.signInEmail({ body: { email: input.email, password: input.password } }),
    ).resolves.toMatchObject({ user: { email: input.email } })
  })

  it('signs out every existing session', async () => {
    const { auth, mailer, input, headers } = await verifiedPerson()
    expect(await auth.api.getSession({ headers })).not.toBeNull()

    const token = await resetTokenFor(auth, mailer, input.email)
    await resetPassword(auth, token, newPassword)

    expect(await auth.api.getSession({ headers })).toBeNull()
  })

  // The mailbox owner takes back an address someone else signed up with first.
  it('verifies an unverified Person, who can then sign in with the new password', async () => {
    const { auth, db, mailer } = createTestAuth()
    const input = newSignUp()
    await auth.api.signUpEmail({ body: input })
    mailer.clear()

    const token = await resetTokenFor(auth, mailer, input.email)
    await resetPassword(auth, token, newPassword)

    expect((await personByEmail(db, input.email))?.emailVerified).toBe(true)
    await expect(
      auth.api.signInEmail({ body: { email: input.email, password: newPassword } }),
    ).resolves.toMatchObject({ user: { email: input.email } })
  })
})
