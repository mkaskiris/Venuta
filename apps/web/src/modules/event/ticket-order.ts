import { isDefinedError } from '@orpc/client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  type Admission,
  coversFewer,
  datedAdmission,
  type TicketAttendee,
} from '@venuta/core/rules'
import { useRef, useState } from 'react'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { type AnswerDraft, type AnswerDrafts, toAnswers } from '#/modules/event/answer-fields'
import { useBuyerSignIn } from '#/modules/event/buyer-sign-in'
import { invalidateRegistration } from '#/modules/event/event.queries'
import { useOrderSessions } from '#/modules/event/order-sessions'
import { priceLabel } from '#/modules/event/price'
import { workingCodeOf } from '#/modules/event/shown-promo-code'
import { companyOf, useTicketAttendees } from '#/modules/event/ticket-attendees'
import { salesText } from '#/modules/event/ticket-sales'
import type { Stack } from '#/modules/event/ticket-stack'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export type PublishedEventPage = Omit<
  Awaited<ReturnType<typeof client.event.getPublished>>,
  'linkPreview'
>

export type EventStack = Stack<PublishedEventPage['event']['ticketTypes'][number]>

type Viewer = NonNullable<PublishedEventPage['viewer']>

/** Whether the viewer has something at this Event to know about before buying more. */
export function hasHistory({ registered, paymentPending, cancelled, hasTickets }: Viewer) {
  return registered || paymentPending || cancelled || hasTickets
}

/** Where the Buyer's own answers are drafted, besides under their ticket's key. */
const ownDrafts = 'own'

/** Where the Buyer's optional answers for ticket `key` of a named Order are drafted. */
const ownDraftsOf = (key: string) => `own:${key}`

export type TicketOrder = ReturnType<typeof useTicketOrder>

/**
 * The Order being made on an Event's page, from choosing tickets to registering or going to
 * Checkout: its quantities, Attendees, answers and options, the step it is at and what the server
 * refused.
 */
