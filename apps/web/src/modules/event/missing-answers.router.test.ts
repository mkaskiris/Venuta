import { call } from '@orpc/server'
import { schema } from '@venuta/db'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, refusals, signedInPerson } from '#/testing/auth'
import {
  addPresetQuestion,
  addQuestion,
  buy,
  cancelOwnTicket,
  markCheckedIn,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  register,
  summit,
  wholeEvent,
} from '#/testing/event'
import { event } from './event.router'

type EventKey = { slug: string; code: string }
type Filter = {
  unanswered?: string
  search?: string
  attendance?: 'checked_in' | 'not_checked_in'
}

function counts(context: ORPCContext, { slug, code }: EventKey) {
  return call(event.answerCounts, { orgSlug: slug, code }, { context })
}

function firstPage(context: ORPCContext, { slug, code }: EventKey, filter: Filter) {
  return call(event.listRegistrations, { orgSlug: slug, code, ...filter }, { context })
}

/** Who the filter leaves, newest first, read a page of one at a time. */
async function namesLeft(context: ORPCContext, { slug, code }: EventKey, filter: Filter) {
  const names: (string | null)[] = []
  let cursor: string | undefined
  do {
    const page = await call(
      event.listRegistrations,
      { orgSlug: slug, code, ...filter, cursor, limit: 1 },
      { context },
    )
    names.push(...page.items.map(({ name }) => name))
    cursor = page.nextCursor ?? undefined
  } while (cursor)
  return names
}

/**
 * An Event that asks for diet, access and track. Ada is vegetarian and vegan and needs step-free
 * access, Grace is vegan, and Lin and Linus answered nothing. Alan, who picked halal, cancelled,
 * and Kay, who picked it too, hasn't paid yet.
 */
async function askedEvent() {
  const org = await orgWithPaidTicketType()
  const diet = await addPresetQuestion(org.owner, org, 'dietary')
  const access = await addPresetQuestion(org.owner, org, 'accessibility')
  const track = await addQuestion(org.owner, org, {
    label: 'Which track?',
    type: 'pick_one',
    required: false,
    choices: ['Design', 'Code'],
  })
  const picked = (...labels: string[]) => ({
    questionId: diet.id,
    choiceIds: diet.choices.filter(({ label }) => labels.includes(label)).map(({ id }) => id),
  })
  const registered = async (name: string, answers: Parameters<typeof register>[3] = {}) => {
    const person = await signedInPerson(name)
    await register(person, org.code, org.ticketTypeId, answers)
    return person
  }
  await registered('Ada', {
    answers: [picked('Vegetarian', 'Vegan'), { questionId: access.id, text: 'Step-free' }],
  })
  await registered('Grace', { answers: [picked('Vegan')] })
  await registered('Lin')
  await registered('Linus')
  await cancelOwnTicket(await registered('Alan', { answers: [picked('Halal')] }), org.code)
  await buy(await signedInPerson('Kay'), org, {
    tickets: [
      {
        ticketTypeId: org.paidTicketTypeId,
        admits: wholeEvent,
        quantity: 1,
        answers: [[picked('Halal')]],
      },
    ],
  })
  return { org, diet, access, track }
}

async function checkIn(org: { owner: ORPCContext; id: string }, name: string) {
  const { registration } = schema
  const [ticket] = await org.owner
    .getDb()
    .select({ id: registration.id })
    .from(registration)
    .where(and(eq(registration.eventId, org.id), eq(registration.attendeeName, name)))
  await markCheckedIn(org.owner, ticket?.id ?? '')
}

