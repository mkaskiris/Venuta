import { call } from '@orpc/server'
import { describe, expect, it } from 'vitest'
import {
  createTestAuth,
  newSignUp,
  signedInPerson,
  signUpVerifiedAndSignIn,
  testContext,
} from '#/testing/auth'
import { me } from './me.router'
import { profile } from './profile.router'

describe('me (a procedure that requires a session)', () => {
  it('refuses anonymous calls', async () => {
    await expect(
      call(me, undefined, { context: testContext(createTestAuth()) }),
    ).rejects.toMatchObject({
      code: 'UNAUTHORIZED',
    })
  })

  it("returns the session's Person", async () => {
    const services = createTestAuth()
    const input = newSignUp('Katherine Johnson')
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, input)

    const person = await call(me, undefined, { context: testContext(services, headers) })

    expect(person).toEqual({
      id: expect.any(String),
      email: input.email,
      name: 'Katherine Johnson',
      avatarUrl: null,
    })
  })

  it("shows the Person's name and photo from their Profile", async () => {
    const context = await signedInPerson('Grace')

    await call(
      profile.update,
      { name: 'Grace Hopper', avatarUrl: 'https://example.com/grace.png' },
      { context },
    )

    expect(await call(me, undefined, { context })).toMatchObject({
      name: 'Grace Hopper',
      avatarUrl: 'https://example.com/grace.png',
    })
  })
})
