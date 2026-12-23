import { call } from '@orpc/server'
import { gif, InMemoryImageStore, images } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  contextOf,
  createTestAuth,
  onOwnConnection,
  ownedOrg,
  refusals,
  testContext,
} from '#/testing/auth'
import { cancelEvent, moveEvent, orgWithPublishedEvent, past, versionOf } from '#/testing/event'
import { event } from './event.router'

const png = () => new File([images.png], 'ada.png')
const jpeg = () => new File([images.jpeg], 'ada.jpg')

const urlOf = (key: string | undefined) =>
  `https://images.venuta.test/cdn-cgi/image/width=256,format=auto/${key}`

type Org = Awaited<ReturnType<typeof orgWithPublishedEvent>>
type Caller = { as?: ORPCContext; orgSlug?: string; code?: string }

/** An Org's Event with the Speaker `ada`, and the calls that reach one image store. */
async function withAda({
  draft = false,
  imageStore = new InMemoryImageStore(),
}: {
  draft?: boolean
  imageStore?: InMemoryImageStore
} = {}) {
  const org = await orgWithPublishedEvent({}, { draft })
  const ada = await call(
    event.addSpeaker,
    { orgSlug: org.slug, code: org.code, speaker: { name: 'Ada Lovelace' } },
    { context: org.owner },
  )
  const target = ({ orgSlug = org.slug, code = org.code }: Caller) => ({
    orgSlug,
    code,
    speakerId: ada.id,
  })
  const setPhoto = (file: File | null, version: number, caller: Caller = {}) =>
    call(
      event.setSpeakerPhoto,
      { ...target(caller), version, file },
      { context: { ...(caller.as ?? org.owner), imageStore } },
    )
  const removeAda = (version: number) =>
    call(event.removeSpeaker, { ...target({}), version }, { context: { ...org.owner, imageStore } })
  const list = () =>
    call(event.speakers, { orgSlug: org.slug, code: org.code }, { context: org.owner })
  return {
    org,
    ada,
    imageStore,
    keys: () => [...imageStore.objects.keys()],
    setPhoto,
    removeAda,
    list,
  }
}

describe('event.setSpeakerPhoto', () => {
  it("stores the photo under the Event, and leaves the Event's version alone", async () => {
    const { org, ada, imageStore, setPhoto, list } = await withAda()
    const eventVersion = await versionOf(org)

    const saved = await setPhoto(png(), ada.version)

    const [[key, object] = [], ...others] = imageStore.objects
    expect(others).toEqual([])
    expect(key).toMatch(new RegExp(`^events/${org.id}/speakers/[0-9a-f-]{36}$`))
    expect(object).toEqual({ contentType: 'image/png', bytes: images.png })
    expect(saved).toEqual({ photoUrl: urlOf(key), version: 1 })
    expect(await list()).toEqual([{ ...ada, ...saved }])
    expect(await versionOf(org)).toBe(eventVersion)
  })

  it('returns the version that saves the text fields next, which keep the photo', async () => {
    const { org, ada, setPhoto } = await withAda()
    const { photoUrl, version } = await setPhoto(png(), ada.version)

    const updated = await call(
      event.updateSpeaker,
      {
        orgSlug: org.slug,
        code: org.code,
        speakerId: ada.id,
        version,
        speaker: { name: 'Ada King' },
      },
      { context: org.owner },
    )

    expect(updated).toMatchObject({ name: 'Ada King', photoUrl, version: 2 })
  })

  it('deletes the replaced file, and the last one on removal', async () => {
    const { ada, keys, setPhoto, list } = await withAda()
    const first = await setPhoto(png(), ada.version)
    const [firstKey] = keys()

    const second = await setPhoto(jpeg(), first.version)

    const [secondKey, ...others] = keys()
    expect(others).toEqual([])
    expect(secondKey).not.toBe(firstKey)
    expect(second.photoUrl).toBe(urlOf(secondKey))

    expect(await setPhoto(null, second.version)).toEqual({ photoUrl: null, version: 3 })
    expect(keys()).toEqual([])
    expect(await list()).toMatchObject([{ photoUrl: null, version: 3 }])
  })

  it.each([
    ['is not an image', new File([gif], 'ada.png', { type: 'image/png' }), 'IMAGE_UNSUPPORTED'],
    ['is over 5 MB', new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'ada.png'), 'IMAGE_TOO_LARGE'],
  ])('refuses a file that %s, storing nothing', async (_, file, code) => {
    const { ada, keys, setPhoto, list } = await withAda()

    await expect(setPhoto(file, ada.version)).rejects.toMatchObject({ code, defined: true })

    expect(keys()).toEqual([])
    expect(await list()).toEqual([ada])
  })

  it.each([
    [
      'a Cancelled Event that ended, from an outdated copy',
      'EVENT_CANCELLED',
      async (org: Org) => {
        await cancelEvent(org.owner, org, await versionOf(org))
        await moveEvent(org.owner, org.id, past)
      },
    ],
    [
      'a Published Event that ended, from an outdated copy',
      'EVENT_ENDED',
      (org: Org) => moveEvent(org.owner, org.id, past),
    ],
    ['a Speaker changed since they were loaded', 'SPEAKER_CONFLICT', async () => {}],
  ] as const)('refuses %s with %s, as removing the Speaker is, keeping their photo', async (_, code, arrange) => {
    const { org, ada, keys, setPhoto, removeAda, list } = await withAda()
    await setPhoto(png(), ada.version)
    await arrange(org)
    const before = { listed: await list(), keys: keys() }

    for (const write of [
      () => setPhoto(jpeg(), ada.version),
      () => setPhoto(null, ada.version),
      () => removeAda(ada.version),
    ]) {
      await expect(write()).rejects.toMatchObject({ code, status: 409, defined: true })
      expect({ listed: await list(), keys: keys() }).toEqual(before)
    }
  })

  it.each([
    ...refusals('FORBIDDEN'),
    ["another Org's owner, through their own Org", 'NOT_FOUND'],
    ["another Org's owner, through their own Event", 'NOT_FOUND'],
  ] as const)('as %s: refused with %s', async (caller, refusal) => {
    const { org, ada, keys, setPhoto, list } = await withAda()
    const { version } = await setPhoto(png(), ada.version)
    const before = { listed: await list(), keys: keys() }
    const as = await callerOf(caller, org)

    if (!refusal) {
      const replaced = await setPhoto(jpeg(), version, as)
      await expect(setPhoto(null, replaced.version, as)).resolves.toMatchObject({ photoUrl: null })
      return
    }
    for (const file of [jpeg(), null]) {
      await expect(setPhoto(file, version, as)).rejects.toMatchObject({ code: refusal })
    }
    expect({ listed: await list(), keys: keys() }).toEqual(before)
  })
})

