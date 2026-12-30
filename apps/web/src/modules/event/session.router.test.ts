import { call } from '@orpc/server'
import { sessionDate } from '@venuta/core'
import type { SessionInput } from '@venuta/core/rules'
import { describe, expect, it } from 'vitest'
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
  moveEvent,
  orgWithPublishedEvent,
  past,
  register,
  showAgenda,
  summit,
  versionOf,
} from '#/testing/event'
import { event } from './event.router'

type Org = Awaited<ReturnType<typeof orgWithPublishedEvent>>
type SessionFields = typeof lunch & Partial<SessionInput>

const keynote = {
  title: 'Keynote',
  description: 'Opens the Event.',
  day: 1,
  startsAt: '09:00',
  endsAt: '10:00',
  room: 'Hall A',
}
const lunch = { title: 'Lunch', day: 1, startsAt: '12:30', endsAt: '13:30' }

function list(context: ORPCContext, org: Org) {
  return call(event.sessions, { orgSlug: org.slug, code: org.code }, { context })
}

function add(context: ORPCContext, org: Org, session: SessionFields) {
  return call(event.addSession, { orgSlug: org.slug, code: org.code, session }, { context })
}

function update(
  context: ORPCContext,
  org: Org,
  { id, version }: { id: string; version: number },
  session: SessionFields,
) {
  return call(
    event.updateSession,
    { orgSlug: org.slug, code: org.code, sessionId: id, version, session },
    { context },
  )
}

function remove(context: ORPCContext, org: Org, { id, version }: { id: string; version: number }) {
  return call(
    event.deleteSession,
    { orgSlug: org.slug, code: org.code, sessionId: id, version },
    { context },
  )
}

function addPerformer(org: Org, name: string) {
  return call(
    event.addPerformer,
    { orgSlug: org.slug, code: org.code, performer: { kind: 'speaker', name } },
    { context: org.owner },
  )
}

function removePerformer(org: Org, { id, version }: { id: string; version: number }) {
  return call(
    event.removePerformer,
    { orgSlug: org.slug, code: org.code, performerId: id, version },
    { context: org.owner },
  )
}

/** An Org whose Event has the Performers Ada and Grace, and a keynote by Ada. */
async function withKeynote({ draft = false } = {}) {
  const org = await orgWithPublishedEvent({}, { draft })
  const ada = await addPerformer(org, 'Ada')
  const grace = await addPerformer(org, 'Grace')
  const added = await add(org.owner, org, { ...keynote, performerIds: [ada.id] })
  return { org, ada, grace, added }
}

/** What each of the three changes was refused with; false for one that landed. */
async function changesRefusedWith(
  context: ORPCContext,
  org: Org,
  session: { id: string; version: number },
  performerIds: string[] = [],
) {
  const taken = { ...lunch, title: 'Taken', performerIds }
  const results = await Promise.allSettled([
    add(context, org, taken),
    update(context, org, session, taken),
    remove(context, org, session),
  ])
  return results.map((result) => result.status === 'rejected' && result.reason.code)
}

describe('event.sessions', () => {
  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const { org, added } = await withKeynote()

    const listed = list(await contextOf(caller, org), org)

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else await expect(listed).resolves.toEqual([added])
  })

  it('is in agenda order, and empty for an Event without Sessions', async () => {
    const org = await orgWithPublishedEvent()
    expect(await list(org.owner, org)).toEqual([])

    await add(org.owner, org, { ...lunch, title: 'Breakfast', day: 2, startsAt: '08:00' })
    await add(org.owner, org, lunch)
    await add(org.owner, org, { ...lunch, title: 'Dinner', day: 0 })
    await add(org.owner, org, keynote)

    const titles = (await list(org.owner, org)).map(({ title }) => title)
    expect(titles).toEqual(['Dinner', 'Keynote', 'Lunch', 'Breakfast'])
  })
})

