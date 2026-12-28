import { call } from '@orpc/server'
import { images } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { createTestAuth, testContext } from '#/testing/auth'
import {
  cancelEvent,
  moveEvent,
  orgWithPublishedEvent,
  type PublishedOrg,
  past,
  publish,
  summit,
  versionOf,
} from '#/testing/event'
import { event } from './event.router'

const ada = {
  kind: 'instructor' as const,
  name: 'Ada Lovelace',
  headline: 'Mathematician',
  company: 'Analytical Engines',
  bio: 'Wrote the first program.',
}

/** The Performer's page as a signed-out visitor reads it. */
function visit(code: string, performerId: string) {
  return call(
    event.getPublishedPerformer,
    { code, performerId },
    { context: testContext(createTestAuth()) },
  )
}

const missing = { code: 'NOT_FOUND' }

/** Adds Ada to one of the Org's Events: as the same human as the copy `from`, or else a new one. */
function addAda(org: PublishedOrg, code: string, from?: { id: string }) {
  const target = { orgSlug: org.slug, code }
  const context = org.owner
  return from
    ? call(event.copyPerformer, { ...target, performerId: from.id }, { context })
    : call(event.addPerformer, { ...target, performer: ada }, { context })
}

/** An Org with Ada on its Published Event. */
async function withAda(options?: { draft: boolean }) {
  const org = await orgWithPublishedEvent({}, options)
  return { org, added: await addAda(org, org.code) }
}

/** Another Event of the Org with `from` on it. */
async function anotherWith(
  org: PublishedOrg,
  from: { id: string } | undefined,
  { draft = false, ...input }: { title: string; startsAt?: string; draft?: boolean },
) {
  const created = await call(
    event.create,
    { orgSlug: org.slug, event: { ...summit, ...input } },
    { context: org.owner },
  )
  const { id } = await addAda(org, created.shortCode, from)
  if (!draft) await publish(org.owner, org.slug, created)
  return { id: created.id, code: created.shortCode, slug: created.slug, performerId: id }
}

describe('event.getPublishedPerformer', () => {
  it("shows a visitor the Performer's details on this Event, not those on a newer one", async () => {
    const { org, added } = await withAda()
    const target = { orgSlug: org.slug, code: org.code, performerId: added.id, version: 0 }
    const { photoUrl } = await call(
      event.setPerformerPhoto,
      { ...target, file: new File([images.png], 'ada.png') },
      { context: org.owner },
    )
    const newer = await anotherWith(org, added, { title: 'Next Summit' })
    await call(
      event.updatePerformer,
      {
        ...target,
        code: newer.code,
        performerId: newer.performerId,
        performer: { kind: 'host', name: 'Ada King' },
      },
      { context: org.owner },
    )

    const page = await visit(org.code, added.id)

    expect(page.performer).toEqual({ id: added.id, ...ada, photoUrl })
    expect(page.event).toMatchObject({ title: 'Tech Summit', slug: org.eventSlug })
  })

  it("lists the Org's other Published Events with them, upcoming and ended, latest first", async () => {
    const { org, added } = await withAda()
    const ended = await anotherWith(org, added, { title: 'Ended' })
    await moveEvent(org.owner, ended.id, past)
    const sooner = await anotherWith(org, added, { title: 'Sooner', startsAt: '2098-05-20T09:00' })
    const later = await anotherWith(org, added, { title: 'Later', startsAt: '2099-05-20T10:00' })

    const { otherEvents } = await visit(org.code, added.id)

    expect(otherEvents).toEqual([
      expect.objectContaining({ title: 'Later', slug: later.slug }),
      expect.objectContaining({ title: 'Sooner', slug: sooner.slug }),
      { title: 'Ended', slug: ended.slug, startsAt: past.startsAt, timeZone: 'Europe/Athens' },
    ])
  })

  it('never lists a Draft, a Cancelled Event or one with someone else of the same name', async () => {
    const { org, added } = await withAda()
    await anotherWith(org, added, { title: 'Draft', draft: true })
    const cancelled = await anotherWith(org, added, { title: 'Cancelled' })
    const target = { slug: org.slug, code: cancelled.code }
    await cancelEvent(org.owner, target, await versionOf({ owner: org.owner, ...target }))
    await anotherWith(org, undefined, { title: 'Namesake' })

    expect((await visit(org.code, added.id)).otherEvents).toEqual([])
  })

  it("never lists another Org's Event, even one whose Performer shares the performer_id", async () => {
    const { org, added } = await withAda()
    const other = await withAda()
    const db = org.owner.getDb()
    const [mine] = await db
      .select({ performerId: schema.eventPerformer.performerId })
      .from(schema.eventPerformer)
      .where(eq(schema.eventPerformer.id, added.id))
    // No procedure shares one across Orgs, so arrange it: only the Org's scope keeps it out.
    await db
      .update(schema.eventPerformer)
      .set({ performerId: mine?.performerId })
      .where(eq(schema.eventPerformer.id, other.added.id))

    expect((await visit(org.code, added.id)).otherEvents).toEqual([])
  })

  it('still shows them once the Event has ended or is Cancelled', async () => {
    const ended = await withAda()
    await moveEvent(ended.org.owner, ended.org.id, past)
    const cancelled = await withAda()
    await cancelEvent(cancelled.org.owner, cancelled.org, await versionOf(cancelled.org))

    for (const { org, added } of [ended, cancelled]) {
      expect((await visit(org.code, added.id)).performer.name).toBe('Ada Lovelace')
    }
  })

  it('is not found on a Draft, once removed, or through another Event', async () => {
    const draft = await withAda({ draft: true })
    await expect(visit(draft.org.code, draft.added.id)).rejects.toMatchObject(missing)

    const { org, added } = await withAda()
    const other = await anotherWith(org, added, { title: 'Next Summit' })
    await expect(visit(other.code, added.id)).rejects.toMatchObject(missing)

    await call(
      event.removePerformer,
      { orgSlug: org.slug, code: org.code, performerId: added.id, version: added.version },
      { context: org.owner },
    )
    await expect(visit(org.code, added.id)).rejects.toMatchObject(missing)
  })
})
