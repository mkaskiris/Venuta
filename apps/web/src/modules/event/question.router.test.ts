import { call } from '@orpc/server'
import type { QuestionInput, QuestionPreset } from '@venuta/core'
import { schema } from '@venuta/db'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, onOwnConnection, ownedOrg, refusals, signedInPerson } from '#/testing/auth'
import {
  cancelEvent,
  cancelOwnTicket,
  moveEvent,
  orgWithPublishedEvent,
  past,
  register,
  storeAnswers,
  summit,
  versionOf,
} from '#/testing/event'
import { event } from './event.router'

type Org = Awaited<ReturnType<typeof orgWithPublishedEvent>>
type Versioned = { id: string; version: number }

const track = {
  label: 'Which track?',
  type: 'pick_one',
  required: true,
  choices: ['Design', 'Code'],
} satisfies QuestionInput
const nickname = {
  label: 'Name on the badge',
  type: 'short_text',
  required: false,
} satisfies QuestionInput

function list(context: ORPCContext, org: Org) {
  return call(event.questions, { orgSlug: org.slug, code: org.code }, { context })
}

function add(context: ORPCContext, org: Org, question: QuestionInput) {
  return call(event.addQuestion, { orgSlug: org.slug, code: org.code, question }, { context })
}

function addPreset(context: ORPCContext, org: Org, preset: QuestionPreset) {
  return call(event.addPresetQuestion, { orgSlug: org.slug, code: org.code, preset }, { context })
}

function remove(context: ORPCContext, org: Org, { id, version }: Versioned) {
  return call(
    event.removeQuestion,
    { orgSlug: org.slug, code: org.code, questionId: id, version },
    { context },
  )
}

/** What each of the three changes was refused with; false for one that landed. */
async function changesRefusedWith(context: ORPCContext, org: Org, question: Versioned) {
  const results = await Promise.allSettled([
    addPreset(context, org, 'company'),
    add(context, org, nickname),
    remove(context, org, question),
  ])
  return results.map((result) => result.status === 'rejected' && result.reason.code)
}

/** The ticket of a newly registered Person, and their context. */
async function ticketOf(org: Org, name: string) {
  const person = await signedInPerson(name)
  await register(person, org.code)
  const { tickets } = await call(event.getTickets, { code: org.code }, { context: person })
  const [ticket] = tickets
  if (!ticket) throw new Error('No ticket')
  return { person, id: ticket.id }
}

describe('event.questions', () => {
  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const added = await add(org.owner, org, track)

    const listed = list(await contextOf(caller, org), org)

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else await expect(listed).resolves.toEqual([added])
  })

  it('counts each ticket that answered once, cancelled ones too', async () => {
    const org = await orgWithPublishedEvent()
    const dietary = await addPreset(org.owner, org, 'dietary')
    const company = await addPreset(org.owner, org, 'company')
    const [, vegetarian, vegan] = dietary.choices
    if (!vegetarian || !vegan) throw new Error('No choices')
    const ada = await ticketOf(org, 'Ada')
    const grace = await ticketOf(org, 'Grace')
    await storeAnswers(org, ada.id, [
      { questionId: dietary.id, choiceId: vegetarian.id },
      { questionId: dietary.id, choiceId: vegan.id },
      { questionId: company.id, text: 'Acme' },
    ])
    await storeAnswers(org, grace.id, [{ questionId: dietary.id, choiceId: vegan.id }])
    await cancelOwnTicket(grace.person, org.code)

    expect(await list(org.owner, org)).toEqual([
      { ...dietary, answeredCount: 2 },
      { ...company, answeredCount: 1 },
    ])
  })
})