export function useTicketOrder({ event, viewer }: PublishedEventPage, stack: EventStack) {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [details, setDetails] = useState<Record<string, TicketAttendee>>({})
  const [drafts, setDrafts] = useState<Record<string, AnswerDrafts>>({})
  // The URL itself, so terms that change while the page is open aren't accepted unseen.
  const [acceptedTermsUrl, setAcceptedTermsUrl] = useState<string | null>(null)
  const [needsInvoice, setNeedsInvoice] = useState(false)
  const [forMe, setForMe] = useState(false)
  // Buying in another tab must not turn a first Order begun here into a repeat one.
  const [asFirst, setAsFirst] = useState(false)
  const [continued, setContinued] = useState<'signedIn' | 'signedOut' | null>(null)
  const signIn = useBuyerSignIn()
  const [checkedTerms, setCheckedTerms] = useState(false)
  // What the Buyer saw each Ticket Type cost when they sent the Order.
  const [sentPrices, setSentPrices] = useState<Record<string, number>>({})
  // A refetch after leaving the ticket step must not replace what the Buyer saw.
  const [chosen, setChosen] = useState<{
    times: { startsAt: string; endsAt: string }
    admits: Record<string, Admission<string>>
  } | null>(null)
  // What the Buyer had seen each Ticket Type admit to when an Order was refused for a change.
  const [refusedAdmits, setRefusedAdmits] = useState<Record<string, Admission<string>>>({})
  const termsBox = useRef<HTMLInputElement>(null)
  const { data: buyer } = useQuery({
    ...orpc.me.queryOptions(),
    enabled: !!viewer,
  })

  // Refused or not, the page may be out of date, so it refetches either way.
  const onSettled = () => invalidateRegistration(queryClient, event.shortCode)
  const toCheckout = ({ checkoutUrl }: { checkoutUrl: string | null }) => {
    if (checkoutUrl) window.location.assign(checkoutUrl)
  }
  const register = useMutation(
    orpc.event.register.mutationOptions({
      onSettled,
      onSuccess: (result) => {
        setSelected({})
        setDetails({})
        setDrafts({})
        setForMe(false)
        setAsFirst(false)
        setContinued(null)
        setRefusedAdmits({})
        sessions.clear()
        toCheckout(result)
      },
    }),
  )
  const startAgain = useMutation(
    orpc.event.startCheckoutAgain.mutationOptions({ onSettled, onSuccess: toCheckout }),
  )
  const pending = register.isPending || startAgain.isPending

  const promoCode = event.promoCode && workingCodeOf(event.promoCode)
  const canChoose = !viewer?.canResumeCheckout
  const repeat = !!viewer?.buysAgain && !asFirst
  const available = event.ticketTypes.filter((type) => type.sales.state === 'on_sale')
  const defaultQuantity = available.length === 1 && !repeat ? 1 : 0
  // Refetched limits also apply to a selection made before another Buyer took a place.
  const quantities = Object.fromEntries(
    (canChoose ? available : []).map((type) => [
      type.id,
      Math.min(selected[type.id] ?? defaultQuantity, type.maxQuantity),
    ]),
  )
  const lines = available.flatMap((type) => {
    const quantity = quantities[type.id] ?? 0
    return quantity ? [{ type, quantity }] : []
  })
  const count = lines.reduce((sum, { quantity }) => sum + quantity, 0)
  const totalCents = lines.reduce((sum, { type, quantity }) => sum + type.priceCents * quantity, 0)
  const paid = totalCents > 0

  const relisted = lines.flatMap(({ type }) => {
    const seen = refusedAdmits[type.id]
    return seen && coversFewer(seen, type.admits, event.sessions) ? [type] : []
  })
  const ordered = lines
    .flatMap(({ type, type: { id, name, look, admits, sessions }, quantity }) =>
      Array.from({ length: quantity }, (_, index) => ({
        key: `${id}-${index}`,
        ticketTypeId: id,
        type: name,
        look,
        admits,
        sessions,
        relisted: relisted.includes(type),
      })),
    )
    .map((seat, index) => ({ ...seat, number: index + 1 }))
  const sessions = useOrderSessions(ordered, event.sessions.length > 0, ({ ticketTypeId }) =>
    stack.choose(ticketTypeId),
  )
  const seats = viewer ? ordered : []
  const untouched = (!viewer?.registered || asFirst) && seats.every(({ key }) => !details[key])
  // An own draft, even a blank one, is the Buyer's answer: it is never filled in again.
  const company = companyOf(event.questions)
  const ownCompany =
    company && buyer?.company ? { [company.id]: { text: buyer.company, choiceIds: [] } } : null
  const hasOwnCompany = !!company && !!drafts[ownDrafts]?.[company.id]
  const attended = seats.map((seat, index) => {
    const prefill = untouched && index === 0 ? buyer : null
    const attendee = event.namedTickets
      ? (details[seat.key] ?? { name: prefill?.name ?? '', email: prefill?.email ?? '' })
      : null
    const own = attendee
      ? attendee.email.trim().toLowerCase() === buyer?.email.toLowerCase()
      : index === 0 && (!repeat || forMe)
    return { ...seat, own, attendee }
  })
  // The Buyer can have several here. Only the first takes the answers that follow them.
  const ownKey = attended.find(({ own }) => own)?.key
  // Optional answers follow the Buyer: another Ticket Type can make a different ticket their own.
  // One made required since still does, until some ticket has its own. One kept on a ticket doesn't.
  const ownOptional = Object.fromEntries(
    event.questions.flatMap(({ id, required }) => {
      const draft = drafts[ownDrafts]?.[id]
      const follows = !required || seats.every(({ key }) => !drafts[key]?.[id])
      const kept = attended.some(({ key, own }) => own && drafts[ownDraftsOf(key)]?.[id])
      return draft && follows && !kept ? [[id, draft]] : []
    }),
  )
  const tickets = attended.map((seat) => {
    const { own } = seat
    const followed = seat.key === ownKey
    return {
      ...seat,
      // Once details are closed, an optional answer can't be added later.
      questions: event.questions.filter(({ required }) => own || required || event.detailsClosed),
      drafts: {
        ...(own && !(followed && hasOwnCompany) ? ownCompany : null),
        ...(followed && seat.attendee ? ownOptional : null),
        ...drafts[seat.key],
        ...(followed && !seat.attendee ? ownOptional : null),
        ...(own ? drafts[ownDraftsOf(seat.key)] : null),
      },
    }
  })
  const toFill = tickets.filter(({ attendee, questions }) => attendee || questions.length)
  const attendees = useTicketAttendees(toFill, ({ ticketTypeId }) => stack.choose(ticketTypeId))

  const termsUrl = paid ? event.org.termsUrl : null
  const acceptedTerms = termsUrl !== null && acceptedTermsUrl === termsUrl

  const repriced =
    isCode(register.error, 'TERMS_NOT_ACCEPTED') || isCode(register.error, 'EVENT_CONFLICT')
      ? event.ticketTypes.filter(
          ({ id, priceCents }) => (sentPrices[id] ?? priceCents) !== priceCents,
        )
      : []
  const promoCodeRefused = [
    'PROMO_CODE_INVALID',
    'PROMO_CODE_ENDED',
    'PROMO_CODE_NOT_STARTED',
    'PROMO_CODE_USED_UP',
  ].some((code) => isCode(register.error, code) || isCode(startAgain.error, code))
  // Refusals that change the prices or that only another choice of tickets settles.
  const refusedChoice =
    repriced.length > 0 ||
    promoCodeRefused ||
    [
      'SOLD_OUT',
      'TICKET_SALES_NOT_STARTED',
      'TICKET_SALES_ENDED',
      'EVENT_CONFLICT',
      'ALREADY_REGISTERED',
      'AGENDA_HIDDEN',
    ].some((code) => isCode(register.error, code))
  // Signing in can show that they already have a ticket or an unfinished payment.
  const learnedHistory = continued === 'signedOut' && !!viewer && hasHistory(viewer)
  // Going on without a ticket the Buyer chose would sell them only part of their Order.
  const dropped =
    continued && canChoose
      ? Object.keys(selected).filter((id) => (selected[id] ?? 0) > (quantities[id] ?? 0))
      : []
  const beyondTickets =
    continued && count > 0 && !dropped.length && !refusedChoice && !learnedHistory
  const step =
    continued && signIn.signingUp
      ? 'signIn'
      : !beyondTickets
        ? 'tickets'
        : sessions.choosing
          ? 'sessions'
          : viewer
            ? 'details'
            : 'signIn'
  const shown =
    step === 'tickets' || !chosen
      ? {
          times: { startsAt: event.startsAt.toISOString(), endsAt: event.endsAt.toISOString() },
          admits: Object.fromEntries(
            lines.map(({ type }) => [type.id, datedAdmission(type.admits, event)]),
          ),
        }
      : chosen
  const sessionsLeft =
    step === 'tickets' ? sessions.asks : step === 'sessions' && sessions.following !== undefined
  const missing = step === 'sessions' ? sessions.missing : 0
  const isLast =
    step === 'details' ||
    (step !== 'signIn' && !sessionsLeft && !!viewer && !toFill.length && !signIn.signingUp)

  const conflicted = isCode(register.error, 'EVENT_CONFLICT')
  const registerError =
    conflicted && relisted.length
      ? relisted.map(({ name }) => m.registration_sessions_changed({ ticketType: name })).join(' ')
      : conflicted &&
          chosen &&
          (chosen.times.startsAt !== shown.times.startsAt ||
            chosen.times.endsAt !== shown.times.endsAt)
        ? m.registration_time_changed()
        : errorMessage(register.error)
  const error = repriced.length
    ? repriced
        .map(({ name, priceCents }) =>
          m.registration_price_changed({
            ticketType: name,
            price: priceLabel(priceCents, event.currency),
          }),
        )
        .join(' ')
    : ((attendees.refusedTicket ? null : registerError) ??
      errorMessage(startAgain.error) ??
      (dropped.length ? dropped.map(droppedText).join(' ') : null))

  function droppedText(id: string) {
    const type = event.ticketTypes.find((type) => type.id === id)
    if (!type) return m.registration_ticket_gone()
    const { name: ticketType, sales, maxQuantity: remaining } = type
    const reason = salesText(sales, event.timeZone)
    if (!reason) return m.registration_places_left({ ticketType, remaining })
    const full = type.sessions.find(
      (session) => session.refusal === 'full' && sessions.hasPicked(id, session.id),
    )
    return full
      ? m.registration_ticket_dropped_full({ ticketType, session: full.title })
      : m.registration_ticket_dropped({ ticketType, reason })
  }

  function clearProblems() {
    register.reset()
    startAgain.reset()
    attendees.reset()
    setCheckedTerms(false)
  }

  /** Keeps every Attendee as shown, so a prefilled one stays on its ticket when others are added. */
  function keepAttendees(change: Record<string, TicketAttendee> = {}) {
    const shown = Object.fromEntries(
      tickets.flatMap(({ key, attendee }) => (attendee ? [[key, attendee]] : [])),
    )
    setDetails({ ...details, ...shown, ...change })
  }

  /** Changing any ticket can settle it: an email that got too many can be on several of them. */
  function settleRefusal() {
    if (!attendees.refusedTicket) return
    register.reset()
    attendees.reset()
  }

  function send() {
    if (!viewer || !attendees.check()) return
    if (termsUrl !== null && !acceptedTerms) {
      setCheckedTerms(true)
      termsBox.current?.focus()
      return
    }
    const order = lines.flatMap(({ type: { id }, quantity }) => {
      const admits = shown.admits[id]
      if (!admits) return []
      const ofType = tickets.filter(({ ticketTypeId }) => ticketTypeId === id)
      return {
        ticketTypeId: id,
        admits,
        quantity,
        attendees: event.namedTickets
          ? ofType.flatMap(({ attendee }) => attendee ?? [])
          : undefined,
        answers: ofType.map((ticket) => toAnswers(ticket.questions, ticket.drafts)),
        sessions: step === 'tickets' ? undefined : sessions.sent(ofType.map(({ key }) => key)),
      }
    })
    // A refetch can bring in a Ticket Type the Buyer never chose, so they choose again.
    if (order.length < lines.length) return setContinued(null)
    startAgain.reset()
    // Sending clears a refusal, which may be all that keeps the Buyer at this step.
    setContinued(step === 'tickets' ? null : 'signedIn')
    setSentPrices(Object.fromEntries(lines.map(({ type }) => [type.id, type.priceCents])))
    register.mutate(
      {
        code: event.shortCode,
        tickets: order,
        times: shown.times,
        repeat,
        forMe,
        acceptedTermsUrl: termsUrl,
        needsInvoice: paid && needsInvoice,
        promoCode,
      },
      {
        onError: (refused) => {
          if (!isDefinedError(refused)) return
          if (refused.code === 'ALREADY_REGISTERED') setAsFirst(false)
          if (refused.code === 'EVENT_CONFLICT') setRefusedAdmits(shown.admits)
          if (
            refused.code === 'SESSION_FULL' ||
            refused.code === 'SESSION_STARTED' ||
            refused.code === 'SESSION_NOT_OFFERED' ||
            refused.code === 'SESSION_MOVED' ||
            refused.code === 'SESSION_COUNT_WRONG'
          )
            return sessions.refuse(ordered[refused.data.ticket - 1])
          if (
            refused.code !== 'ATTENDEE_REQUIRED' &&
            refused.code !== 'GUEST_EMAIL_LIMIT' &&
            refused.code !== 'ANSWER_REQUIRED'
          )
            return
          const ticket = tickets[refused.data.ticket - 1]
          if (!ticket) return
          // What a ticket needs can change while the Buyer is still choosing tickets.
          setContinued('signedIn')
          if (step === 'sessions') sessions.finish()
          attendees.refuse(
            ticket,
            refused.code === 'ANSWER_REQUIRED' ? refused.data.questionId : 'email',
          )
        },
      },
    )
  }

  return {
    step,
    signIn,
    sessions,
    /** How many Sessions the open ticket still needs before going on. */
    missing,
    isLast,
    canChoose,
    available,
    quantities,
    lines,
    count,
    /** Whether the Buyer chose any of them, and not only the page. */
    chosenByBuyer: count > 0 && Object.keys(selected).length > 0,
    totalCents,
    paid,
    pending,
    registering: register.isPending,
    setQuantity(id: string, quantity: number) {
      setSelected({ ...quantities, [id]: quantity })
      setAsFirst(!!viewer && !viewer.buysAgain)
      setContinued(null)
      clearProblems()
      if (quantity > (quantities[id] ?? 0)) stack.add(id)
    },
    /** Another promo code settles what was refused at the old prices. The chosen tickets stay. */
    changePrices() {
      clearProblems()
      // Without the refusal, it would go on to the step the Order was sent from.
      setContinued(null)
    },
    /** Goes to the next step, or from the last one registers or opens Checkout. */
    next() {
      if (pending || !count || missing) return
      setChosen(shown)
      if (step === 'tickets' && !sessions.asks) sessions.skip()
      // The quantities on screen, so signing in or a refetch can't change them unseen.
      if (step === 'tickets') setSelected(quantities)
      if (isLast) return send()
      clearProblems()
      if (step === 'sessions') {
        if (sessions.following) return sessions.open(sessions.following)
        sessions.finish()
      } else {
        setAsFirst(!!viewer && !repeat)
        setContinued(viewer ? 'signedIn' : 'signedOut')
        if (sessions.asks) return sessions.start()
      }
      if (attendees.openTicket) stack.choose(attendees.openTicket.ticketTypeId)
    },
    back() {
      if (step === 'signIn' && signIn.back()) return
      // Names the Buyer hasn't seen can still change, as when they sign up.
      if (step === 'details') keepAttendees()
      clearProblems()
      if (step === 'sessions' && sessions.previous) return sessions.open(sessions.previous)
      if (step !== 'sessions' && sessions.chosen) return sessions.reopen()
      setContinued(null)
    },
    attendees,
    /** Whether the form leaves optional questions of some tickets for later. */
    asksRestLater:
      step === 'details' &&
      tickets.some(({ questions }) => questions.length < event.questions.length),
    /** Whether to say until when details can change. Without questions, the Buyer's own never can. */
    asksDetails:
      step === 'details' &&
      toFill.some(({ own }) => !own || event.questions.length > 0 || event.detailsClosed),
    /** The open ticket's Attendee, for its ticket in the stack. */
    shownAttendee:
      step === 'details' && attendees.openTicket
        ? {
            ticketTypeId: attendees.openTicket.ticketTypeId,
            name: attendees.openTicket.attendee?.name.trim() ?? '',
          }
        : null,
    /** The Sessions picked for the shown ticket of the Ticket Type `id`: the open one, or its first. */
    pickedFor(id: string) {
      const openKey = (step === 'details' ? attendees.openTicket : sessions.openTicket)?.key
      const ofType = sessions.tickets.filter(({ ticketTypeId }) => ticketTypeId === id)
      const ticket = ofType.find(({ key }) => key === openKey) ?? ofType[0]
      return ticket?.choices.filter((choice) => ticket.picked.includes(choice.id)) ?? []
    },
    changeAttendee(key: string, attendee: TicketAttendee) {
      keepAttendees({ [key]: attendee })
      settleRefusal()
    },
    answer(key: string, id: string, draft: AnswerDraft) {
      const own = tickets.some((ticket) => ticket.key === key && ticket.own)
      const required = event.questions.some((question) => question.id === id && question.required)
      const apart = ownDraftsOf(key)
      // The Buyer's own optional answers leave with them, so they are never sent for someone else.
      const slots = [
        ...(!own || required ? [key] : []),
        ...(key === ownKey ? [ownDrafts] : []),
        // An answer there is the one shown, so later ones go there too.
        ...((event.namedTickets && own && !required) || drafts[apart]?.[id] ? [apart] : []),
      ]
      setDrafts((all) => ({
        ...all,
        ...Object.fromEntries(slots.map((slot) => [slot, { ...all[slot], [id]: draft }])),
      }))
      settleRefusal()
    },
    attendeeRefusal: registerError,
    terms:
      termsUrl === null
        ? null
        : {
            url: termsUrl,
            accepted: acceptedTerms,
            missing: checkedTerms && !acceptedTerms,
            box: termsBox,
            accept: (accepted: boolean) => setAcceptedTermsUrl(accepted ? termsUrl : null),
          },
    needsInvoice,
    setNeedsInvoice,
    repeat,
    /** Null where the Order doesn't ask. */
    forMe: repeat && !event.namedTickets && count > 0 ? forMe : null,
    setForMe,
    payAgain: {
      isPending: startAgain.isPending,
      start() {
        register.reset()
        startAgain.mutate({ code: event.shortCode, needsInvoice, promoCode })
      },
    },
    error,
    clearProblems,
    promoCodeRefused,
  }
}
