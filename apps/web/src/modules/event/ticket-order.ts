import { isDefinedError } from '@orpc/client'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { TicketAttendee } from '@venuta/core/rules'
import { useRef, useState } from 'react'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { useBuyerSignIn } from '#/modules/event/buyer-sign-in'
import { invalidateRegistration } from '#/modules/event/event.queries'
import { priceLabel } from '#/modules/event/price'
import { useTicketAttendees } from '#/modules/event/ticket-attendees'
import type { Stack } from '#/modules/event/ticket-stack'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export type PublishedEventPage = Awaited<ReturnType<typeof client.event.getPublished>>

export type EventStack = Stack<PublishedEventPage['event']['ticketTypes'][number]>

type Viewer = NonNullable<PublishedEventPage['viewer']>

/** Whether the viewer has something at this Event to know about before buying more. */
export function hasHistory({ registered, paymentPending, cancelled, hasTickets }: Viewer) {
  return registered || paymentPending || cancelled || hasTickets
}

export type TicketOrder = ReturnType<typeof useTicketOrder>

/**
 * The Order being made on an Event's page, from choosing tickets to registering or going to
 * Checkout: its quantities, Attendees and options, the step it is at and what the server refused.
 */
export function useTicketOrder({ event, viewer }: PublishedEventPage, stack: EventStack) {
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<Record<string, number>>({})
  const [details, setDetails] = useState<Record<string, TicketAttendee>>({})
  // The URL itself, so terms that change while the page is open aren't accepted unseen.
  const [acceptedTermsUrl, setAcceptedTermsUrl] = useState<string | null>(null)
  const [needsInvoice, setNeedsInvoice] = useState(false)
  const [continued, setContinued] = useState<'signedIn' | 'signedOut' | null>(null)
  const signIn = useBuyerSignIn()
  const [checkedTerms, setCheckedTerms] = useState(false)
  // What the Buyer saw each Ticket Type cost when they sent the Order.
  const [sentPrices, setSentPrices] = useState<Record<string, number>>({})
  const termsBox = useRef<HTMLInputElement>(null)
  const { data: buyer } = useQuery({
    ...orpc.me.queryOptions(),
    enabled: !!viewer && event.namedTickets,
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
        setContinued(null)
        toCheckout(result)
      },
    }),
  )
  const startAgain = useMutation(
    orpc.event.startCheckoutAgain.mutationOptions({ onSettled, onSuccess: toCheckout }),
  )
  const pending = register.isPending || startAgain.isPending

  const canChoose = !viewer?.paymentPending
  const available = event.ticketTypes.filter(
    (type) => !type.soldOut && (!viewer?.registered || type.priceCents === 0),
  )
  const defaultQuantity = available.length === 1 && !viewer?.registered ? 1 : 0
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

  const seats =
    event.namedTickets && viewer
      ? lines.flatMap(({ type: { id, name, look }, quantity }) =>
          Array.from({ length: quantity }, (_, index) => ({
            key: `${id}-${index}`,
            ticketTypeId: id,
            type: name,
            look,
          })),
        )
      : []
  const untouched = !viewer?.registered && seats.every(({ key }) => !details[key])
  const namedTickets = seats.map((seat, index) => {
    const prefill = untouched && index === 0 ? buyer : null
    return {
      ...seat,
      attendee: details[seat.key] ?? { name: prefill?.name ?? '', email: prefill?.email ?? '' },
    }
  })
  const attendees = useTicketAttendees(namedTickets, ({ ticketTypeId }) =>
    stack.choose(ticketTypeId),
  )

  const termsUrl = paid ? event.org.termsUrl : null
  const acceptedTerms = termsUrl !== null && acceptedTermsUrl === termsUrl

  const repriced =
    isCode(register.error, 'TERMS_NOT_ACCEPTED') || isCode(register.error, 'EVENT_CONFLICT')
      ? event.ticketTypes.filter(
          ({ id, priceCents }) => (sentPrices[id] ?? priceCents) !== priceCents,
        )
      : []
  // Refusals that only another choice of tickets settles.
  const refusedChoice =
    repriced.length > 0 ||
    ['SOLD_OUT', 'EVENT_CONFLICT', 'ALREADY_REGISTERED'].some((code) =>
      isCode(register.error, code),
    )
  // Signing in can show that they already have a ticket or an unfinished payment.
  const learnedHistory = continued === 'signedOut' && !!viewer && hasHistory(viewer)
  const beyondTickets = continued && count > 0 && !refusedChoice && !learnedHistory
  const step =
    continued && signIn.signingUp
      ? 'signIn'
      : !beyondTickets
        ? 'tickets'
        : viewer
          ? 'details'
          : 'signIn'
  const isLast =
    step === 'details' ||
    (step === 'tickets' && !!viewer && !event.namedTickets && !signIn.signingUp)

  const registerError = errorMessage(register.error)
  const error = repriced.length
    ? repriced
        .map(({ name, priceCents }) =>
          m.registration_price_changed({
            ticketType: name,
            price: priceLabel(priceCents, event.currency),
          }),
        )
        .join(' ')
    : ((attendees.refusedTicket ? null : registerError) ?? errorMessage(startAgain.error))

  function clearProblems() {
    register.reset()
    startAgain.reset()
    attendees.reset()
    setCheckedTerms(false)
  }

  /** Keeps every Attendee as shown, so a prefilled one stays on its ticket when others are added. */
  function keepAttendees(change: Record<string, TicketAttendee> = {}) {
    const shown = Object.fromEntries(namedTickets.map(({ key, attendee }) => [key, attendee]))
    setDetails({ ...details, ...shown, ...change })
  }

  function send() {
    if (!viewer || !attendees.check()) return
    if (termsUrl !== null && !acceptedTerms) {
      setCheckedTerms(true)
      termsBox.current?.focus()
      return
    }
    startAgain.reset()
    // Sending clears a refusal, which may be all that keeps the Buyer at this step.
    setContinued(step === 'details' ? 'signedIn' : null)
    setSentPrices(Object.fromEntries(lines.map(({ type }) => [type.id, type.priceCents])))
    register.mutate(
      {
        code: event.shortCode,
        tickets: lines.map(({ type: { id }, quantity }) => ({
          ticketTypeId: id,
          quantity,
          attendees: event.namedTickets
            ? namedTickets
                .filter(({ ticketTypeId }) => ticketTypeId === id)
                .map(({ attendee }) => attendee)
            : undefined,
        })),
        additional: viewer.registered,
        acceptedTermsUrl: termsUrl,
        needsInvoice: paid && needsInvoice,
      },
      {
        onError: (refused) => {
          if (
            !isDefinedError(refused) ||
            (refused.code !== 'ATTENDEE_DUPLICATE' && refused.code !== 'ATTENDEE_REQUIRED')
          )
            return
          const ticket = namedTickets[refused.data.ticket - 1]
          if (ticket) attendees.refuse(ticket)
        },
      },
    )
  }

  return {
    step,
    signIn,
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
      setContinued(null)
      clearProblems()
      if (quantity > (quantities[id] ?? 0)) stack.add(id)
    },
    /** Goes to the next step, or from the last one registers or opens Checkout. */
    next() {
      if (pending || !count) return
      if (isLast) return send()
      clearProblems()
      // Signing in can change the default quantity, so it becomes a choice.
      setSelected(quantities)
      setContinued(viewer ? 'signedIn' : 'signedOut')
      if (attendees.openTicket) stack.choose(attendees.openTicket.ticketTypeId)
    },
    back() {
      if (step === 'signIn' && signIn.back()) return
      // Names the Buyer hasn't seen can still change, as when they sign up.
      if (step === 'details') keepAttendees()
      clearProblems()
      setContinued(null)
    },
    attendees,
    /** The open ticket's Attendee, for its ticket in the stack. */
    shownAttendee:
      step === 'details' && attendees.openTicket
        ? {
            ticketTypeId: attendees.openTicket.ticketTypeId,
            name: attendees.openTicket.attendee.name.trim(),
          }
        : null,
    changeAttendee(key: string, attendee: TicketAttendee) {
      keepAttendees({ [key]: attendee })
      // Changing any ticket can settle it: a duplicate email is on two of them.
      if (attendees.refusedTicket) {
        register.reset()
        attendees.reset()
      }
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
    payAgain: {
      isPending: startAgain.isPending,
      start() {
        register.reset()
        startAgain.mutate({ code: event.shortCode, needsInvoice })
      },
    },
    error,
    unclaimed: isCode(register.error, 'TICKET_UNCLAIMED'),
  }
}