describe('event.addPresetQuestion', () => {
  it('adds each ready-made question as it starts, in the order added', async () => {
    const org = await orgWithPublishedEvent()
    const stored = {
      id: expect.any(String),
      type: 'short_text',
      requiredSince: null,
      version: 0,
      choices: [],
      answeredCount: 0,
    }

    for (const preset of ['dietary', 'company', 'job_title', 'accessibility'] as const) {
      await addPreset(org.owner, org, preset)
    }

    expect(await list(org.owner, org)).toEqual([
      {
        ...stored,
        preset: 'dietary',
        label: 'Dietary needs',
        type: 'pick_several',
        choices: ['No dietary needs', 'Vegetarian', 'Vegan', 'Halal', 'Gluten-free'].map(
          (label) => ({ id: expect.any(String), label }),
        ),
      },
      { ...stored, preset: 'company', label: 'Company', requiredSince: expect.any(Date) },
      { ...stored, preset: 'job_title', label: 'Job title', requiredSince: expect.any(Date) },
      { ...stored, preset: 'accessibility', label: 'Accessibility needs' },
    ])
  })

  it('is refused while the Event has it, and adds it again once removed', async () => {
    const org = await orgWithPublishedEvent()
    const company = await addPreset(org.owner, org, 'company')

    await expect(addPreset(org.owner, org, 'company')).rejects.toMatchObject({
      code: 'QUESTION_ALREADY_ADDED',
      defined: true,
    })
    await remove(org.owner, org, company)
    const again = await addPreset(org.owner, org, 'company')

    expect(await list(org.owner, org)).toEqual([again])
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()

    const added = addPreset(await contextOf(caller, org), org, 'company')

    if (refusal) await expect(added).rejects.toMatchObject({ code: refusal })
    else await expect(added).resolves.toMatchObject({ label: 'Company' })
    expect(await list(org.owner, org)).toHaveLength(refusal ? 0 : 1)
  })
})

describe('event.addQuestion', () => {
  it.each([
    ['a short text', nickname, null, []],
    ['a pick one', track, expect.any(Date), ['Design', 'Code']],
    [
      'a pick several',
      { ...track, type: 'pick_several' as const, required: false },
      null,
      ['Design', 'Code'],
    ],
  ])('adds %s last', async (_, input, requiredSince, choices) => {
    const org = await orgWithPublishedEvent()
    const first = await addPreset(org.owner, org, 'accessibility')

    const added = await add(org.owner, org, input)

    expect(added).toEqual({
      id: expect.any(String),
      label: input.label,
      type: input.type,
      preset: null,
      requiredSince,
      version: 0,
      choices: choices.map((label) => ({ id: expect.any(String), label })),
      answeredCount: 0,
    })
    expect(await list(org.owner, org)).toEqual([first, added])
  })

  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()

    const added = add(await contextOf(caller, org), org, track)

    if (refusal) await expect(added).rejects.toMatchObject({ code: refusal })
    else await expect(added).resolves.toMatchObject({ label: track.label })
    expect(await list(org.owner, org)).toHaveLength(refusal ? 0 : 1)
  })

  it('refuses a question over the limits', async () => {
    const org = await orgWithPublishedEvent()

    await expect(add(org.owner, org, { ...track, choices: ['Only one'] })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    })
    expect(await list(org.owner, org)).toEqual([])
  })

  it('takes 20 questions, also when the last two come at once', async () => {
    const org = await orgWithPublishedEvent()
    for (let count = 0; count < 19; count++) await add(org.owner, org, nickname)

    const last = await Promise.allSettled([
      add(org.owner, org, nickname),
      addPreset(onOwnConnection(org.owner), org, 'company'),
    ])

    const refused = { reason: expect.objectContaining({ code: 'QUESTION_LIMIT', defined: true }) }
    expect(last.filter(({ status }) => status === 'rejected')).toMatchObject([refused])
    expect(await list(org.owner, org)).toHaveLength(20)
  })
})

