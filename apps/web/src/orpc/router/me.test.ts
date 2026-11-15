import { call } from '@orpc/server'
import { describe, expect, it } from 'vitest'
import { createTestAuth, newSignUp, signUpVerifiedAndSignIn, testContext } from '#/testing/auth'
import { me } from './me'

describe('me (a procedure that requires a session)', () => {
  it('refuses anonymous calls', async () => {
    const { auth } = createTestAuth()

    await expect(call(me, undefined, { context: testContext(auth) })).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
  })

  it("returns the session's Person", async () => {
    const { auth, mailer } = createTestAuth()
    const input = newSignUp('Katherine Johnson')
    const headers = await signUpVerifiedAndSignIn(auth, mailer, input)

    const person = await call(me, undefined, { context: testContext(auth, headers) })

    expect(person).toMatchObject({
      name: 'Katherine Johnson',
      email: input.email,
      emailVerified: true,
    })
  })
})
