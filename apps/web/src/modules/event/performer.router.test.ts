import { call } from '@orpc/server'
import type { PerformerKind } from '@venuta/core/rules'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, createTestAuth, ownedOrg, refusals, testContext } from '#/testing/auth'
import {
  cancelEvent,
  moveEvent,
  orgWithPublishedEvent,
  past,
  publish,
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

const ada = {
  kind: 'instructor' as const,
  name: 'Ada Lovelace',
  headline: 'Mathematician',
  company: 'Analytical Engines',
  bio: 'Wrote the first program.',
}

function list(context: ORPCContext, org: Org) {
  return call(event.performers, { orgSlug: org.slug, code: org.code }, { context })
}

function add(context: ORPCContext, org: Org, fields: PerformerFields = ada) {
  const performer = { kind: 'speaker' as const, ...fields }
  return call(event.addPerformer, { orgSlug: org.slug, code: org.code, performer }, { context })
}

function update(
  context: ORPCContext,
  org: Org,
  { id, version }: { id: string; version: number },
  fields: PerformerFields,
) {
  const performer = { kind: 'speaker' as const, ...fields }
  return call(
    event.updatePerformer,
    { orgSlug: org.slug, code: org.code, performerId: id, version, performer },
    { context },
  )
}

function remove(context: ORPCContext, org: Org, { id, version }: { id: string; version: number }) {
  return call(
    event.removePerformer,
    { orgSlug: org.slug, code: org.code, performerId: id, version },
    { context },
  )
}

function reorder(context: ORPCContext, org: Org, performerIds: string[]) {
  return call(
    event.reorderPerformers,
    { orgSlug: org.slug, code: org.code, performerIds },
    { context },
  )
}

async function publicPerformers(org: Org) {
  const page = await call(
    event.getPublished,
    { code: org.code },
    { context: testContext(createTestAuth()) },
  )
  return page.event.performers
}

async function withAda({ draft = false } = {}) {
  const org = await orgWithPublishedEvent({}, { draft })
  return { org, added: await add(org.owner, org) }
}

async function withThree({ draft = false } = {}) {
  const { org, added } = await withAda({ draft })
  const grace = await add(org.owner, org, { name: 'Grace Hopper' })
  const hedy = await add(org.owner, org, { name: 'Hedy Lamarr' })
  return { org, ada: added, grace, hedy }
}

/** What each of the four changes was refused with; false for one that landed. */
async function changesRefusedWith(
  context: ORPCContext,
  org: Org,
  performer: { id: string; version: number },
) {
  const results = await Promise.allSettled([
    add(context, org, { name: 'Taken' }),
    update(context, org, performer, { name: 'Taken' }),
    remove(context, org, performer),
    reorder(context, org, [performer.id, 'since-removed']),
  ])
  return results.map((result) => result.status === 'rejected' && result.reason.code)
}

describe('event.performers', () => {
  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const { org, added } = await withAda()

    const listed = list(await contextOf(caller, org), org)

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else await expect(listed).resolves.toEqual([added])
  })

  it('is empty for an Event without Performers', async () => {
    const org = await orgWithPublishedEvent()

    expect(await list(org.owner, org)).toEqual([])
  })
})

describe('event.addPerformer', () => {
  it('adds one with only a name to the end of the list', async () => {
    const { org, added } = await withAda()

    const grace = await add(org.owner, org, { name: '  Grace Hopper ' })

    expect(grace).toEqual({
      id: expect.any(String),
      kind: 'speaker',
      name: 'Grace Hopper',
      headline: '',
      company: '',
      bio: '',
      photoUrl: null,
      version: 0,
    })
    expect(await list(org.owner, org)).toEqual([added, grace])
  })

  it('still adds to the end after one in the middle was removed', async () => {
    const { org, added } = await withAda()
    await add(org.owner, org, { name: 'Grace' })
    await add(org.owner, org, { name: 'Hedy' })
    await remove(org.owner, org, added)

    await add(org.owner, org, { name: 'Ada again' })

    expect((await list(org.owner, org)).map(({ name }) => name)).toEqual([
      'Grace',
      'Hedy',
      'Ada again',
    ])
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()

    const added = add(await contextOf(caller, org), org)

    if (refusal) await expect(added).rejects.toMatchObject({ code: refusal })
    else await expect(added).resolves.toMatchObject(ada)
    expect(await list(org.owner, org)).toHaveLength(refusal ? 0 : 1)
  })
})

