import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { eq, sql } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { emailOf, newSignUp, ownedOrg, signedInMember, signedInPerson } from '#/testing/auth'
import {
  addPromoCode,
  moveEvent,
  orgWithEvent,
  orgWithPublishedEvent,
  type PublishedOrg,
  past,
  register,
  summit,
} from '#/testing/event'
import { event } from './event/event.router'
import { invitation } from './organization/invitation.router'
import { member } from './organization/member.router'

type PageOf = (page: { cursor?: string; limit?: number }) => Promise<{
  items: { id: string }[]
  nextCursor: string | null
}>

const idsOf = ({ items }: { items: { id: string }[] }) => items.map(({ id }) => id)

/** The ids on each page of one row, first page first. */
async function pagesOfOne(read: PageOf) {
  const pages: string[][] = []
  let cursor: string | undefined
  do {
    const page = await read({ limit: 1, ...(cursor ? { cursor } : {}) })
    pages.push(idsOf(page))
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  return pages
}

const promoCodesOf =
  (org: PublishedOrg): PageOf =>
  (page) =>
    call(event.promoCodes, { orgSlug: org.slug, code: org.code, ...page }, { context: org.owner })

const membersOf =
  (org: { owner: ORPCContext; slug: string }): PageOf =>
  (page) =>
    call(member.listOfOrg, { orgSlug: org.slug, ...page }, { context: org.owner })

const speakersOffered =
  (org: PublishedOrg): PageOf =>
  (page) =>
    call(
      event.speakerMatches,
      { orgSlug: org.slug, code: org.code, search: 'ada', ...page },
      { context: org.owner },
    )

async function withPromoCodes() {
  const org = await orgWithPublishedEvent()
  for (const code of ['FIRST', 'SECOND', 'THIRD']) await addPromoCode(org.owner, org, { code })
  return {
    org,
    read: promoCodesOf(org),
    remove: async (id: string) => {
      await call(
        event.deletePromoCode,
        { orgSlug: org.slug, code: org.code, promoCodeId: id, version: 0 },
        { context: org.owner },
      )
    },
  }
}

async function withMembers() {
  const org = await ownedOrg()
  await signedInMember(org.orgId, 'staff')
  await signedInMember(org.orgId, 'staff')
  return {
    org,
    read: membersOf(org),
    remove: async (id: string) => {
      await org.owner.getDb().delete(schema.member).where(eq(schema.member.id, id))
    },
  }
}

/** An Org whose other Event has three Speakers to offer. */
async function withSpeakers() {
  const org = await orgWithPublishedEvent()
  const other = await call(
    event.create,
    { orgSlug: org.slug, event: summit },
    { context: org.owner },
  )
  const target = { orgSlug: org.slug, code: other.shortCode }
  for (const name of ['Ada A', 'Ada B', 'Ada C']) {
    await call(event.addSpeaker, { ...target, speaker: { name } }, { context: org.owner })
  }
  return {
    org,
    read: speakersOffered(org),
    remove: async (id: string) => {
      await call(
        event.removeSpeaker,
        { ...target, speakerId: id, version: 0 },
        { context: org.owner },
      )
    },
  }
}

const eventsOf =
  (org: { owner: ORPCContext; slug: string }): PageOf =>
  (page) =>
    call(event.listOfOrg, { orgSlug: org.slug, ...page }, { context: org.owner })

const attendeesOf =
  (org: PublishedOrg): PageOf =>
  (page) =>
    call(
      event.listRegistrations,
      { orgSlug: org.slug, code: org.code, ...page },
      { context: org.owner },
    )

const invitationsOf =
  (org: { owner: ORPCContext; slug: string }): PageOf =>
  (page) =>
    call(invitation.listOfOrg, { orgSlug: org.slug, ...page }, { context: org.owner })

const invitationsTo =
  (context: ORPCContext): PageOf =>
  (page) =>
    call(invitation.listMine, page, { context })

const personalOf =
  (context: ORPCContext, section: 'upcoming' | 'collection' | 'otherPast'): PageOf =>
  async (page) => {
    const { items, nextCursor } = await call(event.listPersonal, { section, ...page }, { context })
    return { items: items.map(({ shortCode }) => ({ id: shortCode })), nextCursor }
  }

function invite({ owner, orgId }: { owner: ORPCContext; orgId: string }, email: string) {
  return owner.getAuth().api.createInvitation({
    // The plugin's types only know its default roles (admin, member, owner).
    body: { email, role: 'staff' as 'admin', organizationId: orgId },
    headers: owner.headers,
  })
}

/** A Person registered for three Events, and the ids of those. */
async function withPersonalEvents() {
  const context = await signedInPerson('Ada')
  const orgs = [
    await orgWithPublishedEvent(),
    await orgWithPublishedEvent(),
    await orgWithPublishedEvent(),
  ]
  for (const org of orgs) await register(context, org.code)
  return { context, orgs }
}

describe('Load more, once the last row shown is gone', () => {
  it.each([
    ['promo codes', withPromoCodes],
    ['Members', withMembers],
    ['offered Speakers', withSpeakers],
  ])('brings the %s that followed it', async (_, arrange) => {
    const { read, remove } = await arrange()
    const all = idsOf(await read({}))
    const first = await read({ limit: 2 })

    await remove(all[1] ?? '')

    expect(all).toHaveLength(3)
    expect(idsOf(await read({ cursor: first.nextCursor ?? '' }))).toEqual(all.slice(2))
  })

  it("brings the rest of a Person's own Events when the last one shown left its section", async () => {
    const { context, orgs } = await withPersonalEvents()
    for (const { owner, id } of orgs) await moveEvent(owner, id, past)
    const read = personalOf(context, 'collection')
    const all = idsOf(await read({}))
    const first = await read({ limit: 2 })
    const last = orgs.find(({ code }) => code === all[1])
    if (!last) throw new Error('No second Event')

    await moveEvent(last.owner, last.id, {
      startsAt: new Date('2099-01-01'),
      endsAt: new Date('2099-01-02'),
    })

    expect(all).toHaveLength(3)
    expect(idsOf(await read({ cursor: first.nextCursor ?? '' }))).toEqual(all.slice(2))
  })
})

/** Three rows on each list sorted by date, with the column it sorts by. */
const dated = {
  'promo codes': async () => {
    const { org, read } = await withPromoCodes()
    return { db: org.owner.getDb(), read, column: schema.promoCode.createdAt, latestFirst: true }
  },
  Members: async () => {
    const { org, read } = await withMembers()
    return { db: org.owner.getDb(), read, column: schema.member.createdAt, latestFirst: false }
  },
  "an Org's Events": async () => {
    const org = await orgWithEvent(summit)
    for (let i = 0; i < 2; i++) {
      await call(event.create, { orgSlug: org.slug, event: summit }, { context: org.owner })
    }
    return {
      db: org.owner.getDb(),
      read: eventsOf(org),
      column: schema.event.startsAt,
      latestFirst: true,
    }
  },
  attendees: async () => {
    const org = await orgWithPublishedEvent()
    for (const name of ['Ada', 'Bob', 'Cas']) await register(await signedInPerson(name), org.code)
    return {
      db: org.owner.getDb(),
      read: attendeesOf(org),
      column: schema.registration.createdAt,
      latestFirst: true,
    }
  },
  "an Org's invitations": async () => {
    const org = await ownedOrg()
    for (let i = 0; i < 3; i++) await invite(org, newSignUp().email)
    return {
      db: org.owner.getDb(),
      read: invitationsOf(org),
      column: schema.invitation.createdAt,
      latestFirst: true,
    }
  },
  "a Person's invitations": async () => {
    const context = await signedInPerson('Ada')
    const email = await emailOf(context)
    for (let i = 0; i < 3; i++) await invite(await ownedOrg(), email)
    return {
      db: context.getDb(),
      read: invitationsTo(context),
      column: schema.invitation.createdAt,
      latestFirst: true,
    }
  },
  "a Person's upcoming Events": async () => {
    const { context } = await withPersonalEvents()
    return {
      db: context.getDb(),
      read: personalOf(context, 'upcoming'),
      key: schema.event.shortCode,
      column: schema.event.startsAt,
      latestFirst: false,
    }
  },
  "a Person's past Events": async () => {
    const { context, orgs } = await withPersonalEvents()
    for (const { owner, id } of orgs) await moveEvent(owner, id, past)
    return {
      db: context.getDb(),
      read: personalOf(context, 'collection'),
      key: schema.event.shortCode,
      column: schema.event.startsAt,
      latestFirst: true,
    }
  },
}

describe('Load more, a row at a time', () => {
  it.each(
    Object.entries(dated),
  )('shows each of %s once, in order, when their dates are equal or microseconds apart', async (_, arrange) => {
    const { db, read, column, latestFirst, ...rest } = await arrange()
    const key = 'key' in rest ? rest.key : sql.identifier('id')
    const setMicroseconds = async (id: string, microseconds: number) => {
      const at = `2020-05-20 10:00:00.123${microseconds}+00`
      await db.execute(
        sql`update ${column.table} set ${sql.identifier(column.name)} = ${at}::timestamptz where ${key} = ${id}`,
      )
    }

    for (const id of idsOf(await read({}))) await setMicroseconds(id, 456)
    const byId = idsOf(await read({}))
    expect(byId).toHaveLength(3)
    expect(await pagesOfOne(read)).toEqual(byId.map((id) => [id]))

    // Against the ids' order, so only the microseconds can put them right.
    const byDate = [...byId].reverse()
    for (const [place, id] of byDate.entries()) {
      await setMicroseconds(id, latestFirst ? 458 - place : 456 + place)
    }
    expect(await pagesOfOne(read)).toEqual(byDate.map((id) => [id]))
  })
})

describe("a cursor from another Org's list", () => {
  const lists: [string, () => Promise<PageOf>][] = [
    ['promo codes', async () => (await withPromoCodes()).read],
    ['Members', async () => (await withMembers()).read],
    ['offered Speakers', async () => (await withSpeakers()).read],
    ["an Org's Events", async () => (await dated["an Org's Events"]()).read],
    ['attendees', async () => (await dated.attendees()).read],
    ["an Org's invitations", async () => (await dated["an Org's invitations"]()).read],
  ]

  it.each(lists)('never shows its rows: %s', async (_, arrange) => {
    const [ours, theirs] = [await arrange(), await arrange()]
    const own = idsOf(await ours({}))
    const { nextCursor } = await theirs({ limit: 1 })
    if (!nextCursor) throw new Error('No next page')

    const { items } = await ours({ cursor: nextCursor })

    expect(own).toHaveLength(3)
    for (const { id } of items) expect(own).toContain(id)
  })
})

describe('a cursor that no list gave', () => {
  const date = '2020-05-20T10:00:00.123456Z'
  const anywhere: [string, string][] = [
    ['is blank', ''],
    ["isn't JSON", 'not json'],
    ["isn't a pair", JSON.stringify({ at: date, id: 'a' })],
    ['has no id', JSON.stringify([date])],
    ['has more than an id', JSON.stringify([date, 'a', 'b'])],
    ['has an id that is no text', JSON.stringify([date, 1])],
    ['has a sort value that is no text', JSON.stringify([1, 'a'])],
    ['has an id Postgres can’t read', JSON.stringify([date, 'a\0'])],
  ]
  const byDate: [string, string][] = [
    ['has no date', JSON.stringify(['Ada', 'a'])],
    ['has a day that never was', JSON.stringify(['2023-02-29T10:00:00.123456Z', 'a'])],
    ['has a year that never was', JSON.stringify(['0000-01-01T10:00:00.123456Z', 'a'])],
  ]

  it.each([
    ...anywhere,
    ...byDate,
  ])('is refused by a list sorted by date: %s', async (_, cursor) => {
    const read = membersOf(await ownedOrg())
    await expect(read({ cursor })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })

  it.each([
    ...anywhere,
    ['has a name Postgres can’t read', JSON.stringify(['Ada\0', 'a'])],
  ])('is refused by a list sorted by name: %s', async (_, cursor) => {
    const read = speakersOffered(await orgWithPublishedEvent())
    await expect(read({ cursor })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })
})