describe('event.addSession', () => {
  it('adds one with only a title, day and times, past midnight too', async () => {
    const org = await orgWithPublishedEvent()

    const party = await add(org.owner, org, {
      title: '  Party ',
      day: 1,
      startsAt: '22:00',
      endsAt: '01:00',
    })

    expect(party).toEqual({
      id: expect.any(String),
      title: 'Party',
      description: '',
      day: 1,
      startsAt: '22:00',
      endsAt: '01:00',
      room: '',
      entry: 'chosen',
      places: null,
      chosenCount: 0,
      checkedInCount: 0,
      performers: [],
      version: 0,
    })
    expect(await list(org.owner, org)).toEqual([party])
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()

    const added = add(await contextOf(caller, org), org, keynote)

    if (refusal) await expect(added).rejects.toMatchObject({ code: refusal })
    else await expect(added).resolves.toMatchObject(keynote)
    expect(await list(org.owner, org)).toHaveLength(refusal ? 0 : 1)
  })
})

describe('event.updateSession', () => {
  it.each(
    refusals('FORBIDDEN'),
  )('as %s, every field and the Performers: refused with %s', async (caller, refusal) => {
    const { org, ada, grace, added } = await withKeynote()
    const changed = {
      title: 'Panel',
      description: '',
      day: 2,
      startsAt: '14:00',
      endsAt: '15:30',
      room: 'Hall B',
      entry: 'chosen' as const,
      places: 24,
    }

    const updated = update(await contextOf(caller, org), org, added, {
      ...changed,
      performerIds: [grace.id, ada.id],
    })

    if (refusal) await expect(updated).rejects.toMatchObject({ code: refusal })
    else {
      await expect(updated).resolves.toEqual({
        id: added.id,
        ...changed,
        chosenCount: 0,
        checkedInCount: 0,
        performers: [
          { id: grace.id, name: 'Grace' },
          { id: ada.id, name: 'Ada' },
        ],
        version: 1,
      })
    }
    expect(await list(org.owner, org)).toEqual([refusal ? added : await updated])
  })

  it('outdates other copies even when only the Performers change', async () => {
    const { org, added } = await withKeynote()

    const latest = await update(org.owner, org, added, keynote)

    expect(latest).toMatchObject({ performers: [], version: 1 })
    await expect(update(org.owner, org, added, keynote)).rejects.toMatchObject({
      code: 'SESSION_CONFLICT',
    })
  })
})

describe('event.deleteSession', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const { org, added } = await withKeynote()

    const removed = remove(await contextOf(caller, org), org, added)

    if (refusal) await expect(removed).rejects.toMatchObject({ code: refusal })
    else await expect(removed).resolves.toBeUndefined()
    expect(await list(org.owner, org)).toHaveLength(refusal ? 1 : 0)
  })
})

