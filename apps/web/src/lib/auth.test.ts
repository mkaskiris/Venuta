import { schema } from '@venuta/db'
import { eq, sql } from 'drizzle-orm'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  authPost,
  createTestAuth,
  lastLinkSentTo,
  newClientIp,
  newSignUp,
  personByEmail,
  sentTo,
} from '#/testing/auth'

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

  it('keeps checking the database schema at runtime', async () => {
    const { auth } = createTestAuth()

    expect((await auth.$context).checkSchema).toBeTypeOf('function')
  })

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

    it('leaves no Person behind', async () => {
      const { auth, db } = createTestAuth()
      const input = newSignUp('Profile Fails')

      await expect(auth.api.signUpEmail({ body: input })).rejects.toThrow()

      expect(await personByEmail(db, input.email)).toBeUndefined()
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

describe('the existing-account email', () => {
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