describe('event.updatePerformer', () => {
  it.each(refusals('FORBIDDEN'))('as %s, every field: refused with %s', async (caller, refusal) => {
    const { org, added } = await withAda()
    const changed = {
      kind: 'host' as const,
      name: 'Ada King',
      headline: 'Countess',
      company: '',
      bio: 'Notes on G.',
    }

    const updated = update(await contextOf(caller, org), org, added, changed)

    if (refusal) await expect(updated).rejects.toMatchObject({ code: refusal })
    else await expect(updated).resolves.toEqual({ ...added, ...changed, version: 1 })
    expect(await list(org.owner, org)).toMatchObject([refusal ? ada : changed])
  })
})

describe('event.removePerformer', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const { org, added } = await withAda()

    const removed = remove(await contextOf(caller, org), org, added)

    if (refusal) await expect(removed).rejects.toMatchObject({ code: refusal })
    else await expect(removed).resolves.toBeUndefined()
    expect(await list(org.owner, org)).toHaveLength(refusal ? 1 : 0)
  })
})

describe('event.reorderPerformers', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const { org, ada, grace, hedy } = await withThree()

    const reordered = reorder(await contextOf(caller, org), org, [hedy.id, ada.id, grace.id])

    if (refusal) await expect(reordered).rejects.toMatchObject({ code: refusal })
    else await expect(reordered).resolves.toBeUndefined()
    // Whole rows, so each Performer's version is as it was.
    expect(await list(org.owner, org)).toEqual(refusal ? [ada, grace, hedy] : [hedy, ada, grace])
  })

  it.each<[string, (ids: string[]) => string[]]>([
    ['misses one added since', (ids) => ids.slice(1)],
    ['has one removed since', (ids) => [...ids, 'since-removed']],
    ['has one removed and misses one added since', (ids) => ['since-removed', ...ids.slice(1)]],
    ['repeats one', ([first = '', second = '']) => [first, second, second]],
  ])('refuses an order that %s with PERFORMERS_CHANGED', async (_, outdated) => {
    const { org, ada, grace, hedy } = await withThree()

    const reordered = reorder(org.owner, org, outdated([hedy.id, grace.id, ada.id]))

    await expect(reordered).rejects.toMatchObject({ code: 'PERFORMERS_CHANGED', defined: true })
    expect(await list(org.owner, org)).toEqual([ada, grace, hedy])
  })

  it('still adds to the end afterwards', async () => {
    const { org, ada, grace, hedy } = await withThree()
    await reorder(org.owner, org, [hedy.id, grace.id, ada.id])

    const last = await add(org.owner, org, { name: 'Katherine Johnson' })

    expect(await list(org.owner, org)).toEqual([hedy, grace, ada, last])
  })
})

