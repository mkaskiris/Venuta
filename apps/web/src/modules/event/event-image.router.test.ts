import { call } from '@orpc/server'
import { gif, InMemoryImageStore, images } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { org as orgRouter } from '#/modules/organization/org.router'
import type { ORPCContext } from '#/orpc/procedures'
import {
  contextOf,
  createTestAuth,
  onOwnConnection,
  ownedOrg,
  refusals,
  signedInPerson,
  testContext,
} from '#/testing/auth'
import {
  cancelEvent,
  moveEvent,
  orgWithPublishedEvent,
  past,
  register,
  versionOf,
} from '#/testing/event'
import { event } from './event.router'

const png = () => new File([images.png], 'cover.png')
const jpeg = () => new File([images.jpeg], 'cover.jpg')

const urlOf = (key: string | undefined, width: number) =>
  `https://images.venuta.test/cdn-cgi/image/width=${width},format=auto/${key}`

type Org = Awaited<ReturnType<typeof orgWithPublishedEvent>>

/** An Org's Event, and `setCover`, whose calls all reach one image store. */
async function covered(input: Parameters<typeof orgWithPublishedEvent>[1] = {}) {
  const org = await orgWithPublishedEvent({}, input)
  const imageStore = new InMemoryImageStore()
  return { org, imageStore, setCover: coverSetter(org, imageStore) }
}

function coverSetter(org: Org, imageStore: InMemoryImageStore) {
  return (
    file: File | null,
    version: number,
    { as = org.owner, orgSlug = org.slug }: { as?: ORPCContext; orgSlug?: string } = {},
  ) =>
    call(
      event.setImage,
      { orgSlug, code: org.code, slot: 'cover', version, file },
      { context: { ...as, imageStore } },
    )
}

async function stored(org: Org) {
  const [row] = await org.owner
    .getDb()
    .select({ coverKey: schema.event.coverKey, version: schema.event.version })
    .from(schema.event)
    .where(eq(schema.event.id, org.id))
  return row
}

describe('event.setImage', () => {
  it('stores the cover under the Event, and returns its URL and the new version', async () => {
    const { org, imageStore, setCover } = await covered({ draft: true })

    const saved = await setCover(png(), org.current.version)

    const [[key, object] = [], ...others] = imageStore.objects
    expect(others).toEqual([])
    expect(key).toMatch(new RegExp(`^events/${org.id}/cover/[0-9a-f-]{36}$`))
    expect(object).toEqual({ contentType: 'image/png', bytes: images.png })
    expect(saved).toEqual({ url: urlOf(key, 1280), version: org.current.version + 1 })
    expect(await stored(org)).toEqual({ coverKey: key, version: saved.version })
    const managed = await call(
      event.get,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    expect(managed).toMatchObject({ coverUrl: saved.url, version: saved.version })
    expect(managed).not.toHaveProperty('coverKey')
  })

  it("shows the cover beside the Org's logo on the public page, without either key", async () => {
    const { org, setCover } = await covered()
    const cover = await setCover(png(), org.current.version)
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

    expect(page.event).toMatchObject({ coverUrl: cover.url, org: { logoUrl } })
    expect(logoUrl).toContain('/logo/')
    expect(page.event).not.toHaveProperty('coverKey')
    expect(page.event.org).not.toHaveProperty('logo')
  })

  it('shows the cover on the public page and on the cards of the Org and of its attendees', async () => {
    const { org, imageStore, setCover } = await covered()
    const attendee = await signedInPerson('Ada')
    await register(attendee, org.code)

    await setCover(png(), await versionOf(org))

    const [key] = imageStore.objects.keys()
    const visitor = testContext(createTestAuth())
    const page = await call(event.getPublished, { code: org.code }, { context: visitor })
    expect(page.event.coverUrl).toBe(urlOf(key, 1280))
    expect(page.event).not.toHaveProperty('coverKey')
    const card = { coverUrl: urlOf(key, 384) }
    const listed = await call(event.listOfOrg, { orgSlug: org.slug }, { context: org.owner })
    expect(listed.items).toMatchObject([card])
    expect(await call(event.listMine, undefined, { context: attendee })).toMatchObject([card])
    const upcoming = await call(event.listPersonal, { section: 'upcoming' }, { context: attendee })
    expect(upcoming.items).toMatchObject([card])
  })

  it('deletes the replaced image, and the last one on removal', async () => {
    const { org, imageStore, setCover } = await covered()
    const first = await setCover(png(), org.current.version)
    const [firstKey] = imageStore.objects.keys()

    const second = await setCover(jpeg(), first.version)

    const [secondKey, ...others] = imageStore.objects.keys()
    expect(others).toEqual([])
    expect(secondKey).not.toBe(firstKey)
    expect(await stored(org)).toEqual({ coverKey: secondKey, version: second.version })

    expect(await setCover(null, second.version)).toEqual({ url: null, version: second.version + 1 })
    expect(imageStore.objects.size).toBe(0)
    expect(await stored(org)).toMatchObject({ coverKey: null })
  })

  it('never calls the image store while the Event is locked', async () => {
    const org = await orgWithPublishedEvent()
    const calls: string[] = []
    /** Takes the Event's lock from another connection, failing if it is held. */
    async function whileUnlocked(name: string) {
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
    const setCover = coverSetter(org, new ProbingImageStore())

    const { version } = await setCover(png(), org.current.version)
    await setCover(jpeg(), version)
    await expect(setCover(png(), version)).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })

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
  ] as const)('refuses %s with %s, keeping the cover it had', async (_, code, arrange) => {
    const { org, imageStore, setCover } = await covered()
    const { version } = await setCover(png(), org.current.version)
    const outdated = await arrange(org, version)
    const before = await stored(org)
    const keys = [...imageStore.objects.keys()]

    for (const file of [jpeg(), null]) {
      await expect(setCover(file, outdated)).rejects.toMatchObject({
        code,
        status: 409,
        defined: true,
      })
      expect(await stored(org)).toEqual(before)
      expect([...imageStore.objects.keys()]).toEqual(keys)
    }
  })

  it('refuses a file that is not an image, storing nothing', async () => {
    const { org, imageStore, setCover } = await covered()

    await expect(
      setCover(new File([gif], 'cover.png', { type: 'image/png' }), org.current.version),
    ).rejects.toMatchObject({ code: 'IMAGE_UNSUPPORTED', defined: true })

    expect(imageStore.objects.size).toBe(0)
    expect(await stored(org)).toEqual({ coverKey: null, version: org.current.version })
  })

  it.each([
    ...refusals('FORBIDDEN'),
    ["another Org's owner, through their own Org", 'NOT_FOUND'],
  ] as const)('as %s: refused with %s', async (caller, refusal) => {
    const { org, imageStore, setCover } = await covered()
    const { version } = await setCover(png(), org.current.version)
    const before = await stored(org)
    const keys = [...imageStore.objects.keys()]
    const other = caller.startsWith('another') ? await ownedOrg() : null
    const as = other
      ? { as: other.owner, orgSlug: other.slug }
      : { as: await contextOf(caller as Parameters<typeof contextOf>[0], org) }

    if (!refusal) {
      const replaced = await setCover(jpeg(), version, as)
      await expect(setCover(null, replaced.version, as)).resolves.toMatchObject({ url: null })
      return
    }
    for (const file of [jpeg(), null]) {
      await expect(setCover(file, version, as)).rejects.toMatchObject({ code: refusal })
    }
    expect(await stored(org)).toEqual(before)
    expect([...imageStore.objects.keys()]).toEqual(keys)
  })
})
