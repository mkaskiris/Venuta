import type { EmailMessage } from '@venuta/core'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq, sql } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Auth, createAuth } from '#/auth/auth.server'
import {
  authPost,
  createBurstAuth,
  createTestAuth,
  lastCodeSentTo,
  lastLinkSentTo,
  newClientIp,
  newSignUp,
  personByEmail,
  sentTo,
  signInByCode,
  signUpVerifiedAndSignIn,
  testBaseUrl,
  testImageUrl,
  testSecret,
} from '#/testing/auth'
import { isolateDatabase, testDb } from '#/testing/db'

isolateDatabase()

/** The Profiles of the Person at `email`. */
async function profilesOf(db: ReturnType<typeof testDb>, email: string) {
  const person = await personByEmail(db, email)
  return db
    .select()
    .from(schema.profile)
    .where(eq(schema.profile.personId, person?.id ?? ''))
}

describe('sign-up with a password', () => {
  it.each([
    ['a complete sign-up', newSignUp()],
    ['no fields', {}],
  ])('is refused with %s, and creates no Person', async (_, body) => {
    const { auth, db, mailer } = createTestAuth()

    const response = await authPost(auth, '/sign-up/email', body)

    expect(response.status).toBe(400)
    expect(mailer.sent).toEqual([])
    if ('email' in body) expect(await personByEmail(db, body.email)).toBeUndefined()
  })
})

// person keeps what sign-up was given (the app never shows it); the Profile
// starts from it, cleaned to the Profile's rules.
describe("a new Person's name and photo", () => {
  // The Profile is created in Better Auth's user.create.after hook, which runs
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

    it('still signs the Person in', async () => {
      const { auth, db, mailer } = createTestAuth()
      const { email } = newSignUp()

      const headers = await signInByCode(auth, mailer, email, 'Profile Fails')

      expect(await auth.api.getSession({ headers })).toMatchObject({ user: { email } })
      expect(await profilesOf(db, email)).toEqual([])
    })
  })

  it.each<[string, { name?: string; image?: string }, string]>([
    ['a name over 100 characters', { name: 'a'.repeat(101) }, 'a'.repeat(100)],
    ['a padded name', { name: '  Ada ' }, 'Ada'],
    ['a javascript: photo', { image: 'javascript:alert(1)' }, 'Ada Lovelace'],
    ['an https photo', { image: 'https://example.com/ada.png' }, 'Ada Lovelace'],
  ])('with %s, seeds a cleaned Profile and keeps person as given', async (_, change, name) => {
    const { auth, db, mailer } = createTestAuth()
    const { email } = newSignUp()
    const given = { name: 'Ada Lovelace', ...change }
    await requestCode(auth, email)

    const otp = lastCodeSentTo(mailer, email)
    const response = await authPost(auth, '/sign-in/email-otp', { email, otp, ...given })

    expect(response.status).toBe(200)
    expect(await personByEmail(db, email)).toMatchObject({ image: null, ...given })
    expect(await profilesOf(db, email)).toEqual([
      expect.objectContaining({ name, headline: null, company: null, photoKey: null }),
    ])
  })

  it("can't be changed through Better Auth's update-user (the app never writes person)", async () => {
    const { auth, db, mailer } = createTestAuth()
    const input = newSignUp()
    const headers = await signUpVerifiedAndSignIn(auth, mailer, input)

    const response = await authPost(
      auth,
      '/update-user',
      { name: '', image: 'javascript:alert(1)' },
      newClientIp(),
      headers,
    )

    expect(response.status).toBe(404)
    expect(await personByEmail(db, input.email)).toMatchObject({ name: input.name, image: null })
  })
})

describe('sign-in', () => {
  it('refuses a wrong password with 401', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    await signUpVerifiedAndSignIn(auth, mailer, input)

    await expect(
      auth.api.signInEmail({ body: { email: input.email, password: 'not the password' } }),
    ).rejects.toMatchObject({ status: 'UNAUTHORIZED' })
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

  it('answers a known address exactly like a new one until the code is right', async () => {
    const { auth, mailer } = createTestAuth()
    const known = newSignUp()
    await signUpVerifiedAndSignIn(auth, mailer, known)
    advanceClock(61_000)

    const answers = []
    for (const { email } of [known, newSignUp()]) {
      const requested = await requestCode(auth, email)
      const otp = lastCodeSentTo(mailer, email) === '000000' ? '111111' : '000000'
      const refused = await authPost(auth, '/sign-in/email-otp', { email, otp })
      answers.push([requested.status, await requested.text(), refused.status, await refused.text()])
    }

    expect(answers[0]).toEqual(answers[1])
  })

  it('keeps a verified Person’s identity and password when signing in by code', async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp()
    const { email, password, name } = input
    const headers = await signUpVerifiedAndSignIn(auth, mailer, input)
    const session = await auth.api.getSession({ headers })
    advanceClock(61_000)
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

  it('refuses the right code after three wrong ones, without creating a Person', async () => {
    const { auth, db, mailer } = createTestAuth()
    const { email } = newSignUp()
    await requestCode(auth, email)
    const otp = lastCodeSentTo(mailer, email)
    const wrong = otp === '000000' ? '111111' : '000000'
    for (let attempt = 0; attempt < 3; attempt++) {
      expect((await authPost(auth, '/sign-in/email-otp', { email, otp: wrong })).status).toBe(400)
    }

    const response = await authPost(auth, '/sign-in/email-otp', { email, otp })

    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' })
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
    const auth = createAuth({
      db: testDb(),
      mailer,
      imageUrl: testImageUrl,
      baseUrl: testBaseUrl,
      secret: testSecret,
    })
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
    const auth = createAuth({
      db: testDb(),
      mailer,
      imageUrl: testImageUrl,
      baseUrl: testBaseUrl,
      secret: testSecret,
    })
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
    await signUpVerifiedAndSignIn(auth, mailer, input)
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
    expect(mailer.sent[0]?.subject).toBe(`${otp} is your Venuta sign-in code`)
    expect(mailer.sent[0]?.html).toContain(`>${otp}<`)
    expect(mailer.sent[0]?.text).toContain('It works for 5 minutes.')

    const response = await authPost(auth, '/sign-in/email-otp', { email, otp, name })
    expect(response.status).toBe(200)
    expect(response.headers.get('set-cookie')).toContain('session_token')
    expect(await personByEmail(db, email)).toMatchObject({ emailVerified: true })
    expect(await profilesOf(db, email)).toMatchObject([{ name: expected }])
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
    for (const body of [mailer.sent[0]?.html, mailer.sent[0]?.text]) {
      expect(body).toContain('The link works once, for 1 hour.')
    }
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

  it('sends one email per Person when requests from many IPs arrive at once', async () => {
    const { input } = await verifiedPerson()
    const { auth, mailer } = createBurstAuth()

    const responses = await mailer.burst(
      Array.from({ length: 20 }, () => () => requestReset(auth, input.email)),
    )

    expect(new Set(responses.map(({ status }) => status))).toEqual(new Set([200]))
    expect(sentTo(mailer, input.email)).toHaveLength(1)
  })

  it('sends the email on a retry after the Mailer fails once', async () => {
    const mailer = new FailsOnceMailer()
    const auth = createAuth({
      db: testDb(),
      mailer,
      imageUrl: testImageUrl,
      baseUrl: testBaseUrl,
      secret: testSecret,
    })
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
})
