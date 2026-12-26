import { call } from '@orpc/server'
import type { OrderTickets, QuestionInput } from '@venuta/core'
import type { QuestionPreset, TicketAnswer } from '@venuta/core/rules'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { and, asc, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import { emailOf, signedInPerson } from '#/testing/auth'
import {
  addFreeTicketType,
  buy,
  orgWithEvent,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  summit,
} from '#/testing/event'
import { event } from './event.router'

type AskingOrg = Pick<PublishedOrg, 'owner' | 'slug' | 'code' | 'id'>

function addPreset(org: AskingOrg, preset: QuestionPreset) {
  return call(
    event.addPresetQuestion,
    { orgSlug: org.slug, code: org.code, preset },
    { context: org.owner },
  )
}

function add(org: AskingOrg, question: QuestionInput) {
  return call(
    event.addQuestion,
    { orgSlug: org.slug, code: org.code, question },
    { context: org.owner },
  )
}

const track = {
  label: 'Which track?',
  type: 'pick_one',
  required: true,
  choices: ['Design', 'Code'],
} satisfies QuestionInput

/** Asks the Event for company and track (both required) and dietary needs (optional). */
async function ask(org: AskingOrg) {
  const company = await addPreset(org, 'company')
  const asked = await add(org, track)
  const dietary = await addPreset(org, 'dietary')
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
      'QUESTIONS_CHANGED',
      ({ company, track }) => [
        { questionId: company.id, text: 'Acme' },
        { questionId: track.id, text: 'Code' },
      ],
    ],
    [
      'two choices for a pick one',
      'QUESTIONS_CHANGED',
      ({ company, track, design, code }) => [
        { questionId: company.id, text: 'Acme' },
        { questionId: track.id, choiceIds: [design.id, code.id] },
      ],
    ],
    [
      "another Org's question",
      'QUESTIONS_CHANGED',
      async ({ required }) => {
        const other = await ask(await orgWithPublishedEvent())
        return [...required('Acme'), { questionId: other.company.id, text: 'Acme' }]
      },
    ],
    [
      "another Org's choice",
      'QUESTIONS_CHANGED',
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
    const { id } = await addPreset({ ...org, code: sibling.shortCode }, 'accessibility')
    const answers = [[{ questionId: id, text: 'Step-free' }]]

    await expect(
      order(org.owner, org.code, [{ ticketTypeId: org.ticketTypeId, quantity: 1, answers }]),
    ).rejects.toMatchObject({ code: 'QUESTIONS_CHANGED' })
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

describe('an Order from an outdated form', () => {
  const { registrationQuestionChoice } = schema

  it.each<
    [string, string, (org: AskingOrg, asked: Awaited<ReturnType<typeof ask>>) => Promise<unknown>]
  >([
    [
      'a question was removed',
      'QUESTIONS_CHANGED',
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
      'QUESTIONS_CHANGED',
      (org, { code }) =>
        org.owner
          .getDb()
          .delete(registrationQuestionChoice)
          .where(eq(registrationQuestionChoice.id, code.id)),
    ],
    ['a required question was added', 'ANSWER_REQUIRED', (org) => addPreset(org, 'job_title')],
  ])('is refused when %s, with %s', async (_, code, change) => {
    const org = await orgWithPublishedEvent()
    const questions = await ask(org)
    await change(org, questions)

    await expect(
      order(org.owner, org.code, [
        { ticketTypeId: org.ticketTypeId, quantity: 1, answers: [questions.all('Acme')] },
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

    await addPreset(org, 'job_title')
    await call(event.startCheckoutAgain, { code: org.code }, { context: buyer })

    expect(org.payments.checkouts).toMatchObject([{ status: 'expired' }, { status: 'open' }])
    expect(await byTicket()).toEqual(companies)
    expect(await answersOf(org, 'pending')).toEqual(answers)
    expect(await answersOf(org, 'cancelled')).toEqual([[], [], []])
    expect(JSON.stringify(org.payments.checkouts)).not.toMatch(/Acme|Globex|Initech|Vegan|track/)
  })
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
      { id: company.id, label: 'Company', type: 'short_text', required: true, choices: [] },
      {
        id: asked.id,
        label: 'Which track?',
        type: 'pick_one',
        required: true,
        choices: asked.choices,
      },
      {
        id: dietary.id,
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
    const { id } = await addPreset(org, 'accessibility')

    const preview = await call(event.preview, { orgSlug: slug, code: org.code }, { context: owner })

    expect(preview.event.questions).toEqual([
      { id, label: 'Accessibility needs', type: 'short_text', required: false, choices: [] },
    ])
  })
})

it('stores neither the ticket nor its answers when storing them fails, and logs no answer', async () => {
  const org = await orgWithPublishedEvent()
  const { id } = await addPreset(org, 'accessibility')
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