describe('a change that is refused', () => {
  it('leaves a Session that changed since it was loaded, with SESSION_CONFLICT', async () => {
    const { org, ada, added } = await withKeynote()
    const latest = await update(org.owner, org, added, { ...keynote, title: 'First save' })
    await removePerformer(org, ada)

    const refused = { code: 'SESSION_CONFLICT', defined: true }
    await expect(
      update(org.owner, org, added, { ...keynote, performerIds: [ada.id] }),
    ).rejects.toMatchObject(refused)
    await expect(remove(org.owner, org, added)).rejects.toMatchObject(refused)
    expect(await list(org.owner, org)).toEqual([latest])
  })

  it('names Cancelled before ended, and either before an outdated Session', async () => {
    const { org, added } = await withKeynote()
    const outdated = { ...added, version: added.version + 1 }

    await moveEvent(org.owner, org.id, past)
    expect(await changesRefusedWith(org.owner, org, outdated, ['gone'])).toEqual(
      Array(3).fill('EVENT_ENDED'),
    )

    // Only an Event that hasn't started can be cancelled.
    await moveEvent(org.owner, org.id, {
      startsAt: new Date('2099-05-20T06:00:00Z'),
      endsAt: new Date('2099-05-20T14:00:00Z'),
    })
    await cancelEvent(org.owner, org, await versionOf(org))
    await moveEvent(org.owner, org.id, past)
    expect(await changesRefusedWith(org.owner, org, outdated, ['gone'])).toEqual(
      Array(3).fill('EVENT_CANCELLED'),
    )
    expect(await list(org.owner, org)).toEqual([added])
  })

  it.each([
    [
      'removed from the Event',
      async (org: Org) => {
        const removed = await addPerformer(org, 'Hedy')
        await removePerformer(org, removed)
        return removed.id
      },
    ],
    [
      "on another Org's Event",
      async () => {
        const other = await orgWithPublishedEvent()
        return (await addPerformer(other, 'Hedy')).id
      },
    ],
  ])('saves nothing when one of its Performers was %s', async (_, performerElsewhere) => {
    const { org, ada, added } = await withKeynote()
    const performerIds = [ada.id, await performerElsewhere(org)]

    const refused = { code: 'PERFORMER_NOT_ON_EVENT', defined: true }
    await expect(add(org.owner, org, { ...lunch, performerIds })).rejects.toMatchObject(refused)
    await expect(update(org.owner, org, added, { ...lunch, performerIds })).rejects.toMatchObject(
      refused,
    )
    expect(await list(org.owner, org)).toEqual([added])
  })

  it("saves nothing with a Performer of the same Org's other Event", async () => {
    const { org, added } = await withKeynote()
    const other = await call(
      event.create,
      { orgSlug: org.slug, event: { ...summit, title: 'Other' } },
      { context: org.owner },
    )
    const performer = await addPerformer({ ...org, code: other.shortCode }, 'Hedy')

    await expect(
      update(org.owner, org, added, { ...keynote, performerIds: [performer.id] }),
    ).rejects.toMatchObject({ code: 'PERFORMER_NOT_ON_EVENT' })
    expect(await list(org.owner, org)).toEqual([added])
  })

  it("answers another Org's owner as if the Event weren't there", async () => {
    const { org, added } = await withKeynote()
    const other = await ownedOrg()
    const asOther = { ...org, slug: other.slug }

    await expect(list(other.owner, asOther)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await changesRefusedWith(other.owner, asOther, added)).toEqual(
      Array(3).fill('NOT_FOUND'),
    )
    expect(await list(org.owner, org)).toEqual([added])
  })

  it("can't reach another Org's Session through its own Event", async () => {
    const { org, added } = await withKeynote()
    const mine = await orgWithPublishedEvent()

    expect(await changesRefusedWith(mine.owner, mine, added)).toEqual([
      false,
      'NOT_FOUND',
      'NOT_FOUND',
    ])
    expect(await list(org.owner, org)).toEqual([added])
  })
})

it('removing a Performer from the Event keeps their Sessions, without them', async () => {
  const { org, ada, added } = await withKeynote()

  await removePerformer(org, ada)

  expect(await list(org.owner, org)).toEqual([{ ...added, performers: [] }])
})

describe("changing the Event's times", () => {
  /** Saves the Event's Details with `change`, from a form opened before the agenda was built. */
  async function saveDetails(change: Partial<typeof summit>) {
    const org = await orgWithPublishedEvent()
    const opened = await versionOf(org)
    await add(org.owner, org, { ...lunch, title: 'Dinner', day: 0 })
    await add(org.owner, org, keynote)
    await add(org.owner, org, { ...lunch, title: 'Workshop', day: 3 })
    const before = await list(org.owner, org)
    const saved = await call(
      event.update,
      {
        orgSlug: org.slug,
        code: org.code,
        version: opened,
        event: { ...summit, ...change },
      },
      { context: org.owner },
    )
    const after = await list(org.owner, org)
    return { before, after, dates: after.map(({ day }) => sessionDate(saved, day)) }
  }

  it('moves every Session with its start date', async () => {
    const { dates } = await saveDetails({
      startsAt: '2099-06-01T09:00',
      endsAt: '2099-06-01T17:00',
    })

    expect(dates).toEqual(['2099-05-31', '2099-06-01', '2099-06-03'])
  })

  it.each([
    ['start time', { startsAt: '2099-05-20T00:15' }],
    ['end', { endsAt: '2099-05-22T23:00' }],
    ['time zone', { timeZone: 'Pacific/Auckland' }],
  ])('leaves every Session as it was when its %s changes', async (_, change) => {
    const { before, after, dates } = await saveDetails(change)

    expect(after).toEqual(before)
    expect(dates).toEqual(['2099-05-19', '2099-05-20', '2099-05-22'])
  })
})