describe('event.removeQuestion', () => {
  it.each(refusals('FORBIDDEN'))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const added = await add(org.owner, org, track)

    const removed = remove(await contextOf(caller, org), org, added)

    if (refusal) await expect(removed).rejects.toMatchObject({ code: refusal })
    else await expect(removed).resolves.toBeUndefined()
    expect(await list(org.owner, org)).toHaveLength(refusal ? 1 : 0)
  })

  it('deletes its choices and answers, and leaves the other questions theirs', async () => {
    const org = await orgWithPublishedEvent()
    const removed = await add(org.owner, org, track)
    const kept = await addPreset(org.owner, org, 'company')
    const [design] = removed.choices
    if (!design) throw new Error('No choice')
    const { id } = await ticketOf(org, 'Ada')
    await storeAnswers(org, id, [
      { questionId: removed.id, choiceId: design.id },
      { questionId: kept.id, text: 'Acme' },
    ])

    await remove(org.owner, org, removed)

    expect(await list(org.owner, org)).toEqual([{ ...kept, answeredCount: 1 }])
    const { registrationAnswer, registrationQuestionChoice } = schema
    const db = org.owner.getDb()
    const answers = await db
      .select({ text: registrationAnswer.text })
      .from(registrationAnswer)
      .where(eq(registrationAnswer.eventId, org.id))
    expect(answers).toEqual([{ text: 'Acme' }])
    const choices = await db
      .select()
      .from(registrationQuestionChoice)
      .where(eq(registrationQuestionChoice.eventId, org.id))
    expect(choices).toEqual([])
  })
})

describe('a change that is refused', () => {
  it('leaves a question at another version, with QUESTION_CONFLICT', async () => {
    const org = await orgWithPublishedEvent()
    const added = await add(org.owner, org, track)

    await expect(
      remove(org.owner, org, { ...added, version: added.version + 1 }),
    ).rejects.toMatchObject({ code: 'QUESTION_CONFLICT', defined: true })
    expect(await list(org.owner, org)).toEqual([added])
  })

  it('names Cancelled before ended, and either before an outdated or repeated question', async () => {
    const org = await orgWithPublishedEvent()
    const added = await addPreset(org.owner, org, 'company')
    const outdated = { ...added, version: added.version + 1 }

    await moveEvent(org.owner, org.id, past)
    expect(await changesRefusedWith(org.owner, org, outdated)).toEqual(Array(3).fill('EVENT_ENDED'))

    // Only an Event that hasn't started can be cancelled.
    await moveEvent(org.owner, org.id, {
      startsAt: new Date('2099-05-20T06:00:00Z'),
      endsAt: new Date('2099-05-20T14:00:00Z'),
    })
    await cancelEvent(org.owner, org, await versionOf(org))
    await moveEvent(org.owner, org.id, past)
    expect(await changesRefusedWith(org.owner, org, outdated)).toEqual(
      Array(3).fill('EVENT_CANCELLED'),
    )
    expect(await list(org.owner, org)).toEqual([added])
  })

  it("answers another Org's owner as if the Event weren't there", async () => {
    const org = await orgWithPublishedEvent()
    const added = await add(org.owner, org, track)
    const other = await ownedOrg()
    const asOther = { ...org, slug: other.slug }

    await expect(list(other.owner, asOther)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await changesRefusedWith(other.owner, asOther, added)).toEqual(
      Array(3).fill('NOT_FOUND'),
    )
    expect(await list(org.owner, org)).toEqual([added])
  })

  it("can't remove a question of another Org, or of the same Org's other Event, through its own", async () => {
    const org = await orgWithPublishedEvent()
    const added = await add(org.owner, org, track)
    const mine = await orgWithPublishedEvent()
    const sibling = await call(
      event.create,
      { orgSlug: org.slug, event: { ...summit, title: 'Other' } },
      { context: org.owner },
    )

    const refused = { code: 'NOT_FOUND' }
    await expect(remove(mine.owner, mine, added)).rejects.toMatchObject(refused)
    await expect(
      remove(org.owner, { ...org, code: sibling.shortCode }, added),
    ).rejects.toMatchObject(refused)
    expect(await list(org.owner, org)).toEqual([added])
  })
})

it("leaves the Event's version as it was", async () => {
  const org = await orgWithPublishedEvent()
  const before = await versionOf(org)

  await remove(org.owner, org, await addPreset(org.owner, org, 'dietary'))

  expect(await versionOf(org)).toBe(before)
})
