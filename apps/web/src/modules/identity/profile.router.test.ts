import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { createTestAuth, signedInPerson, testContext } from '#/testing/auth'
import { me } from './me.router'
import { profile } from './profile.router'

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

  it("never writes Better Auth's person", async () => {
    const context = await signedInPerson('Grace')
    const { id } = await call(me, undefined, { context })

    await call(profile.update, changes, { context })

    const [person] = await context
      .getDb()
      .select({ name: schema.person.name, image: schema.person.image })
      .from(schema.person)
      .where(eq(schema.person.id, id))
    expect(person).toEqual({ name: 'Grace', image: null })
  })

  it("leaves other Persons' Profiles unchanged", async () => {
    const a = await signedInPerson('Person A')
    const b = await signedInPerson('Person B')

    await call(profile.update, changes, { context: a })

    expect(await call(profile.get, undefined, { context: b })).toMatchObject({ name: 'Person B' })
  })

  it.each([
    ['a javascript: avatar URL', { avatarUrl: 'javascript:alert(1)' }, 'avatarUrl'],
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

describe('a Person without a Profile row', () => {
  async function withoutProfile(name: string) {
    const context = await signedInPerson(name)
    const { id } = await call(me, undefined, { context })
    await context.getDb().delete(schema.profile).where(eq(schema.profile.personId, id))
    return context
  }

  it('gets one seeded from sign-up on profile.get, and can update it', async () => {
    const context = await withoutProfile('  Grace Hopper ')

    expect(await call(profile.get, undefined, { context })).toEqual({
      name: 'Grace Hopper',
      headline: null,
      company: null,
      avatarUrl: null,
    })
    await expect(
      call(profile.update, { name: 'Admiral Hopper' }, { context }),
    ).resolves.toMatchObject({ name: 'Admiral Hopper' })
  })

  it('gets one seeded from sign-up on me', async () => {
    const context = await withoutProfile('  Katherine Johnson ')

    expect(await call(me, undefined, { context })).toMatchObject({
      name: 'Katherine Johnson',
      avatarUrl: null,
    })
  })
})
