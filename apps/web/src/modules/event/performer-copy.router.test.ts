import { call } from '@orpc/server'
import type { PerformerKind } from '@venuta/core/rules'
import { InMemoryImageStore, images } from '@venuta/core/testing'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, ownedOrg, refusals } from '#/testing/auth'
import {
  cancelEvent,
  lockProbingImageStore,
  moveEvent,
  orgWithPublishedEvent,
  past,
  summit,
  versionOf,
} from '#/testing/event'
import { event } from './event.router'

type Org = Awaited<ReturnType<typeof orgWithPublishedEvent>>
type PerformerFields = {
  kind?: PerformerKind
  name: string
  headline?: string
  company?: string
  bio?: string
}
type EventKey = { slug: string; code: string }

const withKind = (fields: PerformerFields) => ({ kind: 'speaker' as const, ...fields })

const ada = {
  kind: 'instructor' as const,
  name: 'Ada Lovelace',
  headline: 'Mathematician',
  company: 'Analytical Engines',
  bio: 'Wrote the first program.',
}

const png = () => new File([images.png], 'ada.png')
const jpeg = () => new File([images.jpeg], 'ada.jpg')

/** The calls on one of the Org's Events, as its owner and on one image store. */
function performersOf(org: Org, code: string, imageStore: InMemoryImageStore) {
  const context = { ...org.owner, imageStore }
  const target = { orgSlug: org.slug, code }
  return {
    list: () => call(event.performers, target, { context }),
    add: (fields: PerformerFields = ada) =>
      call(event.addPerformer, { ...target, performer: withKind(fields) }, { context }),
    update: ({ id, version }: { id: string; version: number }, fields: PerformerFields) =>
      call(
        event.updatePerformer,
        { ...target, performerId: id, version, performer: withKind(fields) },
        { context },
      ),
    remove: ({ id, version }: { id: string; version: number }) =>
      call(event.removePerformer, { ...target, performerId: id, version }, { context }),
    setPhoto: ({ id, version }: { id: string; version: number }, file: File | null) =>
      call(event.setPerformerPhoto, { ...target, performerId: id, version, file }, { context }),
    matches: (search: string) => matches(context, { slug: org.slug, code }, search),
    copy: ({ id }: { id: string }) => copy(context, { slug: org.slug, code }, id),
  }
}

async function matches(context: ORPCContext, { slug, code }: EventKey, search: string) {
  const page = await call(event.performerMatches, { orgSlug: slug, code, search }, { context })
  return page.items
}

function copy(context: ORPCContext, { slug, code }: EventKey, performerId: string) {
  return call(event.copyPerformer, { orgSlug: slug, code, performerId }, { context })
}

/** Another Event of the Org, a Draft. */
async function anotherEvent(org: Org, imageStore: InMemoryImageStore) {
  const { shortCode } = await call(
    event.create,
    { orgSlug: org.slug, event: summit },
    { context: org.owner },
  )
  return performersOf(org, shortCode, imageStore)
}

/** An Org with Ada, photo and all, on its `earlier` Draft and nobody on its Published `current`. */
async function twoEvents({
  org,
  imageStore = new InMemoryImageStore(),
}: {
  org?: Org
  imageStore?: InMemoryImageStore
} = {}) {
  org ??= await orgWithPublishedEvent()
  const earlier = await anotherEvent(org, imageStore)
  const added = await earlier.add()
  const original = { ...added, ...(await earlier.setPhoto(added, png())) }
  return {
    org,
    earlier,
    current: performersOf(org, org.code, imageStore),
    original,
    imageStore,
    keys: () => [...imageStore.objects.keys()],
  }
}

const names = (listed: { name: string }[]) => listed.map(({ name }) => name)

