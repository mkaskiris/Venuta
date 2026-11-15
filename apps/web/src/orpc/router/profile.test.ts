import { call } from '@orpc/server'
import { describe, expect, it } from 'vitest'
import { createTestAuth, signedInPerson, testContext } from '#/testing/auth'
import { me } from './me'
import { profile } from './profile'

const changes = {
  name: 'Grace Hopper',
  headline: 'Rear admiral',
  company: 'US Navy',
  avatarUrl: 'https://example.com/grace.png',
}

describe('profile', () => {
  it.each([
    ['get', () => call(profile.get, undefined, { context: testContext(createTestAuth()) })],
    ['update', () => call(profile.update, changes, { context: testContext(createTestAuth()) })],
  ])('refuses anonymous %s calls', async (_, run) => {
    await expect(run()).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  it('shows the Profile created at sign-up', async () => {
    const context = await signedInPerson('Katherine Johnson')

    expect(await call(profile.get, undefined, { context })).toEqual({
      name: 'Katherine Johnson',
      headline: null,
      company: null,
      avatarUrl: null,
    })
  })

  it('saves changes to the Profile', async () => {
    const context = await signedInPerson('Grace')

    expect(await call(profile.update, changes, { context })).toEqual(changes)
    expect(await call(profile.get, undefined, { context })).toEqual(changes)
  })

  it('renames the Person and changes their photo everywhere, including the session', async () => {
    const context = await signedInPerson('Grace')

    await call(profile.update, changes, { context })

    // `me` is Better Auth's getSession user, read fresh for this request.
    expect(await call(me, undefined, { context })).toMatchObject({
      name: 'Grace Hopper',
      image: 'https://example.com/grace.png',
    })
  })

  it("leaves other Persons' Profiles unchanged", async () => {
    const a = await signedInPerson('Person A')
    const b = await signedInPerson('Person B')

    await call(profile.update, changes, { context: a })

    expect(await call(profile.get, undefined, { context: b })).toMatchObject({ name: 'Person B' })
  })

  it.each([
    ['an http avatar URL', { avatarUrl: 'http://example.com/grace.png' }, 'avatarUrl'],
    ['a name over 100 characters', { name: 'a'.repeat(101) }, 'name'],
  ])('rejects %s and keeps the Profile', async (_, change, field) => {
    const context = await signedInPerson('Dorothy Vaughan')

    await expect(
      call(profile.update, { ...changes, ...change }, { context }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      data: { issues: [expect.objectContaining({ path: [field] })] },
    })
    expect(await call(profile.get, undefined, { context })).toMatchObject({
      name: 'Dorothy Vaughan',
    })
  })
})