async function callerOf(caller: string, org: Org): Promise<Caller> {
  if (caller.endsWith('their own Org')) {
    const other = await ownedOrg()
    return { as: other.owner, orgSlug: other.slug }
  }
  if (caller.endsWith('their own Event')) {
    const other = await orgWithPublishedEvent()
    return { as: other.owner, orgSlug: other.slug, code: other.code }
  }
  return { as: await contextOf(caller as Parameters<typeof contextOf>[0], org) }
}

it('removing a Speaker deletes the file of their photo', async () => {
  const { ada, keys, setPhoto, removeAda, list } = await withAda()
  const { version } = await setPhoto(png(), ada.version)

  await removeAda(version)

  expect(keys()).toEqual([])
  expect(await list()).toEqual([])
})

it('never calls the image store while the Event is locked', async () => {
  const calls: string[] = []
  let org: Org | undefined
  /** Takes the Event's lock from another connection, failing if it is held. */
  async function whileUnlocked(name: string) {
    if (!org) throw new Error('No Event yet')
    await onOwnConnection(org.owner)
      .getDb()
      .select({ id: schema.event.id })
      .from(schema.event)
      .where(eq(schema.event.id, org.id))
      .for('no key update', { noWait: true })
    calls.push(name)
  }
  class ProbingImageStore extends InMemoryImageStore {
    override async put(...args: Parameters<InMemoryImageStore['put']>) {
      await whileUnlocked('put')
      await super.put(...args)
    }
    override async delete(key: string) {
      await whileUnlocked('delete')
      await super.delete(key)
    }
  }
  const { ada, setPhoto, removeAda, ...arranged } = await withAda({
    imageStore: new ProbingImageStore(),
  })
  org = arranged.org

  const first = await setPhoto(png(), ada.version)
  const second = await setPhoto(jpeg(), first.version)
  await expect(setPhoto(png(), first.version)).rejects.toMatchObject({ code: 'SPEAKER_CONFLICT' })
  await removeAda(second.version)

  expect(calls).toEqual(['put', 'put', 'delete', 'put', 'delete', 'delete'])
})

it.each([
  ['the public page', false],
  ['the Draft preview', true],
])("%s shows each Speaker's photo, or none, without its key", async (_, draft) => {
  const { org, ada, setPhoto } = await withAda({ draft })
  const { photoUrl } = await setPhoto(png(), ada.version)
  await call(
    event.addSpeaker,
    { orgSlug: org.slug, code: org.code, speaker: { name: 'Grace Hopper' } },
    { context: org.owner },
  )

  const page = draft
    ? await call(event.preview, { orgSlug: org.slug, code: org.code }, { context: org.owner })
    : await call(event.getPublished, { code: org.code }, { context: testContext(createTestAuth()) })

  expect(page.event.speakers).toEqual([
    { id: ada.id, name: 'Ada Lovelace', headline: '', company: '', photoUrl },
    { id: expect.any(String), name: 'Grace Hopper', headline: '', company: '', photoUrl: null },
  ])
})
