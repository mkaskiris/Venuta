import { call } from '@orpc/server'
import type { OrderTickets, QuestionInput } from '@venuta/core'
import type { QuestionEdit, TicketAnswer } from '@venuta/core/rules'
import { InMemoryMailer } from '@venuta/core/testing'
import { schema } from '@venuta/db'
import { and, asc, eq } from 'drizzle-orm'
import { describe, expect, it, vi } from 'vitest'
import type { ORPCContext } from '#/orpc/procedures'
import {
  contextOf,
  createTestAuth,
  emailOf,
  newSignUp,
  refusals,
  sentTo,
  signedInPerson,
  signUpVerifiedAndSignIn,
  testContext,
} from '#/testing/auth'
import {
  addFreeTicketType,
  addPresetQuestion,
  addQuestion,
  buy,
  cancelEvent,
  cancelOwnTicket,
  cancelTicket,
  closeDetails,
  inThreeDays,
  markCheckedIn,
  moveEvent,
  orderNamedTickets,
  orgWithEvent,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  type PublishedOrg,
  past,
  placeOrder,
  running,
  summit,
  versionOf,
  wholeEvent,
} from '#/testing/event'
import { guestEmail, guestNamed } from '#/testing/guests'
import { checkoutCompleted, deliverStripeWebhook } from '#/testing/payments'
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
  return placeOrder(context, { code, tickets })
}