describe('event.answerCounts', () => {
  it('counts each active ticket once per question and once per choice, most picked first', async () => {
    const { org, diet, access, track } = await askedEvent()

    const { active, questions } = await counts(org.owner, org)

    expect(active).toBe(4)
    expect(
      questions.map(({ id, answered, choices }) => [
        id,
        answered,
        choices.map(({ label, count }) => `${label} ${count}`),
      ]),
    ).toEqual([
      [diet.id, 2, ['Vegan 2', 'Vegetarian 1', 'No dietary needs 0', 'Halal 0', 'Gluten-free 0']],
      [access.id, 1, []],
      [track.id, 0, ['Design 0', 'Code 0']],
    ])
  })

  it('counts nothing before anyone registers, or of a removed question', async () => {
    const org = await orgWithPublishedEvent()
    const access = await addPresetQuestion(org.owner, org, 'accessibility')
    expect(await counts(org.owner, org)).toEqual({
      active: 0,
      questions: [{ id: access.id, answered: 0, choices: [] }],
    })
    await register(org.owner, org.code, undefined, {
      answers: [{ questionId: access.id, text: 'Step-free' }],
    })

    await call(
      event.removeQuestion,
      { orgSlug: org.slug, code: org.code, questionId: access.id, version: access.version },
      { context: org.owner },
    )

    expect(await counts(org.owner, org)).toEqual({ active: 1, questions: [] })
  })

  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()

    const counted = counts(await contextOf(caller, org), org)

    if (refusal) await expect(counted).rejects.toMatchObject({ code: refusal })
    else await expect(counted).resolves.toEqual({ active: 0, questions: [] })
  })

  it("answers another Org's owner as if the Event weren't there", async () => {
    const org = await orgWithPublishedEvent()
    const other = await orgWithPublishedEvent()

    await expect(counts(other.owner, { slug: other.slug, code: org.code })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })
})

describe('event.listRegistrations without an answer to a question', () => {
  it('leaves only the active tickets without one across pages, with the search and attendance too', async () => {
    const { org, diet, access } = await askedEvent()
    await checkIn(org, 'Grace')
    await checkIn(org, 'Linus')
    const left = (filter: Filter) => namesLeft(org.owner, org, filter)

    expect(await left({ unanswered: diet.id })).toEqual(['Linus', 'Lin'])
    expect(await left({ unanswered: access.id })).toEqual(['Linus', 'Lin', 'Grace'])
    expect(await left({ unanswered: access.id, search: 'lin' })).toEqual(['Linus', 'Lin'])
    expect(await left({ unanswered: access.id, attendance: 'checked_in' })).toEqual([
      'Linus',
      'Grace',
    ])
    expect(
      await left({ unanswered: access.id, search: 'lin', attendance: 'not_checked_in' }),
    ).toEqual(['Lin'])
  })

  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const org = await orgWithPublishedEvent()
    const access = await addPresetQuestion(org.owner, org, 'accessibility')
    await register(org.owner, org.code)

    const listed = firstPage(await contextOf(caller, org), org, { unanswered: access.id })

    if (refusal) await expect(listed).rejects.toMatchObject({ code: refusal })
    else
      await expect(listed).resolves.toMatchObject({
        items: [{ status: 'active' }],
        question: { id: access.id, label: 'Accessibility needs' },
      })
  })

  it('shows everyone, and no question, for one removed, on another Event or in another Org', async () => {
    const org = await orgWithPublishedEvent()
    const removed = await addPresetQuestion(org.owner, org, 'accessibility')
    await call(
      event.removeQuestion,
      { orgSlug: org.slug, code: org.code, questionId: removed.id, version: removed.version },
      { context: org.owner },
    )
    const sibling = await call(
      event.create,
      { orgSlug: org.slug, event: { ...summit, title: 'Other' } },
      { context: org.owner },
    )
    const siblings = await addPresetQuestion(
      org.owner,
      { ...org, code: sibling.shortCode },
      'accessibility',
    )
    const other = await orgWithPublishedEvent()
    const others = await addPresetQuestion(other.owner, other, 'accessibility')
    await register(other.owner, other.code)
    await register(org.owner, org.code)
    await cancelOwnTicket(org.owner, org.code)

    for (const { id } of [removed, siblings, others]) {
      const { items, question } = await firstPage(org.owner, org, { unanswered: id })
      expect(items).toMatchObject([{ status: 'cancelled' }])
      expect(question).toBeUndefined()
    }
    const foreign = { slug: other.slug, code: org.code }
    expect(await firstPage(other.owner, foreign, { unanswered: others.id })).toEqual({
      items: [],
      nextCursor: null,
      needsRefundCount: 0,
    })
  })
})