describe('a change that is refused', () => {
  it('leaves a Performer who changed since it was loaded, with PERFORMER_CONFLICT', async () => {
    const { org, added } = await withAda()
    const latest = await update(org.owner, org, added, { ...ada, name: 'First save' })

    const refused = { code: 'PERFORMER_CONFLICT', defined: true }
    await expect(
      update(org.owner, org, added, { ...ada, name: 'Second save' }),
    ).rejects.toMatchObject(refused)
    await expect(remove(org.owner, org, added)).rejects.toMatchObject(refused)
    expect(await list(org.owner, org)).toEqual([latest])
  })

  it('names Cancelled before ended, and either before an outdated Performer', async () => {
    const { org, added } = await withAda()
    const outdated = { ...added, version: added.version + 1 }

    await moveEvent(org.owner, org.id, past)
    expect(await changesRefusedWith(org.owner, org, outdated)).toEqual(Array(4).fill('EVENT_ENDED'))

    // Only an Event that hasn't started can be cancelled.
    await moveEvent(org.owner, org.id, {
      startsAt: new Date('2099-05-20T06:00:00Z'),
      endsAt: new Date('2099-05-20T14:00:00Z'),
    })
    await cancelEvent(org.owner, org, await versionOf(org))
    await moveEvent(org.owner, org.id, past)
    expect(await changesRefusedWith(org.owner, org, outdated)).toEqual(
      Array(4).fill('EVENT_CANCELLED'),
    )
    expect(await list(org.owner, org)).toEqual([added])
  })

  it("answers another Org's owner as if the Event weren't there", async () => {
    const { org, added } = await withAda()
    const other = await ownedOrg()
    const asOther = { ...org, slug: other.slug }

    await expect(list(other.owner, asOther)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await changesRefusedWith(other.owner, asOther, added)).toEqual(
      Array(4).fill('NOT_FOUND'),
    )
    expect(await list(org.owner, org)).toEqual([added])
  })

  it("can't reach another Org's Performer through its own Event", async () => {
    const { org, added } = await withAda()
    const mine = await orgWithPublishedEvent()

    expect(await changesRefusedWith(mine.owner, mine, added)).toEqual([
      false,
      'NOT_FOUND',
      'NOT_FOUND',
      'PERFORMERS_CHANGED',
    ])
    expect(await list(org.owner, org)).toEqual([added])
  })
})

it("changing Performers doesn't make an open Details form stale", async () => {
  const org = await orgWithPublishedEvent()
  const opened = await versionOf(org)
  const added = await add(org.owner, org)
  const grace = await add(org.owner, org, { name: 'Grace Hopper' })
  await reorder(org.owner, org, [grace.id, added.id])
  await remove(org.owner, org, await update(org.owner, org, added, { name: 'Ada King' }))

  const saved = call(
    event.update,
    {
      orgSlug: org.slug,
      code: org.code,
      version: opened,
      event: { ...summit, title: 'Tech Summit 2099' },
    },
    { context: org.owner },
  )

  await expect(saved).resolves.toMatchObject({ title: 'Tech Summit 2099' })
})

describe('the public page', () => {
  it('shows the Performers in list order as soon as they are added, without their bio', async () => {
    const { org, added } = await withAda()
    const grace = await add(org.owner, org, { name: 'Grace Hopper' })
    const { kind, name, headline, company } = ada

    expect(await publicPerformers(org)).toEqual([
      { id: added.id, kind, name, headline, company, photoUrl: null },
      {
        id: grace.id,
        kind: 'speaker',
        name: 'Grace Hopper',
        headline: '',
        company: '',
        photoUrl: null,
      },
    ])
  })

  it("is previewed with a Draft's Performers in their new order, which nobody else sees yet", async () => {
    const { org, ada, grace, hedy } = await withThree({ draft: true })
    await reorder(org.owner, org, [hedy.id, ada.id, grace.id])
    await expect(publicPerformers(org)).rejects.toMatchObject({ code: 'NOT_FOUND' })

    const preview = await call(
      event.preview,
      { orgSlug: org.slug, code: org.code },
      { context: org.owner },
    )
    await publish(org.owner, org.slug, org.current)

    expect(preview.event.performers).toMatchObject([
      { name: 'Hedy Lamarr' },
      { name: 'Ada Lovelace' },
      { name: 'Grace Hopper' },
    ])
    expect(await publicPerformers(org)).toEqual(preview.event.performers)
  })
})
