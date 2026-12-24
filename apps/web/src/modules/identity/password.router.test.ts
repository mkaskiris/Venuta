import { call } from '@orpc/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createTestAuth,
  newSignUp,
  personByEmail,
  signInByCode,
  signUpVerifiedAndSignIn,
  testContext,
} from '#/testing/auth'
import { password } from './password.router'

const chosen = 'correct horse battery staple'

/** A Person who signed in with a code and has no password, such as a guest Buyer. */
async function guest() {
  const services = createTestAuth()
  const { email } = newSignUp()
  const headers = await signInByCode(services.auth, services.mailer, email)
  const signIn = (typed: string) =>
    services.auth.api.signInEmail({ body: { email, password: typed } })
  return { services, email, signIn, context: testContext(services, headers) }
}

describe('password.set', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('refuses anonymous calls', async () => {
    await expect(
      call(password.set, { password: chosen }, { context: testContext(createTestAuth()) }),
    ).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  it('gives the signed-in Person, and nobody else, a password on the account they have', async () => {
    const { services, email, signIn, context } = await guest()
    const other = await guest()
    const before = await personByEmail(services.db, email)

    await call(password.set, { password: chosen }, { context })

    await expect(signIn(chosen)).resolves.toMatchObject({ user: { id: before?.id } })
    await expect(other.signIn(chosen)).rejects.toMatchObject({ status: 'UNAUTHORIZED' })
  })

  it('never replaces a password', async () => {
    const services = createTestAuth()
    const input = newSignUp()
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, input)

    await expect(
      call(
        password.set,
        { password: 'another password entirely' },
        { context: testContext(services, headers) },
      ),
    ).rejects.toMatchObject({ code: 'PASSWORD_ALREADY_SET' })
    await expect(services.auth.api.signInEmail({ body: input })).resolves.toBeTruthy()
  })

  it('works for 10 minutes after signing in, however recently the session was used', async () => {
    const { signIn, context } = await guest()
    const signedInAt = Date.now()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(signedInAt + 10 * 60_000 + 1000)

    await expect(call(password.set, { password: chosen }, { context })).rejects.toMatchObject({
      code: 'SIGN_IN_TOO_OLD',
    })
    await expect(signIn(chosen)).rejects.toMatchObject({ status: 'UNAUTHORIZED' })

    vi.setSystemTime(signedInAt + 9 * 60_000)
    await call(password.set, { password: chosen }, { context })
    await expect(signIn(chosen)).resolves.toBeTruthy()
  })

  it.each([
    ['7', 'a'.repeat(7)],
    ['129', 'a'.repeat(129)],
  ])('refuses a password of %s characters', async (_, typed) => {
    const { context } = await guest()
    await expect(call(password.set, { password: typed }, { context })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
  })
})
