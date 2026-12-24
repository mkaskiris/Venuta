import { call } from '@orpc/server'
import { gif, InMemoryImageStore, images } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestAuth, onOwnConnection, signedInPerson, testContext } from '#/testing/auth'
import { me } from './me.router'
import { profile } from './profile.router'

const changes = {
  name: 'Grace Hopper',
  headline: 'Rear admiral',
  company: 'US Navy',
}

describe('profile', () => {
  it.each([
    ['get', () => call(profile.get, undefined, { context: testContext(createTestAuth()) })],
    ['update', () => call(profile.update, changes, { context: testContext(createTestAuth()) })],
    [
      'setPhoto',
      () => call(profile.setPhoto, { file: null }, { context: testContext(createTestAuth()) }),
    ],
  ])('refuses anonymous %s calls', async (_, run) => {
    await expect(run()).rejects.toMatchObject({ code: 'UNAUTHORIZED' })
  })

  it('shows the Profile created at sign-up', async () => {
    const context = await signedInPerson('Katherine Johnson')

    expect(await call(profile.get, undefined, { context })).toEqual({
      personId: expect.any(String),
      name: 'Katherine Johnson',
      headline: null,
      company: null,
      photoUrl: null,
    })
  })

  it('saves changes to the Profile', async () => {
    const context = await signedInPerson('Grace')

    const saved = { personId: expect.any(String), ...changes, photoUrl: null }
    expect(await call(profile.update, changes, { context })).toEqual(saved)
    expect(await call(profile.get, undefined, { context })).toEqual(saved)
  })

  it.each([
    ['only the headline', { headline: 'Countess' }, { ...changes, headline: 'Countess' }],
    ['a blank company', { company: '' }, { ...changes, company: null }],
    ['no fields', {}, changes],
  ])('changes only the fields sent: %s', async (_, sent, expected) => {
    const context = await signedInPerson('Grace')
    await call(profile.update, changes, { context })

    expect(await call(profile.update, sent, { context })).toMatchObject(expected)
    expect(await call(profile.get, undefined, { context })).toMatchObject(expected)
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

describe('profile.setPhoto', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  /** A signed-in Person, their id, and the image store their calls reach. */
  async function photographed() {
    const imageStore = new InMemoryImageStore()
    const context = { ...(await signedInPerson('Grace')), imageStore }
    const { id } = await call(me, undefined, { context })
    const setPhoto = (file: File | null, as = context) =>
      call(profile.setPhoto, { file }, { context: as })
    const shownPhoto = async () => (await call(profile.get, undefined, { context })).photoUrl
    return { context, id, imageStore, setPhoto, shownPhoto }
  }

  const urlOf = (key: string | undefined) =>
    `https://images.venuta.test/cdn-cgi/image/width=256,format=auto/${key}`

  it.each([
    ['JPEG', images.jpeg, 'image/jpeg'],
    ['PNG', images.png, 'image/png'],
    ['WebP', images.webpLossy, 'image/webp'],
  ])('stores a %s under the Person and shows it on their Profile', async (_, bytes, contentType) => {
    const { context, id, imageStore, setPhoto, shownPhoto } = await photographed()

    const { photoUrl } = await setPhoto(new File([bytes], 'me'))

    const [[key, stored] = [], ...others] = imageStore.objects
    expect(others).toEqual([])
    expect(key).toMatch(new RegExp(`^profiles/${id}/photo/[0-9a-f-]{36}$`))
    expect(stored).toEqual({ contentType, bytes })
    expect(photoUrl).toBe(urlOf(key))
    expect(await shownPhoto()).toBe(photoUrl)
    expect(await call(me, undefined, { context })).toMatchObject({ photoUrl })
  })

  it('keeps the photo when the other fields are saved', async () => {
    const { context, setPhoto } = await photographed()
    const { photoUrl } = await setPhoto(new File([images.png], 'me'))

    expect(await call(profile.update, changes, { context })).toMatchObject({
      ...changes,
      photoUrl,
    })
  })

  it('deletes the replaced image, and the last one on removal', async () => {
    const { imageStore, setPhoto, shownPhoto } = await photographed()
    await setPhoto(new File([images.png], 'first'))
    const [first] = imageStore.objects.keys()

    const { photoUrl } = await setPhoto(new File([images.jpeg], 'second'))

    const [second, ...others] = imageStore.objects.keys()
    expect(others).toEqual([])
    expect(second).not.toBe(first)
    expect(photoUrl).toBe(urlOf(second))

    expect(await setPhoto(null)).toEqual({ photoUrl: null })

    expect(imageStore.objects.size).toBe(0)
    expect(await shownPhoto()).toBeNull()
    expect(await setPhoto(null)).toEqual({ photoUrl: null })
  })

  it('leaves one image, the one shown, when two are set at once', async () => {
    const { context, imageStore, setPhoto, shownPhoto } = await photographed()

    await Promise.all([
      setPhoto(new File([images.png], 'a')),
      setPhoto(new File([images.jpeg], 'b'), { ...onOwnConnection(context), imageStore }),
    ])

    const [key, ...others] = imageStore.objects.keys()
    expect(others).toEqual([])
    expect(await shownPhoto()).toBe(urlOf(key))
  })

  it("never touches another Person's photo", async () => {
    const a = await photographed()
    const b = { ...(await signedInPerson('Person B')), imageStore: a.imageStore }
    const { photoUrl } = await a.setPhoto(new File([images.png], 'a'))

    await a.setPhoto(new File([images.jpeg], 'b'), b)
    await a.setPhoto(null, b)

    expect(await a.shownPhoto()).toBe(photoUrl)
    expect([...a.imageStore.objects.keys()].map(urlOf)).toEqual([photoUrl])
  })

  it('refuses a disguised file with a message for the picker, storing nothing', async () => {
    const { imageStore, setPhoto, shownPhoto } = await photographed()
    const { photoUrl } = await setPhoto(new File([images.png], 'me'))

    await expect(
      setPhoto(new File([gif], 'photo.png', { type: 'image/png' })),
    ).rejects.toMatchObject({
      code: 'IMAGE_UNSUPPORTED',
      message: 'Choose a JPEG, PNG or WebP image.',
    })

    expect(imageStore.objects.size).toBe(1)
    expect(await shownPhoto()).toBe(photoUrl)
  })

  it('saves the new photo and logs when the old image cannot be deleted', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { imageStore, setPhoto, shownPhoto } = await photographed()
    await setPhoto(new File([images.png], 'first'))
    const [first] = imageStore.objects.keys()
    imageStore.failDeletes()

    const { photoUrl } = await setPhoto(new File([images.jpeg], 'second'))

    expect(await shownPhoto()).toBe(photoUrl)
    expect(log).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining(`${first}`),
      expect.any(Error),
    )
  })

  it('deletes the new image when the Person has no Profile to put it on', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { context, id, imageStore, setPhoto } = await photographed()
    await context.getDb().delete(schema.profile).where(eq(schema.profile.personId, id))

    await expect(setPhoto(new File([images.png], 'me'))).rejects.toThrow('has no Profile')

    expect(imageStore.objects.size).toBe(0)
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
      personId: expect.any(String),
      name: 'Grace Hopper',
      headline: null,
      company: null,
      photoUrl: null,
    })
    await expect(
      call(profile.update, { name: 'Admiral Hopper' }, { context }),
    ).resolves.toMatchObject({ name: 'Admiral Hopper' })
  })

  it('gets one seeded from sign-up on me', async () => {
    const context = await withoutProfile('  Katherine Johnson ')

    expect(await call(me, undefined, { context })).toMatchObject({
      name: 'Katherine Johnson',
    })
  })
})
