import { call } from '@orpc/server'
import type { OrderTickets, QuestionInput } from '@venuta/core'
import type { QuestionEdit, TicketAnswer } from '@venuta/core/rules'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { and, asc, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { contextOf, emailOf, refusals, signedInPerson } from '#/testing/auth'
import {
  addFreeTicketType,
  addPresetQuestion,
  addQuestion,
  buy,
  cancelOwnTicket,
  orgWithEvent,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  summit,
} from '#/testing/event'
import { profile } from '../identity/profile.router'
import { event } from './event.router'

type AskingOrg = Pick<PublishedOrg, 'owner' | 'slug' | 'code' | 'id'>

const track = {
  label: 'Which track?',
  type: 'pick_one',
  required: true,
  choices: ['Design', 'Code'],
} satisfies QuestionInput

/** Asks the Event for company and track (both required) and dietary needs (optional). */
async function ask(org: AskingOrg) {
  const company = await addPresetQuestion(org.owner, org, 'company')
  const asked = await addQuestion(org.owner, org, track)
  const dietary = await addPresetQuestion(org.owner, org, 'dietary')
  const [design, code] = asked.choices
  const [, vegetarian, vegan] = dietary.choices
  if (!design || !code || !vegetarian || !vegan) throw new Error('No choices')
  return {
    company,
    track: asked,
    dietary,
    design,
    code,
    /** What a ticket of someone at `name` answers, with every optional question. */
    all: (name: string): TicketAnswer[] => [
      { questionId: company.id, text: name },
      { questionId: asked.id, choiceIds: [code.id] },
      { questionId: dietary.id, choiceIds: [vegetarian.id, vegan.id] },
    ],
    required: (name: string): TicketAnswer[] => [
      { questionId: company.id, text: name },
      { questionId: asked.id, choiceIds: [design.id] },
    ],
  }
}

/** The answers stored for the Event's tickets that are `status`: each ticket's, sorted. */
async function answersOf(org: AskingOrg, status: 'active' | 'pending' | 'cancelled' = 'active') {
  const { registration, registrationAnswer, registrationQuestionChoice } = schema
  const rows = await org.owner
    .getDb()
    .select({
      ticket: registration.id,
      text: registrationAnswer.text,
      choice: registrationQuestionChoice.label,
    })
    .from(registration)
    .leftJoin(registrationAnswer, eq(registrationAnswer.registrationId, registration.id))
    .leftJoin(
      registrationQuestionChoice,
      eq(registrationQuestionChoice.id, registrationAnswer.choiceId),
    )
    .where(and(eq(registration.eventId, org.id), eq(registration.status, status)))
    .orderBy(asc(registrationQuestionChoice.label))
  const tickets = new Map<string, string[]>()
  for (const { ticket, text, choice } of rows) {
    const answer = text ?? choice
    tickets.set(ticket, [...(tickets.get(ticket) ?? []), ...(answer ? [answer] : [])].sort())
  }
  return [...tickets.values()].sort((a, b) => a.join().localeCompare(b.join()))
}

function order(context: ORPCContext, code: string, tickets: OrderTickets) {
  return call(event.register, { code, tickets }, { context })
}

const guest = { name: 'Grace', email: 'grace@example.com' }

describe.each([
  ['with', true],
  ['without', false],
])('registering for an Event %s named tickets', (_, namedTickets) => {
  /** Two tickets, one on each of two Ticket Types, with the answers given. */
  async function twoTickets() {
    const org = await orgWithPublishedEvent({ namedTickets })
    const vip = await addFreeTicketType(org)
    const questions = await ask(org)
    const buyer = await signedInPerson('Ada')
    const own = { name: 'Ada', email: await emailOf(buyer) }
    const register = (first: TicketAnswer[], second: TicketAnswer[]) =>
      order(buyer, org.code, [
        {
          ticketTypeId: org.ticketTypeId,
          quantity: 1,
          answers: [first],
          ...(namedTickets ? { attendees: [own] } : {}),
        },
        {
          ticketTypeId: vip.id,
          quantity: 1,
          answers: [second],
          ...(namedTickets ? { attendees: [guest] } : {}),
        },
      ])
    return { org, questions, register }
  }

  it("stores each ticket's answers with it", async () => {
    const { org, questions, register } = await twoTickets()

    await register(questions.all('Acme'), questions.required('Globex'))

    expect(await answersOf(org)).toEqual([
      ['Acme', 'Code', 'Vegan', 'Vegetarian'],
      ['Design', 'Globex'],
    ])
  })

  it('refuses a ticket without a required answer, naming it, and stores nothing', async () => {
    const { org, questions, register } = await twoTickets()

    await expect(
      register(questions.all('Acme'), questions.required('Globex').slice(0, 1)),
    ).rejects.toMatchObject({
      code: 'ANSWER_REQUIRED',
      defined: true,
      message: 'Ticket 2 needs an answer to: Which track?',
      data: { ticket: 2, questionId: questions.track.id },
    })
    expect(await answersOf(org)).toEqual([])
  })
})

describe('an answer that is refused', () => {
  it.each<
    [
      string,
      string,
      (asked: Awaited<ReturnType<typeof ask>>) => TicketAnswer[] | Promise<TicketAnswer[]>,
    ]
  >([
    ['a blank text', 'BAD_REQUEST', ({ required }) => required('  ')],
    ['a text over 500 characters', 'BAD_REQUEST', ({ required }) => required('a'.repeat(501))],
    [
      'a text for a pick one',
      'ANSWERS_OUTDATED',
      ({ company, track }) => [
        { questionId: company.id, text: 'Acme' },
        { questionId: track.id, text: 'Code' },
      ],
    ],
    [
      'two choices for a pick one',
      'ANSWERS_OUTDATED',
      ({ company, track, design, code }) => [
        { questionId: company.id, text: 'Acme' },
        { questionId: track.id, choiceIds: [design.id, code.id] },
      ],
    ],
    [
      "another Org's question",
      'ANSWERS_OUTDATED',
      async ({ required }) => {
        const other = await ask(await orgWithPublishedEvent())
        return [...required('Acme'), { questionId: other.company.id, text: 'Acme' }]
      },
    ],
    [
      "another Org's choice",
      'ANSWERS_OUTDATED',
      async ({ company, track }) => {
        const other = await ask(await orgWithPublishedEvent())
        return [
          { questionId: company.id, text: 'Acme' },
          { questionId: track.id, choiceIds: [other.design.id] },
        ]
      },
    ],
  ])('is %s, with %s', async (_, code, answersTo) => {
    const org = await orgWithPublishedEvent()
    const answers = await answersTo(await ask(org))
    const buyer = await signedInPerson('Ada')

    await expect(
      order(buyer, org.code, [{ ticketTypeId: org.ticketTypeId, quantity: 1, answers: [answers] }]),
    ).rejects.toMatchObject({ code, defined: code !== 'BAD_REQUEST' })
    expect(await answersOf(org)).toEqual([])
  })

  it("is for a question of the same Org's other Event", async () => {
    const org = await orgWithPublishedEvent()
    const sibling = await call(
      event.create,
      { orgSlug: org.slug, event: summit },
      { context: org.owner },
    )
    const { id } = await addPresetQuestion(
      org.owner,
      { ...org, code: sibling.shortCode },
      'accessibility',
    )
    const answers = [[{ questionId: id, text: 'Step-free' }]]

    await expect(
      order(org.owner, org.code, [{ ticketTypeId: org.ticketTypeId, quantity: 1, answers }]),
    ).rejects.toMatchObject({ code: 'ANSWERS_OUTDATED' })
  })

  it('is on more tickets than the Order has', async () => {
    const org = await orgWithPublishedEvent()
    const { required } = await ask(org)
    const answers = [required('Acme'), required('Globex')]

    await expect(
      order(org.owner, org.code, [{ ticketTypeId: org.ticketTypeId, quantity: 1, answers }]),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' })
  })
})

function edit(
  org: AskingOrg,
  { id, version }: Awaited<ReturnType<typeof addQuestion>>,
  question: QuestionEdit,
) {
  return call(
    event.updateQuestion,
    { orgSlug: org.slug, code: org.code, questionId: id, version, question },
    { context: org.owner },
  )
}

describe('an Order from an outdated form', () => {
  it.each<
    [string, string, (org: AskingOrg, asked: Awaited<ReturnType<typeof ask>>) => Promise<unknown>]
  >([
    [
      'a question was removed',
      'ANSWERS_OUTDATED',
      (org, { company }) =>
        call(
          event.removeQuestion,
          {
            orgSlug: org.slug,
            code: org.code,
            questionId: company.id,
            version: company.version,
          },
          { context: org.owner },
        ),
    ],
    [
      'a picked choice was removed',
      'ANSWERS_OUTDATED',
      (org, { track, code }) =>
        edit(org, track, {
          label: track.label,
          type: 'pick_one',
          required: true,
          choices: [code, { label: 'Data' }],
        }),
    ],
    [
      'a question takes another type',
      'ANSWERS_OUTDATED',
      (org, { track }) =>
        edit(org, track, { label: track.label, type: 'short_text', required: true }),
    ],
    [
      'an optional question became required',
      'ANSWER_REQUIRED',
      (org, { dietary }) =>
        edit(org, dietary, {
          label: dietary.label,
          type: 'pick_several',
          required: true,
          choices: dietary.choices,
        }),
    ],
    [
      'a required question was added',
      'ANSWER_REQUIRED',
      (org) => addPresetQuestion(org.owner, org, 'job_title'),
    ],
  ])('is refused when %s, with %s', async (_, code, change) => {
    const org = await orgWithPublishedEvent()
    const questions = await ask(org)
    await change(org, questions)

    await expect(
      order(org.owner, org.code, [
        { ticketTypeId: org.ticketTypeId, quantity: 1, answers: [questions.required('Acme')] },
      ]),
    ).rejects.toMatchObject({ code, defined: true })
    expect(await answersOf(org)).toEqual([])
  })
})

describe('a paid Order', () => {
  it("holds each ticket's answers before Checkout, and paying again moves them to the new tickets unchecked", async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const { all, required } = await ask(org)
    const buyer = { ...(await signedInPerson('Ada')), payments: org.payments }
    const own = { name: 'Ada', email: await emailOf(buyer) }
    const lin = { name: 'Lin', email: 'lin@example.com' }
    const tickets = [
      {
        ticketTypeId: org.ticketTypeId,
        quantity: 1,
        attendees: [lin],
        answers: [required('Initech')],
      },
      {
        ticketTypeId: org.paidTicketTypeId,
        quantity: 2,
        attendees: [guest, own],
        answers: [required('Globex'), all('Acme')],
      },
    ]
    const byTicket = async () => {
      const { registration, registrationAnswer } = schema
      return org.owner
        .getDb()
        .select({ email: registration.attendeeEmail, text: registrationAnswer.text })
        .from(registration)
        .innerJoin(registrationAnswer, eq(registrationAnswer.registrationId, registration.id))
        .innerJoin(
          schema.registrationQuestion,
          eq(schema.registrationQuestion.id, registrationAnswer.questionId),
        )
        .where(
          and(
            eq(registration.eventId, org.id),
            eq(registration.status, 'pending'),
            eq(schema.registrationQuestion.preset, 'company'),
          ),
        )
        .orderBy(asc(registrationAnswer.text))
    }
    const companies = [
      { email: own.email, text: 'Acme' },
      { email: guest.email, text: 'Globex' },
      { email: lin.email, text: 'Initech' },
    ]
    const answers = [
      ['Acme', 'Code', 'Vegan', 'Vegetarian'],
      ['Design', 'Globex'],
      ['Design', 'Initech'],
    ]

    await buy(buyer, org, { tickets })
    expect(await byTicket()).toEqual(companies)
    expect(await answersOf(org, 'pending')).toEqual(answers)

    await addPresetQuestion(org.owner, org, 'job_title')
    await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })

    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }, { status: 'open' }])
    expect(await byTicket()).toEqual(companies)
    expect(await answersOf(org, 'pending')).toEqual(answers)
    expect(await answersOf(org, 'cancelled')).toEqual([[], [], []])
    expect(JSON.stringify(org.payments.checkouts)).not.toMatch(/Acme|Globex|Initech|Vegan|track/)
  })
})