function setShown(context: ORPCContext, org: Org, shown: boolean, version: number) {
  return call(
    event.setAgendaShown,
    { orgSlug: org.slug, code: org.code, version, shown },
    { context },
  )
}

const visitor = () => testContext(createTestAuth())

describe('event.setAgendaShown', () => {
  it.each(
    [true, false].flatMap((draft) =>
      refusals('FORBIDDEN').map(([caller, refusal]) => ({ draft, caller, refusal })),
    ),
  )('as $caller, draft $draft: refused with $refusal', async ({ draft, caller, refusal }) => {
    const org = await orgWithPublishedEvent({}, { draft })
    const context = await contextOf(caller, org)
    const opened = await versionOf(org)

    if (refusal) {
      const refused = { code: refusal }
      await expect(setShown(context, org, true, opened)).rejects.toMatchObject(refused)
      const { version } = await showAgenda(org)
      await expect(setShown(context, org, false, version)).rejects.toMatchObject(refused)
      return
    }
    const shown = await setShown(context, org, true, opened)
    expect(shown.agendaPublishedAt).toBeInstanceOf(Date)
    const hidden = await setShown(context, org, false, shown.version)
    expect(hidden.agendaPublishedAt).toBeNull()
  })

  it("answers another Org's owner as if the Event weren't there", async () => {
    const org = await orgWithPublishedEvent()
    const other = await ownedOrg()

    await expect(
      setShown(other.owner, { ...org, slug: other.slug }, true, await versionOf(org)),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('returns the version that saves the Details next, and outdates the one before', async () => {
    const org = await orgWithPublishedEvent()
    const opened = await versionOf(org)

    const { version } = await setShown(org.owner, org, true, opened)

    const save = (from: number) =>
      call(
        event.update,
        { orgSlug: org.slug, code: org.code, version: from, event: summit },
        { context: org.owner },
      )
    await expect(save(opened)).rejects.toMatchObject({ code: 'EVENT_CONFLICT' })
    await expect(save(version)).resolves.toMatchObject({ agendaPublishedAt: expect.any(Date) })
  })

  it('is refused as Cancelled before ended, and either before an outdated Event', async () => {
    const org = await orgWithPublishedEvent()
    const opened = await versionOf(org)
    await showAgenda(org)
    const refusedWith = (code: string) =>
      expect(setShown(org.owner, org, false, opened)).rejects.toMatchObject({ code, defined: true })

    await refusedWith('EVENT_CONFLICT')

    await moveEvent(org.owner, org.id, past)
    await refusedWith('EVENT_ENDED')

    // Only an Event that hasn't started can be cancelled.
    await moveEvent(org.owner, org.id, {
      startsAt: new Date('2099-05-20T06:00:00Z'),
      endsAt: new Date('2099-05-20T14:00:00Z'),
    })
    await cancelEvent(org.owner, org, await versionOf(org))
    await moveEvent(org.owner, org.id, past)
    await refusedWith('EVENT_CANCELLED')
  })
})

describe('the agenda visitors read', () => {
  const page = (context: ORPCContext, org: Org) =>
    call(event.getPublished, { code: org.code }, { context })
  const performerPage = (context: ORPCContext, org: Org, performer: { id: string }) =>
    call(event.getPublishedPerformer, { code: org.code, performerId: performer.id }, { context })
  const preview = (org: Org) =>
    call(event.preview, { orgSlug: org.slug, code: org.code }, { context: org.owner })

  it('is in no public read while hidden, before it is shown and after', async () => {
    const { org, ada } = await withKeynote()
    const registered = await signedInPerson('Rae')
    await register(registered, org.code)

    const expectNone = async () => {
      for (const context of [visitor(), registered, org.owner]) {
        const reads = [await page(context, org), await performerPage(context, org, ada)]
        for (const read of reads) expect(JSON.stringify(read)).not.toMatch(/Keynote|Hall A/)
      }
    }
    await expectNone()
    await showAgenda(org)
    expect((await page(visitor(), org)).event.sessions).toHaveLength(1)
    await showAgenda(org, false)
    await expectNone()
  })

  it('lists the Sessions in agenda order while shown, each with its Performers', async () => {
    const { org, ada, grace, added } = await withKeynote()
    await add(org.owner, org, { ...lunch, title: 'Breakfast', day: 2, startsAt: '08:00' })
    await add(org.owner, org, { ...keynote, title: 'Awards', performerIds: [grace.id, ada.id] })
    await add(org.owner, org, { ...lunch, title: 'Dinner', day: 0 })
    await showAgenda(org)

    const { sessions } = (await page(visitor(), org)).event

    expect(sessions.map(({ title }) => title)).toEqual(['Dinner', 'Awards', 'Keynote', 'Breakfast'])
    expect(sessions[1]?.performers.map(({ name }) => name)).toEqual(['Grace', 'Ada'])
    expect(sessions[2]).toEqual({
      id: added.id,
      ...keynote,
      performers: [{ id: ada.id, name: 'Ada' }],
    })
  })

  it("has only a Performer's own Sessions on their page, in agenda order", async () => {
    const { org, ada, grace } = await withKeynote()
    await add(org.owner, org, {
      ...lunch,
      title: 'Dinner',
      day: 0,
      performerIds: [grace.id, ada.id],
    })
    await add(org.owner, org, { ...lunch, performerIds: [grace.id] })
    await showAgenda(org)

    const titlesOf = async (performer: { id: string }) =>
      (await performerPage(visitor(), org, performer)).sessions.map(({ title }) => title)

    expect(await titlesOf(ada)).toEqual(['Dinner', 'Keynote'])
    expect(await titlesOf(grace)).toEqual(['Dinner', 'Lunch'])
  })

  it('never has the Sessions of another Event that is shown, or shows its own because of one', async () => {
    const shown = await withKeynote()
    await showAgenda(shown.org)
    const hidden = await withKeynote()

    expect((await page(visitor(), hidden.org)).event.sessions).toEqual([])
    const { sessions } = (await page(visitor(), shown.org)).event
    expect(sessions.map(({ id }) => id)).toEqual([shown.added.id])
  })

  it('stays shown once the Event has ended or is Cancelled', async () => {
    const ended = (await withKeynote()).org
    await showAgenda(ended)
    await moveEvent(ended.owner, ended.id, past)
    const cancelled = (await withKeynote()).org
    await showAgenda(cancelled)
    await cancelEvent(cancelled.owner, cancelled, await versionOf(cancelled))

    for (const org of [ended, cancelled]) {
      expect((await page(visitor(), org)).event.sessions).toHaveLength(1)
    }
  })

  it('is in the Draft preview only while shown, and never public there', async () => {
    const { org } = await withKeynote({ draft: true })
    expect((await preview(org)).event.sessions).toEqual([])

    await showAgenda(org)

    expect((await preview(org)).event.sessions).toMatchObject([{ title: 'Keynote' }])
    await expect(page(visitor(), org)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
})
