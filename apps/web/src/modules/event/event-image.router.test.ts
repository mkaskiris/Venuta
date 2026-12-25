import { call } from '@orpc/server'
import type { EventImageSlot } from '@venuta/core/rules'
import { gif, InMemoryImageStore, images } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { org as orgRouter } from '#/modules/organization/org.router'
import type { ORPCContext } from '#/orpc/procedures'
import {
  contextOf,
  createTestAuth,
  ownedOrg,
  refusals,
  signedInPerson,
  testContext,
} from '#/testing/auth'
import {
  cancelEvent,
  lockProbingImageStore,
  moveEvent,
  orgWithPublishedEvent,
  past,
  register,
  versionOf,
} from '#/testing/event'
import { event } from './event.router'

const png = () => new File([images.png], 'image.png')
const jpeg = () => new File([images.jpeg], 'image.jpg')

const urlOf = (key: string | undefined, width: number) =>
  `https://images.venuta.test/cdn-cgi/image/width=${width},format=auto/${key}`

type Org = Awaited<ReturnType<typeof orgWithPublishedEvent>>

/** An Org's Event, and `setImage` for its `slot`, whose calls all reach one image store. */
async function eventWithSlot(
  slot: EventImageSlot,
  input: Parameters<typeof orgWithPublishedEvent>[1] = {},
) {
  const org = await orgWithPublishedEvent({}, input)
  const imageStore = new InMemoryImageStore()
  return { org, imageStore, setImage: imageSetter(slot, org, imageStore) }
}

function imageSetter(slot: EventImageSlot, org: Org, imageStore: InMemoryImageStore) {
  return (
    file: File | null,
    version: number,
    { as = org.owner, orgSlug = org.slug }: { as?: ORPCContext; orgSlug?: string } = {},
  ) =>
    call(
      event.setImage,
      { orgSlug, code: org.code, slot, version, file },
      { context: { ...as, imageStore } },
    )
}

async function stored(org: Org) {
  const [row] = await org.owner
    .getDb()
    .select({
      cover: schema.event.coverKey,
      banner: schema.event.bannerKey,
      version: schema.event.version,
    })
    .from(schema.event)
    .where(eq(schema.event.id, org.id))
  return row
}

const none = { cover: null, banner: null }
const noUrls = { coverUrl: null, bannerUrl: null }

describe.each([
  { slot: 'cover', width: 1280 },
  { slot: 'banner', width: 768 },
] as const)('event.setImage of the $slot', ({ slot, width }) => {
  it('stores the image under the Event, and returns its URL and the new version', async () => {
    const { org, imageStore, setImage } = await eventWithSlot(slot, { draft: true })

    const saved = await setImage(png(), org.current.version)

    const [[key, object] = [], ...others] = imageStore.objects
    expect(others).toEqual([])
    expect(key).toMatch(new RegExp(`^events/${org.id}/${slot}/[0-9a-f-]{36}$`))
    expect(object).toEqual({ contentType: 'image/png', bytes: images.png })
    expect(saved).toEqual({ url: urlOf(key, width), version: org.current.version + 1 })
    expect(await stored(org)).toEqual({ ...none, [slot]: key, version: saved.version })
    const managed = await call(
      event.get,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    expect(managed).toMatchObject({ ...noUrls, [`${slot}Url`]: saved.url, version: saved.version })
    expect(managed).not.toHaveProperty(`${slot}Key`)
  })

  it('deletes the replaced image, and the last one on removal', async () => {
    const { org, imageStore, setImage } = await eventWithSlot(slot)
    const first = await setImage(png(), org.current.version)
    const [firstKey] = imageStore.objects.keys()

    const second = await setImage(jpeg(), first.version)

    const [secondKey, ...others] = imageStore.objects.keys()
    expect(others).toEqual([])
    expect(secondKey).not.toBe(firstKey)
    expect(await stored(org)).toEqual({ ...none, [slot]: secondKey, version: second.version })

    expect(await setImage(null, second.version)).toEqual({ url: null, version: second.version + 1 })
    expect(imageStore.objects.size).toBe(0)
    expect(await stored(org)).toMatchObject(none)
  })

  it('never calls the image store while the Event is locked', async () => {
    const org = await orgWithPublishedEvent()
    const { imageStore, calls } = lockProbingImageStore(org)
    const setImage = imageSetter(slot, org, imageStore)

    const { version } = await setImage(png(), org.current.version)
    await setImage(jpeg(), version)
    await expect(setImage(png(), version)).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })

    expect(calls).toEqual(['put', 'put', 'delete', 'put', 'delete'])
  })

  it.each([
    [
      'a Cancelled Event that ended, from an outdated copy',
      'EVENT_CANCELLED',
      async (org: Org, version: number) => {
        await cancelEvent(org.owner, org, version)
        await moveEvent(org.owner, org.id, past)
        return version
      },
    ],
    [
      'a Published Event that ended, from an outdated copy',
      'EVENT_ENDED',
      async (org: Org, version: number) => {
        await moveEvent(org.owner, org.id, past)
        return version
      },
    ],
    [
      'an Event changed since it was loaded',
      'EVENT_CONFLICT',
      async (_: Org, version: number) => version - 1,
    ],
  ] as const)('refuses %s with %s, keeping the image it had', async (_, code, arrange) => {
    const { org, imageStore, setImage } = await eventWithSlot(slot)
    const { version } = await setImage(png(), org.current.version)
    const outdated = await arrange(org, version)
    const before = await stored(org)
    const keys = [...imageStore.objects.keys()]

    for (const file of [jpeg(), null]) {
      await expect(setImage(file, outdated)).rejects.toMatchObject({
        code,
        status: 409,
        defined: true,
      })
      expect(await stored(org)).toEqual(before)
      expect([...imageStore.objects.keys()]).toEqual(keys)
    }
  })

  it.each([
    ['is not an image', gif, 'IMAGE_UNSUPPORTED'],
    ['is over 5 MB', new Uint8Array(5 * 1024 * 1024 + 1), 'IMAGE_TOO_LARGE'],
  ])('refuses a file that %s, storing nothing', async (_, bytes, code) => {
    const { org, imageStore, setImage } = await eventWithSlot(slot)

    await expect(
      setImage(new File([bytes], 'image.png', { type: 'image/png' }), org.current.version),
    ).rejects.toMatchObject({ code, defined: true })

    expect(imageStore.objects.size).toBe(0)
    expect(await stored(org)).toEqual({ ...none, version: org.current.version })
  })

  it.each([
    ...refusals('FORBIDDEN'),
    ["another Org's owner, through their own Org", 'NOT_FOUND'],
  ] as const)('as %s: refused with %s', async (caller, refusal) => {
    const { org, imageStore, setImage } = await eventWithSlot(slot)
    const { version } = await setImage(png(), org.current.version)
    const before = await stored(org)
    const keys = [...imageStore.objects.keys()]
    const other = caller.startsWith('another') ? await ownedOrg() : null
    const as = other
      ? { as: other.owner, orgSlug: other.slug }
      : { as: await contextOf(caller as Parameters<typeof contextOf>[0], org) }

    if (!refusal) {
      const replaced = await setImage(jpeg(), version, as)
      await expect(setImage(null, replaced.version, as)).resolves.toMatchObject({ url: null })
      return
    }
    for (const file of [jpeg(), null]) {
      await expect(setImage(file, version, as)).rejects.toMatchObject({ code: refusal })
    }
    expect(await stored(org)).toEqual(before)
    expect([...imageStore.objects.keys()]).toEqual(keys)
  })
})