it("leaves the Buyer's Profile as it was when they answer another company", async () => {
  const org = await orgWithPublishedEvent()
  const { required } = await ask(org)
  const ada = await signedInPerson('Ada')
  const saved = await call(profile.update, { company: 'Acme' }, { context: ada })

  await order(ada, org.code, [
    { ticketTypeId: org.ticketTypeId, quantity: 1, answers: [required('Globex')] },
  ])

  expect(await answersOf(org)).toEqual([['Design', 'Globex']])
  expect(await call(profile.get, undefined, { context: ada })).toEqual(saved)
})

describe('what the public page shows of the questions', () => {
  it('is how to answer them, and never an answer or a count', async () => {
    const org = await orgWithPublishedEvent()
    const { company, track: asked, dietary, all } = await ask(org)
    const ada = await signedInPerson('Ada')
    const mailer = new InMemoryMailer()
    await order({ ...ada, mailer }, org.code, [
      { ticketTypeId: org.ticketTypeId, quantity: 1, answers: [all('Umbrella')] },
    ])

    const page = await call(event.getPublished, { code: org.code }, { context: ada })

    expect(page.event.questions).toEqual([
      {
        id: company.id,
        preset: 'company',
        label: 'Company',
        type: 'short_text',
        required: true,
        choices: [],
      },
      {
        id: asked.id,
        preset: null,
        label: 'Which track?',
        type: 'pick_one',
        required: true,
        choices: asked.choices,
      },
      {
        id: dietary.id,
        preset: 'dietary',
        label: 'Dietary needs',
        type: 'pick_several',
        required: false,
        choices: dietary.choices,
      },
    ])
    const tickets = await call(event.getTickets, { code: org.code }, { context: ada })
    expect(JSON.stringify([page, tickets])).not.toContain('Umbrella')
    expect(mailer.sent).toHaveLength(1)
    expect(JSON.stringify(mailer.sent)).not.toMatch(/Umbrella|Vegan/)
  })

  it('is on the preview of a Draft too', async () => {
    const { owner, slug, created } = await orgWithEvent(summit)
    const org = { owner, slug, code: created.shortCode, id: created.id }
    const { id } = await addPresetQuestion(org.owner, org, 'accessibility')

    const preview = await call(event.preview, { orgSlug: slug, code: org.code }, { context: owner })

    expect(preview.event.questions).toEqual([
      {
        id,
        preset: 'accessibility',
        label: 'Accessibility needs',
        type: 'short_text',
        required: false,
        choices: [],
      },
    ])
  })
})