describe('event.performerMatches', () => {
  it("finds the Org's Performers on other Events by part of their name", async () => {
    const { earlier, current, original } = await twoEvents()
    await earlier.add({ name: 'Νίκος Παπάς' })
    const { id, kind, name, headline, company, photoUrl } = original

    expect(await current.matches(' LOVE ')).toEqual([
      { id, kind, name, headline, company, photoUrl },
    ])
    expect(names(await current.matches('ΝΊΚΟΣ'))).toEqual(['Νίκος Παπάς'])
    expect(await current.matches('%')).toEqual([])
    expect(await current.matches(' ')).toEqual([])
  })

  it('lists each once, with the details most recently added, even when older ones changed since', async () => {
    const { org, earlier, current, original, imageStore } = await twoEvents()
    const middle = await anotherEvent(org, imageStore)
    const copied = await middle.copy(original)
    const latest = await middle.update(copied, { ...ada, name: 'Ada King' })
    await earlier.update(original, { ...ada, headline: 'Changed later' })

    expect(await current.matches('ada')).toMatchObject([{ id: latest.id, name: 'Ada King' }])
    expect(await current.matches('Lovelace')).toEqual([])
  })

  it('leaves out those already on this Event, whatever they are called there', async () => {
    const { current, original } = await twoEvents()
    const copied = await current.copy(original)
    const renamed = await current.update(copied, { name: 'Countess' })

    expect(await current.matches('ada')).toEqual([])

    await current.remove(renamed)
    expect(await current.matches('ada')).toMatchObject([{ id: original.id }])
  })

  it('reaches every match a page at a time, also those with the same name', async () => {
    const { org, earlier, original } = await twoEvents()
    const others = [await earlier.add(), await earlier.add(), await earlier.add({ name: 'Adam' })]

    const found: string[] = []
    let cursor: string | undefined
    do {
      const page = await call(
        event.performerMatches,
        { orgSlug: org.slug, code: org.code, search: 'ad', cursor, limit: 1 },
        { context: org.owner },
      )
      found.push(...page.items.map(({ id }) => id))
      cursor = page.nextCursor ?? undefined
    } while (cursor)

    expect(found).toHaveLength(4)
    expect(new Set(found)).toEqual(new Set([original, ...others].map(({ id }) => id)))
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const { org } = await twoEvents()

    const found = matches(await contextOf(caller, org), org, 'ada')

    if (refusal) await expect(found).rejects.toMatchObject({ code: refusal })
    else await expect(found).resolves.toHaveLength(1)
  })
})