describe('the images of an Event', () => {
  it("shows the cover beside the Org's logo on the public page, without either key", async () => {
    const { org, setImage } = await eventWithSlot('cover')
    await setImage(png(), org.current.version)
    const { logoUrl } = await call(
      orgRouter.setLogo,
      { orgSlug: org.slug, file: png() },
      { context: org.owner },
    )

    const page = await call(
      event.getPublished,
      { code: org.code },
      { context: testContext(createTestAuth()) },
    )

    expect(page.event).toMatchObject({
      coverUrl: expect.stringContaining('/cover/'),
      org: { logoUrl },
    })
    expect(logoUrl).toContain('/logo/')
    expect(page.event).not.toHaveProperty('coverKey')
    expect(page.event.org).not.toHaveProperty('logo')
  })

  it('shows the cover on the public page and on the cards of the Org and of its attendees', async () => {
    const { org, imageStore, setImage } = await eventWithSlot('cover')
    const attendee = await signedInPerson('Ada')
    await register(attendee, org.code)

    await setImage(png(), await versionOf(org))

    const [key] = imageStore.objects.keys()
    const visitor = testContext(createTestAuth())
    const page = await call(event.getPublished, { code: org.code }, { context: visitor })
    const card = { coverUrl: urlOf(key, 384) }
    expect(page.event).toMatchObject(card)
    expect(page.event).not.toHaveProperty('coverKey')
    const listed = await call(event.listOfOrg, { orgSlug: org.slug }, { context: org.owner })
    expect(listed.items).toMatchObject([card])
    expect(await call(event.listMine, undefined, { context: attendee })).toMatchObject([card])
    const upcoming = await call(event.listPersonal, { section: 'upcoming' }, { context: attendee })
    expect(upcoming.items).toMatchObject([card])
  })

  it('shows the banner on the public page beside the cover, and removes one without the other', async () => {
    const { org, imageStore, setImage } = await eventWithSlot('banner')
    const cover = await imageSetter('cover', org, imageStore)(png(), org.current.version)
    const banner = await setImage(png(), cover.version)
    const [coverKey, bannerKey] = [...imageStore.objects.keys()]
    const visitor = testContext(createTestAuth())

    const page = await call(event.getPublished, { code: org.code }, { context: visitor })

    expect(page.event).toMatchObject({
      coverUrl: urlOf(coverKey, 384),
      bannerUrl: urlOf(bannerKey, 768),
    })
    expect(page.event).not.toHaveProperty('bannerKey')

    await setImage(null, banner.version)
    expect(await stored(org)).toMatchObject({ cover: coverKey, banner: null })
    expect([...imageStore.objects.keys()]).toEqual([coverKey])
  })
})