describe('event.ticketAnswers', () => {
  const read = (context: ORPCContext, org: Pick<AskingOrg, 'slug' | 'code'>, id: string) =>
    call(
      event.ticketAnswers,
      { orgSlug: org.slug, code: org.code, registrationId: id },
      { context },
    )

  async function ticketsOf(org: AskingOrg) {
    const input = { orgSlug: org.slug, code: org.code }
    return (await call(event.listRegistrations, input, { context: org.owner })).items
  }

  /** Ada's Order of her own ticket, with every answer, and an unnamed one with only the required. */
  async function withTickets() {
    const org = await orgWithPublishedEvent()
    const questions = await ask(org)
    const buyer = await signedInPerson('Ada')
    const answers = [questions.all('Umbrella'), questions.required('Globex')]
    await order(buyer, org.code, [{ ticketTypeId: org.ticketTypeId, quantity: 2, answers }])
    const tickets = await ticketsOf(org)
    const own = tickets.find(({ name }) => name === 'Ada')
    const unnamed = tickets.find(({ name }) => name === null)
    if (!own || !unnamed) throw new Error('No tickets')
    const { company, track, dietary } = questions
    const answered = (...answers: string[][]) =>
      [company, track, dietary].map(({ id, label }, index) => ({
        id,
        label,
        answers: answers[index] ?? [],
      }))
    return { org, buyer, own, unnamed, answered }
  }

  it.each(refusals(null))('as %s: refused with %s', async (caller, refusal) => {
    const { org, own, answered } = await withTickets()

    const answers = read(await contextOf(caller, org), org, own.id)

    if (refusal) await expect(answers).rejects.toMatchObject({ code: refusal })
    else
      await expect(answers).resolves.toEqual(
        answered(['Umbrella'], ['Code'], ['Vegetarian', 'Vegan']),
      )
  })

  it("lists an unnamed ticket's questions in their order now, the skipped one without an answer", async () => {
    const { org, unnamed, answered } = await withTickets()
    const expected = answered(['Globex'], ['Design']).reverse()
    const questionIds = expected.map(({ id }) => id)
    await call(
      event.reorderQuestions,
      { orgSlug: org.slug, code: org.code, questionIds },
      { context: org.owner },
    )

    expect(await read(org.owner, org, unnamed.id)).toEqual(expected)
  })

  it('still reads a cancelled ticket', async () => {
    const { org, buyer, own, answered } = await withTickets()
    await cancelOwnTicket(buyer, org.code)

    expect(await read(org.owner, org, own.id)).toEqual(
      answered(['Umbrella'], ['Code'], ['Vegetarian', 'Vegan']),
    )
  })

  it("finds no ticket of another Org's Event, or of another Event", async () => {
    const { org, own } = await withTickets()
    const other = await orgWithPublishedEvent()

    await expect(read(other.owner, other, own.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(
      read(other.owner, { slug: other.slug, code: org.code }, own.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const sibling = await call(
      event.create,
      { orgSlug: org.slug, event: summit },
      { context: org.owner },
    )
    await expect(
      read(org.owner, { slug: org.slug, code: sibling.shortCode }, own.id),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('is the only read that has them: the attendee list has no answer', async () => {
    const { org } = await withTickets()

    expect(JSON.stringify(await ticketsOf(org))).not.toMatch(/Umbrella|Globex|Vegan|answer/i)
  })
})

it('stores neither the ticket nor its answers when storing them fails, and logs no answer', async () => {
  const org = await orgWithPublishedEvent()
  const { id } = await addPresetQuestion(org.owner, org, 'accessibility')
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  // Postgres refuses a null character in a text.
  const answers = [[{ questionId: id, text: 'Wheelchair\u0000' }]]

  await expect(
    order(org.owner, org.code, [{ ticketTypeId: org.ticketTypeId, quantity: 1, answers }]),
  ).rejects.toThrow()

  expect(await answersOf(org)).toEqual([])
  expect(log).toHaveBeenCalledOnce()
  const [message, error] = log.mock.lastCall ?? []
  expect(`${message} ${error?.stack} ${error?.cause}`).not.toContain('Wheelchair')
  log.mockRestore()
})