describe('event.copyPerformer', () => {
  it('adds them to the end of the list with the same role, details and a photo of their own', async () => {
    const { org, current, original, imageStore, keys } = await twoEvents()
    const grace = await current.add({ name: 'Grace Hopper' })
    const eventVersion = await versionOf(org)

    const copied = await current.copy(original)

    expect(copied).toEqual({
      ...ada,
      id: expect.any(String),
      photoUrl: expect.any(String),
      version: 0,
    })
    expect(copied.id).not.toBe(original.id)
    expect(await current.list()).toEqual([grace, copied])
    const [, key = ''] = keys()
    expect(key).toMatch(new RegExp(`^events/${org.id}/performers/[0-9a-f-]{36}$`))
    expect(copied.photoUrl).toContain(key)
    expect(imageStore.objects.get(key)).toEqual({ contentType: 'image/png', bytes: images.png })
    expect(await versionOf(org)).toBe(eventVersion)
  })

  it('copies one without a photo', async () => {
    const { earlier, current, keys } = await twoEvents()
    const before = keys()
    const grace = await earlier.add({ name: 'Grace Hopper' })

    await expect(current.copy(grace)).resolves.toMatchObject({ photoUrl: null })
    expect(keys()).toEqual(before)
  })

  it('keeps them the same human, unlike a new Performer with the same name', async () => {
    const { org, current, original, imageStore } = await twoEvents()
    const next = await anotherEvent(org, imageStore)

    const copied = await current.copy(original)
    expect(await next.matches('ada')).toMatchObject([{ id: copied.id }])

    const namesake = await next.add()
    expect(await next.matches('ada')).toMatchObject([{ id: copied.id }])
    const last = await anotherEvent(org, imageStore)
    expect((await last.matches('ada')).map(({ id }) => id).sort()).toEqual(
      [copied.id, namesake.id].sort(),
    )
  })

  it.each([
    'the copy',
    'the original',
  ])('changing and removing %s leaves the other and their photo', async (which) => {
    const { earlier, current, original, keys } = await twoEvents()
    const copied = await current.copy(original)
    const [originalKey, copiedKey] = keys()
    const [changed, on, other, kept, keptKey] =
      which === 'the copy'
        ? [copied, current, earlier, original, originalKey]
        : [original, earlier, current, copied, copiedKey]

    const updated = await on.update(changed, { kind: 'host', name: 'Ada King' })
    const { version } = await on.setPhoto(updated, jpeg())
    expect(await other.list()).toEqual([kept])
    await on.remove({ id: changed.id, version })

    expect(await other.list()).toEqual([kept])
    expect(keys()).toEqual([keptKey])
  })

  it.each([
    [
      'a Cancelled Event that ended',
      'EVENT_CANCELLED',
      async (org: Org) => {
        await cancelEvent(org.owner, org, await versionOf(org))
        await moveEvent(org.owner, org.id, past)
      },
    ],
    [
      'a Published Event that ended',
      'EVENT_ENDED',
      (org: Org) => moveEvent(org.owner, org.id, past),
    ],
    ['a Performer already on the Event', 'PERFORMER_ALREADY_ADDED', async () => {}],
  ] as const)('refuses %s with %s, leaving no copied photo', async (_, code, arrange) => {
    const { org, current, original, keys } = await twoEvents()
    const copied = await current.copy(original)
    await arrange(org)
    const before = keys()

    for (const from of [original, copied]) {
      await expect(current.copy(from)).rejects.toMatchObject({ code, status: 409, defined: true })
    }

    expect(await current.list()).toEqual([copied])
    expect(keys()).toEqual(before)
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const { org, current, original, imageStore, keys } = await twoEvents()
    const context = { ...(await contextOf(caller, org)), imageStore }

    const copied = copy(context, org, original.id)

    if (refusal) await expect(copied).rejects.toMatchObject({ code: refusal })
    else await expect(copied).resolves.toMatchObject(ada)
    expect(await current.list()).toHaveLength(refusal ? 0 : 1)
    expect(keys()).toHaveLength(refusal ? 1 : 2)
  })

  it('never calls the image store while the Event is locked', async () => {
    const org = await orgWithPublishedEvent()
    const { imageStore, calls } = lockProbingImageStore(org)
    const { current, original } = await twoEvents({ org, imageStore })

    await current.copy(original)
    await expect(current.copy(original)).rejects.toMatchObject({ code: 'PERFORMER_ALREADY_ADDED' })

    expect(calls).toEqual(['put', 'copy', 'copy', 'delete'])
  })
})

describe("another Org's owner", () => {
  it("never finds or copies the first Org's Performers at their own Event", async () => {
    const { original, imageStore, keys } = await twoEvents()
    const mine = await orgWithPublishedEvent()
    const event = performersOf(mine, mine.code, imageStore)

    expect(await event.matches('ada')).toEqual([])
    await expect(event.copy(original)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await event.list()).toEqual([])
    expect(keys()).toHaveLength(1)
  })

  it("is answered as if the first Org's Event weren't there", async () => {
    const { org, original, imageStore, current, keys } = await twoEvents()
    const other = await ownedOrg()
    const context = { ...other.owner, imageStore }
    const theirs = { slug: other.slug, code: org.code }

    await expect(matches(context, theirs, 'ada')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(copy(context, theirs, original.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await current.list()).toEqual([])
    expect(keys()).toHaveLength(1)
  })
})