const guest = guestNamed('Grace')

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
          admits: wholeEvent,
          quantity: 1,
          answers: [first],
          ...(namedTickets ? { attendees: [own] } : {}),
        },
        {
          ticketTypeId: vip.id,
          admits: wholeEvent,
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
      order(buyer, org.code, [
        { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1, answers: [answers] },
      ]),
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
      order(org.owner, org.code, [
        { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1, answers },
      ]),
    ).rejects.toMatchObject({ code: 'ANSWERS_OUTDATED' })
  })

  it('is on more tickets than the Order has', async () => {
    const org = await orgWithPublishedEvent()
    const { required } = await ask(org)
    const answers = [required('Acme'), required('Globex')]

    await expect(
      order(org.owner, org.code, [
        { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1, answers },
      ]),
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
        {
          ticketTypeId: org.ticketTypeId,
          admits: wholeEvent,
          quantity: 1,
          answers: [questions.required('Acme')],
        },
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
    const lin = { name: 'Lin', email: guestEmail('lin') }
    const tickets = [
      {
        ticketTypeId: org.ticketTypeId,
        admits: wholeEvent,
        quantity: 1,
        attendees: [lin],
        answers: [required('Initech')],
      },
      {
        ticketTypeId: org.paidTicketTypeId,
        admits: wholeEvent,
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
    {
      ticketTypeId: org.ticketTypeId,
      admits: wholeEvent,
      quantity: 1,
      answers: [required('Globex')],
    },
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
      {
        ticketTypeId: org.ticketTypeId,
        admits: wholeEvent,
        quantity: 1,
        answers: [all('Umbrella')],
      },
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
    expect(JSON.stringify(page)).not.toContain('Umbrella')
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

const byQuestion = (answers: TicketAnswer[] | undefined) =>
  Object.fromEntries(
    (answers ?? []).map(({ questionId, ...answer }) => [
      questionId,
      'text' in answer ? answer.text : [...answer.choiceIds].sort(),
    ]),
  )

describe("a ticket's details, for the organizers", () => {
  const read = (context: ORPCContext, org: Pick<AskingOrg, 'slug' | 'code'>, id: string) =>
    call(
      event.ticketDetails,
      { orgSlug: org.slug, code: org.code, registrationId: id },
      { context },
    )

  type Correction = { version?: number; name?: string; answers?: TicketAnswer[] }

  const correct = (
    context: ORPCContext,
    org: Pick<AskingOrg, 'slug' | 'code'>,
    id: string,
    { version = 0, answers = [], ...named }: Correction = {},
  ) =>
    call(
      event.correctTicket,
      { orgSlug: org.slug, code: org.code, registrationId: id, version, answers, ...named },
      { context },
    )

  async function ticketsOf(org: AskingOrg) {
    const input = { orgSlug: org.slug, code: org.code }
    return (await call(event.listRegistrations, input, { context: org.owner })).items
  }

  async function rowOf(org: AskingOrg, id: string) {
    const { registration } = schema
    const [row] = await org.owner.getDb().select().from(registration).where(eq(registration.id, id))
    return row
  }

  /** Ada's Order of her own ticket, with every answer, and an unnamed one with only the required. */
  async function withTickets() {
    const org = await orgWithPublishedEvent()
    const questions = await ask(org)
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const answers = [questions.all('Umbrella'), questions.required('Globex')]
    await order(buyer, org.code, [
      { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2, answers },
    ])
    mailer.clear()
    const tickets = await ticketsOf(org)
    const own = tickets.find(({ name }) => name === 'Ada')
    const unnamed = tickets.find(({ name }) => name === null)
    if (!own || !unnamed) throw new Error('No tickets')
    return { org, questions, buyer, mailer, own, unnamed }
  }

  it.each(refusals(null))('read as %s: refused with %s', async (caller, refusal) => {
    const { org, questions, own } = await withTickets()

    const details = read(await contextOf(caller, org), org, own.id)

    if (refusal) await expect(details).rejects.toMatchObject({ code: refusal })
    else {
      const { answers, questions: asked, ...ticket } = await details
      expect(ticket).toEqual({
        version: 0,
        status: 'active',
        checkedIn: false,
        name: 'Ada',
        email: own.email,
      })
      expect(asked.map(({ id }) => id)).toEqual(
        [questions.company, questions.track, questions.dietary].map(({ id }) => id),
      )
      expect(byQuestion(answers)).toEqual(byQuestion(questions.all('Umbrella')))
    }
  })

  it('still reads a cancelled ticket', async () => {
    const { org, questions, buyer, own } = await withTickets()
    await cancelOwnTicket(buyer, org.code)

    const { status, answers } = await read(org.owner, org, own.id)

    expect(status).toBe('cancelled')
    expect(byQuestion(answers)).toEqual(byQuestion(questions.all('Umbrella')))
  })

  it.each([
    ['read', read],
    ['corrected', correct],
  ] as const)("a ticket of another Org's Event, or of another Event, can't be %s", async (_, act) => {
    const { org, own } = await withTickets()
    const other = await orgWithPublishedEvent()
    const sibling = await call(
      event.create,
      { orgSlug: org.slug, event: summit },
      { context: org.owner },
    )

    for (const [context, at] of [
      [other.owner, other],
      [other.owner, { slug: other.slug, code: org.code }],
      [org.owner, { slug: org.slug, code: sibling.shortCode }],
    ] as const)
      await expect(act(context, at, own.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await answersOf(org)).toHaveLength(2)
    expect(await rowOf(org, own.id)).toMatchObject({ version: 0 })
  })

  it('has answers the attendee list never carries', async () => {
    const { org } = await withTickets()

    expect(JSON.stringify(await ticketsOf(org))).not.toMatch(/Umbrella|Globex|Vegan|answer/i)
  })

  it.each(refusals('FORBIDDEN'))('corrected as %s: refused with %s', async (caller, refusal) => {
    const { org, questions, own } = await withTickets()
    const before = await rowOf(org, own.id)

    const saved = correct(await contextOf(caller, org), org, own.id, {
      name: 'Ada Lovelace',
      answers: questions.required('Acme'),
    })

    if (refusal) {
      await expect(saved).rejects.toMatchObject({ code: refusal })
      expect(await rowOf(org, own.id)).toEqual(before)
      expect(await answersOf(org)).toContainEqual(['Code', 'Umbrella', 'Vegan', 'Vegetarian'])
    } else {
      expect(await saved).toEqual({ version: 1 })
      expect(await answersOf(org)).toEqual([
        ['Acme', 'Design'],
        ['Design', 'Globex'],
      ])
    }
  })

  it('correcting a claimed ticket keeps its email, holder, QR code and Profile, and emails nobody', async () => {
    const { org, questions, buyer, mailer, own } = await withTickets()
    const before = await rowOf(org, own.id)
    await closeDetails(org, 90)
    await moveEvent(org.owner, org.id, running)
    const owner = { ...org.owner, mailer }

    // A client that sends an email too has it ignored.
    const extra = { email: guestEmail('max') }
    const details = { name: 'Ada Lovelace', answers: questions.required('Umbrella'), ...extra }
    await correct(owner, org, own.id, details)

    expect(await rowOf(org, own.id)).toEqual({
      ...before,
      attendeeName: 'Ada Lovelace',
      version: 1,
      updatedAt: expect.any(Date),
    })
    expect((await ticketsOf(org)).find(({ id }) => id === own.id)?.name).toBe('Ada Lovelace')
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: buyer })
    expect(tickets.find(({ id }) => id === own.id)?.attendeeName).toBe('Ada Lovelace')
    expect(await call(profile.get, undefined, { context: buyer })).toMatchObject({ name: 'Ada' })
    expect(mailer.sent).toEqual([])
  })

  it('corrects the name of an unclaimed ticket, of an Event without questions too', async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    await orderNamedTickets(org, [guest])
    const [ticket] = await ticketsOf(org)
    if (!ticket) throw new Error('No ticket')

    await correct(org.owner, org, ticket.id, { name: ' Grace Hopper ' })

    expect(await ticketsOf(org)).toMatchObject([
      { name: 'Grace Hopper', email: guest.email, unclaimed: true, version: 1 },
    ])
  })

  it('may clear a required answer, and leave the name out', async () => {
    const { org, own } = await withTickets()

    await correct(org.owner, org, own.id)

    expect(await answersOf(org)).toContainEqual([])
    expect(await rowOf(org, own.id)).toMatchObject({ attendeeName: 'Ada', version: 1 })
  })

  it('changes the answers of an unnamed ticket, but never names it', async () => {
    const { org, questions, unnamed } = await withTickets()
    const answers = questions.all('Initech')

    await expect(
      correct(org.owner, org, unnamed.id, { name: 'Grace', answers }),
    ).rejects.toMatchObject({ code: 'REGISTRATION_CONFLICT', defined: true })
    await correct(org.owner, org, unnamed.id, { answers })

    expect(await answersOf(org)).toContainEqual(['Code', 'Initech', 'Vegan', 'Vegetarian'])
    expect(await rowOf(org, unnamed.id)).toMatchObject({ attendeeName: null, version: 1 })
  })

  it('refuses a checked-in ticket until its Check-in is undone, and a cancelled one', async () => {
    const { org, buyer, own } = await withTickets()
    await markCheckedIn(org.owner, own.id)
    await expect(correct(org.owner, org, own.id)).rejects.toMatchObject({
      code: 'TICKET_CHECKED_IN',
      defined: true,
    })
    await markCheckedIn(org.owner, own.id, null)
    await correct(org.owner, org, own.id)

    await cancelOwnTicket(buyer, org.code)

    await expect(correct(org.owner, org, own.id, { version: 1 })).rejects.toMatchObject({
      code: 'REGISTRATION_NOT_ACTIVE',
      defined: true,
    })
  })

  it('refuses as Cancelled, then ended, then from an outdated copy, then an outdated answer', async () => {
    const { org, questions, own } = await withTickets()
    await correct(org.owner, org, own.id, { answers: questions.all('Acme') })
    const refusedWith = (code: string, version = 0) =>
      expect(
        correct(org.owner, org, own.id, {
          version,
          answers: [{ questionId: 'removed', text: 'Mine' }],
        }),
      ).rejects.toMatchObject({ code, defined: true })

    await refusedWith('ANSWERS_OUTDATED', 1)
    await refusedWith('REGISTRATION_CONFLICT')
    await moveEvent(org.owner, org.id, past)
    await refusedWith('EVENT_ENDED')
    await moveEvent(org.owner, org.id, inThreeDays())
    await cancelEvent(org.owner, org, await versionOf(org))
    await moveEvent(org.owner, org.id, past)
    await refusedWith('EVENT_CANCELLED')

    expect((await read(org.owner, org, own.id)).version).toBe(1)
    expect(await answersOf(org, 'cancelled')).toContainEqual([
      'Acme',
      'Code',
      'Vegan',
      'Vegetarian',
    ])
  })
})

it('stores neither the ticket nor its answers when storing them fails, and logs no answer', async () => {
  const org = await orgWithPublishedEvent()
  const { id } = await addPresetQuestion(org.owner, org, 'accessibility')
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  // Postgres refuses a null character in a text.
  const answers = [[{ questionId: id, text: 'Wheelchair\u0000' }]]

  await expect(
    order(org.owner, org.code, [
      { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1, answers },
    ]),
  ).rejects.toThrow()

  expect(await answersOf(org)).toEqual([])
  expect(log).toHaveBeenCalledOnce()
  const [message, error] = log.mock.lastCall ?? []
  expect(`${message} ${error?.stack} ${error?.cause}`).not.toContain('Wheelchair')
  log.mockRestore()
})

describe('answering after registering', () => {
  /**
   * Ada's Order: her own ticket, one for Grace, who has yet to sign up, and one for Lin, each
   * answering only what is required.
   */
  async function adasOrder() {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const questions = await ask(org)
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const graceSignUp = newSignUp('Grace')
    await order(buyer, org.code, [
      {
        ticketTypeId: org.ticketTypeId,
        admits: wholeEvent,
        quantity: 3,
        attendees: [
          { name: 'Ada', email: await emailOf(buyer) },
          { name: 'Grace', email: graceSignUp.email },
          { name: 'Lin', email: guestEmail('lin') },
        ],
        answers: ['Acme', 'Globex', 'Initech'].map(questions.required),
      },
    ])
    mailer.clear()
    const [ada, grace, lin] = await Promise.all(
      ['Ada', 'Grace', 'Lin'].map((name) => ticketNamed(buyer, org, name)),
    )
    if (!ada || !grace || !lin) throw new Error('No tickets')
    async function graceClaims() {
      const services = createTestAuth()
      const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, graceSignUp)
      services.mailer.clear()
      return testContext(services, headers)
    }
    return { org, questions, buyer, mailer, ada, grace, lin, graceClaims }
  }

  async function ticketsOf(context: ORPCContext, org: AskingOrg) {
    return (await call(event.getTickets, { code: org.code }, { context })).tickets
  }

  async function ticketNamed(context: ORPCContext, org: AskingOrg, name: string | null) {
    const found = (await ticketsOf(context, org)).find((ticket) => ticket.attendeeName === name)
    if (!found) throw new Error(`No ticket of ${name}`)
    return found
  }

  type Ticket = Awaited<ReturnType<typeof ticketNamed>>

  function save(
    context: ORPCContext,
    org: AskingOrg,
    { id, edit }: Pick<Ticket, 'id' | 'edit'>,
    answers: TicketAnswer[],
    attendee?: { name: string; email: string },
  ) {
    return call(
      event.editTicket,
      { code: org.code, registrationId: id, version: edit?.version ?? 0, answers, attendee },
      { context },
    )
  }

  async function rowOf(org: AskingOrg, id: string) {
    const [row] = await org.owner
      .getDb()
      .select()
      .from(schema.registration)
      .where(eq(schema.registration.id, id))
    return row
  }

  it('lets the Buyer change an unclaimed ticket, without an email or a new QR code', async () => {
    const { org, questions, buyer, mailer, lin } = await adasOrder()
    expect(byQuestion(lin.edit?.answers)).toEqual(byQuestion(questions.required('Initech')))
    const before = await rowOf(org, lin.id)

    expect(await save(buyer, org, lin, questions.all('Umbrella'))).toEqual({ version: 1 })

    const saved = await ticketNamed(buyer, org, 'Lin')
    expect(saved.edit).toMatchObject({ version: 1, email: guestEmail('lin') })
    expect(byQuestion(saved.edit?.answers)).toEqual(byQuestion(questions.all('Umbrella')))
    expect(await rowOf(org, lin.id)).toEqual({ ...before, version: 1, updatedAt: expect.any(Date) })
    expect(mailer.sent).toEqual([])
    expect(await answersOf(org)).toEqual([
      ['Acme', 'Design'],
      ['Code', 'Umbrella', 'Vegan', 'Vegetarian'],
      ['Design', 'Globex'],
    ])

    await save(buyer, org, saved, questions.required('Umbrella'))
    expect(await answersOf(org)).toContainEqual(['Design', 'Umbrella'])
  })

  it('lets the Buyer answer for an unnamed ticket without naming it', async () => {
    const org = await orgWithPublishedEvent()
    const questions = await ask(org)
    const buyer = await signedInPerson('Ada')
    const answers = [questions.required('Acme'), questions.required('Globex')]
    await order(buyer, org.code, [
      { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 2, answers },
    ])
    const unnamed = await ticketNamed(buyer, org, null)

    await save(buyer, org, unnamed, questions.all('Umbrella'))

    expect(await ticketNamed(buyer, org, null)).toMatchObject({
      id: unnamed.id,
      edit: { version: 1, email: null },
    })
    expect(await answersOf(org)).toContainEqual(['Code', 'Umbrella', 'Vegan', 'Vegetarian'])
  })

  it('keeps the answers of a ticket whose email changes, for its Buyer to see', async () => {
    const { org, buyer, mailer, lin } = await adasOrder()

    await save(buyer, org, lin, lin.edit?.answers ?? [], { name: 'Max', email: guestEmail('max') })

    const { edit } = await ticketNamed(buyer, org, 'Max')
    expect(edit).toMatchObject({ version: 1, email: guestEmail('max') })
    expect(byQuestion(edit?.answers)).toEqual(byQuestion(lin.edit?.answers))
    expect(mailer.sent.map(({ to }) => to)).toEqual([[{ email: guestEmail('max') }]])
    expect(JSON.stringify(mailer.sent)).not.toContain('Initech')
  })

  it('is for only the Attendee once they claim the ticket, and never for its Buyer', async () => {
    const { org, questions, buyer, mailer, grace, graceClaims } = await adasOrder()
    const attendee = await graceClaims()
    const claimed = await ticketNamed(attendee, org, 'Grace')
    expect(byQuestion(claimed.edit?.answers)).toEqual(byQuestion(questions.required('Globex')))

    await save({ ...attendee, mailer }, org, claimed, questions.all('Wayne'))

    const own = await ticketNamed(attendee, org, 'Grace')
    expect(byQuestion(own.edit?.answers)).toEqual(byQuestion(questions.all('Wayne')))
    const renamed = { name: 'Max', email: guestEmail('max') }
    await expect(save(attendee, org, own, [], renamed)).rejects.toMatchObject({
      code: 'TICKET_NOT_EDITABLE',
      defined: true,
    })
    const seen = await call(event.getTickets, { code: org.code }, { context: buyer })
    expect(seen.tickets.find(({ id }) => id === grace.id)).toMatchObject({ edit: null })
    expect(JSON.stringify(seen)).not.toMatch(/Globex|Wayne/)
    for (const version of [grace, own]) {
      await expect(save(buyer, org, version, questions.required('Mine'))).rejects.toMatchObject({
        code: 'TICKET_NOT_EDITABLE',
        defined: true,
      })
    }
    expect(await answersOf(org)).toContainEqual(['Code', 'Vegan', 'Vegetarian', 'Wayne'])
    expect(mailer.sent).toEqual([])
  })

  it('lets a Buyer who holds a ticket change its answers, but not its name', async () => {
    const { org, questions, buyer, ada } = await adasOrder()

    await expect(
      save(buyer, org, ada, questions.all('Umbrella'), { name: 'Max', email: guestEmail('max') }),
    ).rejects.toMatchObject({ code: 'TICKET_NOT_EDITABLE' })
    await save(buyer, org, ada, questions.all('Umbrella'))

    expect(await answersOf(org)).toContainEqual(['Code', 'Umbrella', 'Vegan', 'Vegetarian'])
  })

  it('gives anyone else nothing, and changes nothing for them', async () => {
    const { org, questions, lin } = await adasOrder()
    const signedOut = testContext(createTestAuth(), new Headers())
    const before = await answersOf(org)

    for (const [context, code] of [
      [await signedInPerson('Stranger'), 'NOT_FOUND'],
      [org.owner, 'NOT_FOUND'],
      [signedOut, 'UNAUTHORIZED'],
    ] as const) {
      await expect(save(context, org, lin, questions.required('Mine'))).rejects.toMatchObject({
        code,
      })
      if (context === signedOut) await expect(ticketsOf(context, org)).rejects.toThrow()
      else expect(await ticketsOf(context, org)).toEqual([])
    }
    expect(await answersOf(org)).toEqual(before)
  })

  it('refuses a ticket asked for at another Event', async () => {
    const { questions, buyer, lin } = await adasOrder()
    const other = await orgWithPublishedEvent()

    await expect(save(buyer, other, lin, questions.required('Mine'))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    })
  })

  it('keeps a required answer that is there, and lets one asked for since stay blank', async () => {
    const { org, questions, buyer, lin } = await adasOrder()
    await addPresetQuestion(org.owner, org, 'job_title')

    await expect(
      save(buyer, org, lin, questions.required('Umbrella').slice(0, 1)),
    ).rejects.toMatchObject({
      code: 'ANSWER_REQUIRED',
      defined: true,
      message: 'You can change your answer to “Which track?”, but not clear it.',
    })
    expect(await answersOf(org)).toContainEqual(['Design', 'Initech'])

    await save(buyer, org, lin, questions.required('Umbrella'))
    expect(await answersOf(org)).toContainEqual(['Design', 'Umbrella'])
  })

  it.each<[string, (org: AskingOrg, asked: Awaited<ReturnType<typeof ask>>) => Promise<unknown>]>([
    [
      'whose question was removed',
      (org, { dietary: { id, version } }) =>
        call(
          event.removeQuestion,
          { orgSlug: org.slug, code: org.code, questionId: id, version },
          { context: org.owner },
        ),
    ],
    [
      'whose choice was removed',
      (org, { dietary }) =>
        edit(org, dietary, {
          label: dietary.label,
          type: 'pick_several',
          required: false,
          choices: dietary.choices.slice(0, 2),
        }),
    ],
    [
      'that no longer fits its question',
      (org, { dietary }) =>
        edit(org, dietary, { label: dietary.label, type: 'short_text', required: false }),
    ],
  ])('refuses an answer %s', async (_, change) => {
    const { org, questions, buyer, lin } = await adasOrder()
    await change(org, questions)

    await expect(save(buyer, org, lin, questions.all('Umbrella'))).rejects.toMatchObject({
      code: 'ANSWERS_OUTDATED',
      defined: true,
    })
    expect(await answersOf(org)).toContainEqual(['Design', 'Initech'])
  })

  it('saves name, email and answers while the Event runs, also on a ticket bought since', async () => {
    const { org, questions, buyer, lin } = await adasOrder()
    await moveEvent(org.owner, org.id, running)
    const late = await signedInPerson('Late')
    const zoe = { name: 'Zoe', email: guestEmail('zoe') }
    const answers = [questions.required('Hooli')]
    await order(late, org.code, [
      {
        ticketTypeId: org.ticketTypeId,
        admits: wholeEvent,
        quantity: 1,
        attendees: [zoe],
        answers,
      },
    ])

    await save(buyer, org, lin, questions.all('Umbrella'), {
      name: 'Max',
      email: guestEmail('max'),
    })
    await save(late, org, await ticketNamed(late, org, 'Zoe'), questions.all('Stark'), {
      name: 'Yan',
      email: guestEmail('yan'),
    })

    await ticketNamed(buyer, org, 'Max')
    await ticketNamed(late, org, 'Yan')
    expect(await answersOf(org)).toEqual([
      ['Acme', 'Design'],
      ['Code', 'Stark', 'Vegan', 'Vegetarian'],
      ['Code', 'Umbrella', 'Vegan', 'Vegetarian'],
      ['Design', 'Globex'],
    ])
  })

  it.each<[string, string, (org: PublishedOrg, buyer: ORPCContext, id: string) => unknown]>([
    [
      'REGISTRATION_CLOSED',
      'the Event is Cancelled, even with the ticket checked in',
      async (org, _, id) => {
        await markCheckedIn(org.owner, id)
        await cancelEvent(org.owner, org, org.current.version)
      },
    ],
    [
      'REGISTRATION_CLOSED',
      'the Event has ended, even with the ticket cancelled',
      async (org, buyer, id) => {
        await cancelTicket(buyer, org.code, id)
        await moveEvent(org.owner, org.id, past)
      },
    ],
    ['TICKET_CHECKED_IN', 'it is checked in', (org, _, id) => markCheckedIn(org.owner, id)],
    [
      'TICKET_NOT_EDITABLE',
      'it is cancelled',
      (org, buyer, id) => cancelTicket(buyer, org.code, id),
    ],
  ])('is refused with %s when %s, before a stale version, and shows no answers', async (code, _, arrange) => {
    const { org, questions, buyer, lin } = await adasOrder()
    await save(buyer, org, lin, questions.required('Umbrella'))
    await arrange(org, buyer, lin.id)

    await expect(save(buyer, org, lin, questions.required('Mine'))).rejects.toMatchObject({
      code,
      defined: true,
    })

    const found = (await ticketsOf(buyer, org)).find(({ id }) => id === lin.id)
    expect(found).toMatchObject({ edit: null })
    expect((await rowOf(org, lin.id))?.version).toBe(1)
  })

  it('is refused for a stale version, before anything about the answers', async () => {
    const { org, questions, buyer, lin } = await adasOrder()
    await save(buyer, org, lin, questions.required('Umbrella'))

    await expect(save(buyer, org, lin, [])).rejects.toMatchObject({
      code: 'REGISTRATION_CONFLICT',
      defined: true,
    })
    expect(await answersOf(org)).toContainEqual(['Design', 'Umbrella'])
  })
})

describe("the questions in a guest's ticket email", () => {
  const line = 'Acme has questions for you'
  const grace = guestNamed('Grace')

  /** Ada's named ticket for Grace, bought with `answers` once `arrange` ran on the Event. */
  async function namedWhileBuying(
    answers: (questions: Awaited<ReturnType<typeof ask>>) => TicketAnswer[],
    arrange?: (org: PublishedOrg) => Promise<unknown>,
  ) {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const questions = await ask(org)
    await arrange?.(org)
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }
    const own = { name: 'Ada', email: await emailOf(buyer) }
    await order(buyer, org.code, [
      {
        ticketTypeId: org.ticketTypeId,
        admits: wholeEvent,
        quantity: 2,
        attendees: [own, grace],
        answers: [questions.required('Initech'), answers(questions)],
      },
    ])
    return { org, questions, mailer, buyer, buyerEmail: own.email }
  }

  function bodiesTo(mailer: InMemoryMailer, email: string) {
    const [sent, ...more] = sentTo(mailer, email)
    expect(more).toEqual([])
    return { text: sent?.text ?? '', html: sent?.html ?? '' }
  }

  /** Gives Ada's ticket for `name` to `to`, leaving its answers as they are. */
  async function rename(
    buyer: ORPCContext,
    org: AskingOrg,
    name: string,
    to: { name: string; email: string },
  ) {
    const { tickets } = await call(event.getTickets, { code: org.code }, { context: buyer })
    const ticket = tickets.find(({ attendeeName }) => attendeeName === name)
    if (!ticket?.edit) throw new Error(`No ticket of ${name} to edit`)
    const { version, answers } = ticket.edit
    await call(
      event.editTicket,
      { code: org.code, registrationId: ticket.id, version, answers, attendee: to },
      { context: buyer },
    )
  }

  it('are one line with a link, and never an answer or in the email to the Buyer', async () => {
    const { org, mailer, buyerEmail } = await namedWhileBuying(({ required }) => required('Globex'))

    const { text, html } = bodiesTo(mailer, grace.email)
    expect(text).toContain(line)
    expect(html).toContain(line)
    expect(html).toMatch(
      new RegExp(
        `<a href="http://localhost:3000/my-tickets[?]event=${org.eventSlug}"(?:(?!</a>)[^])*Answer the questions`,
      ),
    )
    expect(text).not.toContain('until the end of')
    expect(bodiesTo(mailer, buyerEmail).text).not.toContain(line)
    expect(mailer.sent).toHaveLength(2)
    expect(JSON.stringify(mailer.sent)).not.toMatch(/Initech|Globex|Design|Which track/)
  })

  it('say until when, on an Event with a closing day', async () => {
    const { mailer } = await namedWhileBuying(
      ({ required }) => required('Globex'),
      (org) => closeDetails(org, 7),
    )

    expect(bodiesTo(mailer, grace.email).text).toMatch(
      new RegExp(`${line}\\s+Answer by the end of Wednesday 13 May[.]`),
    )
  })

  it('are left out when every one is answered', async () => {
    const { mailer } = await namedWhileBuying(({ all }) => all('Globex'))

    expect(bodiesTo(mailer, grace.email).text).not.toContain(line)
    expect(JSON.stringify(mailer.sent)).not.toMatch(/Globex|Vegan|Vegetarian/)
  })

  it('are left out once details close', async () => {
    const { mailer } = await namedWhileBuying(
      ({ required }) => required('Globex'),
      async (org) => {
        await moveEvent(org.owner, org.id, inThreeDays())
        await closeDetails(org, 7)
      },
    )

    expect(bodiesTo(mailer, grace.email).text).not.toContain(line)
  })

  it("are left out when only the same Org's other Event has any", async () => {
    const org = await orgWithPublishedEvent({ namedTickets: true })
    const other = await call(
      event.create,
      { orgSlug: org.slug, event: summit },
      { context: org.owner },
    )
    await ask({ ...org, code: other.shortCode, id: other.id })
    const mailer = new InMemoryMailer()
    const buyer = { ...(await signedInPerson('Ada')), mailer }

    await order(buyer, org.code, [
      { ticketTypeId: org.ticketTypeId, admits: wholeEvent, quantity: 1, attendees: [grace] },
    ])

    expect(bodiesTo(mailer, grace.email).text).not.toContain(line)
  })

  it('are read from the ticket when it is given to someone else, and left out when it is claimed', async () => {
    const { org, mailer, buyer } = await namedWhileBuying(({ all }) => all('Globex'))

    mailer.clear()
    await rename(buyer, org, 'Grace', { name: 'Lin', email: guestEmail('lin') })
    expect(bodiesTo(mailer, guestEmail('lin')).text).not.toContain(line)

    // Required, and asked after the ticket was bought.
    await addPresetQuestion(org.owner, org, 'job_title')
    const max = newSignUp('Max')
    await rename(buyer, org, 'Lin', { name: 'Max', email: max.email })
    expect(bodiesTo(mailer, max.email).text).toContain(line)
    expect(JSON.stringify(mailer.sent)).not.toMatch(/Globex|Vegan|Vegetarian/)

    const services = createTestAuth()
    const headers = await signUpVerifiedAndSignIn(services.auth, services.mailer, max)
    await call(event.getTickets, { code: org.code }, { context: testContext(services, headers) })
    const claimed = sentTo(services.mailer, max.email).find(({ subject }) =>
      subject.startsWith('Your new ticket code'),
    )
    expect(claimed?.text).toContain('Here is your new code')
    expect(claimed?.text).not.toContain(line)
  })

  it('are the ones there when a paid Order completes', async () => {
    const org = await orgWithPaidTicketType({ namedTickets: true })
    const buyer = await signedInPerson('Ada')
    const { checkoutId } = await buy(buyer, org, {
      tickets: [
        { ticketTypeId: org.paidTicketTypeId, admits: wholeEvent, quantity: 1, attendees: [grace] },
      ],
    })
    await addPresetQuestion(org.owner, org, 'dietary')
    const mailer = new InMemoryMailer()

    await deliverStripeWebhook(checkoutCompleted(org.accountId, checkoutId), mailer)

    expect(bodiesTo(mailer, grace.email).text).toContain(line)
    expect(bodiesTo(mailer, await emailOf(buyer)).text).not.toContain(line)
  })
})
