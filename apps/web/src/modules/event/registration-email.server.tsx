import {
  type CancelledRegistration,
  type EmailMessage,
  type Event,
  type EventChange,
  icsCalendar,
  type MessageToEach,
  type OrderTicket,
  type RegisteredEvent,
} from '@venuta/core'
import { toBuffer } from 'qrcode'
import type { ReactNode } from 'react'
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
  Img,
  Link,
  Preview,
  render,
  Text,
} from 'react-email'
import { sender } from '#/lib/email-sender'
import { formatInZone } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'

function eventUrl(slug: string, baseUrl: string) {
  return new URL(`/events/${slug}`, baseUrl).toString()
}

function ticketsUrl(slug: string, baseUrl: string) {
  return new URL(`/my-tickets?event=${slug}`, baseUrl).toString()
}

type Location = Event['location']

/** Where `location` is, as one line. */
function placeOf(location: Location) {
  return location.kind === 'online' ? location.url : `${location.venueName}, ${location.address}`
}

/** `event` as an .ics file. The same UID and a growing SEQUENCE make a calendar app update its entry. */
function calendarFile(
  event: Pick<
    Event,
    'id' | 'title' | 'description' | 'startsAt' | 'endsAt' | 'version' | 'slug' | 'location'
  >,
  baseUrl: string,
) {
  const content = icsCalendar({
    uid: `${event.id}@${new URL(baseUrl).host}`,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: placeOf(event.location),
    url: ticketsUrl(event.slug, baseUrl),
    stamp: new Date(),
    sequence: event.version,
  })
  return { filename: `${event.slug}.ics`, contentType: 'text/calendar', content }
}

/** The shell every Event email shares: the Event's title and `intro`, then `children`. */
function EventEmailFrame({
  event,
  intro,
  children,
}: {
  event: { title: string }
  intro: string
  children: ReactNode
}) {
  return (
    <Html>
      <Head />
      <Preview>{intro}</Preview>
      <Body style={{ fontFamily: 'sans-serif' }}>
        <Container>
          <Heading as="h1">{event.title}</Heading>
          <Text>{intro}</Text>
          {children}
        </Container>
      </Body>
    </Html>
  )
}

/** When the Event starts, in its own zone. */
function EventStart({ event }: { event: { startsAt: Date; timeZone: string } }) {
  return (
    <Text>{m.registration_email_when({ time: formatInZone(event.startsAt, event.timeZone) })}</Text>
  )
}

function holderOf(ticket: OrderTicket) {
  return ticket.own ? m.registration_yours() : (ticket.attendeeName ?? m.attendees_unnamed())
}

async function codeOf(ticket: OrderTicket, number: number, token: string | null | undefined) {
  if (!token) return undefined
  return {
    image: { contentId: `ticket-${number}`, content: await toBuffer(token, { scale: 6 }) },
    label: m.registration_ticket_code_label({
      ticket: number,
      type: ticket.ticketType,
      holder: holderOf(ticket),
    }),
  }
}

type TicketCodeImage = NonNullable<Awaited<ReturnType<typeof codeOf>>>

function TicketCode({ code }: { code: TicketCodeImage }) {
  return <Img src={`cid:${code.image.contentId}`} alt={code.label} width={200} height={200} />
}

/**
 * Confirms a Registration, with the Event as an .ics file for the attendee's
 * calendar, and a link to the invoice when Stripe issued one for it.
 */
export async function registrationEmail({
  to,
  event,
  tickets,
  codes,
  paid,
  invoicedRegistrationId,
  baseUrl,
}: {
  to: string
  event: RegisteredEvent
  tickets: OrderTicket[]
  codes: ReadonlyMap<string, string | null>
  paid: boolean
  invoicedRegistrationId: string | null
  baseUrl: string
}): Promise<EmailMessage> {
  const url = ticketsUrl(event.slug, baseUrl)
  const guestsOnly =
    !tickets.some((ticket) => ticket.own) && tickets.some((ticket) => ticket.attendeeEmail)
  const subject = guestsOnly
    ? m.registration_order_subject({ title: event.title })
    : m.registration_email_subject({ title: event.title })
  const coded = await Promise.all(
    tickets.map(async (ticket, index) => ({
      ...ticket,
      code: await codeOf(ticket, index + 1, codes.get(ticket.id)),
    })),
  )
  const email = (
    <RegistrationEmail
      guestsOnly={guestsOnly}
      event={event}
      paid={paid}
      tickets={coded}
      place={placeOf(event.location)}
      url={url}
      invoiceUrl={
        invoicedRegistrationId &&
        new URL(`/registrations/${invoicedRegistrationId}/invoice`, baseUrl).toString()
      }
    />
  )
  const images = coded.flatMap(({ code }) => (code ? [code.image] : []))
  return {
    from: sender,
    to: [{ email: to }],
    subject,
    html: await render(email),
    text: await render(email, { plainText: true }),
    ...(guestsOnly ? {} : { attachments: [calendarFile(event, baseUrl)] }),
    ...(images.length ? { inlineImages: images } : {}),
  }
}

function RegistrationEmail({
  guestsOnly,
  event,
  paid,
  tickets,
  place,
  url,
  invoiceUrl,
}: {
  event: RegisteredEvent
  paid: boolean
  tickets: (OrderTicket & { code: TicketCodeImage | undefined })[]
  place: string
  url: string
  invoiceUrl: string | null
  guestsOnly: boolean
}) {
  const { location } = event
  const intro = guestsOnly
    ? m.registration_order_subject({ title: event.title })
    : m.registration_email_intro({ title: event.title })
  return (
    <EventEmailFrame event={event} intro={intro}>
      <ol>
        {tickets.map((ticket) => (
          <li key={ticket.id}>
            {ticket.ticketType} · {holderOf(ticket)}
            {ticket.code ? (
              <>
                <br />
                <TicketCode code={ticket.code} />
              </>
            ) : null}
          </li>
        ))}
      </ol>
      {tickets.some((ticket) => ticket.code) ? (
        <Text>{m.registration_ticket_codes_hint()}</Text>
      ) : null}
      <EventStart event={event} />
      {guestsOnly ? null : location.kind === 'online' ? (
        <Text>
          {m.registration_email_join()} <Link href={location.url}>{location.url}</Link>
        </Text>
      ) : (
        <Text>{m.registration_email_where({ place })}</Text>
      )}
      <Button href={url}>{m.registration_view_tickets()}</Button>
      <Text>{url}</Text>
      {guestsOnly ? null : <Text>{m.registration_email_calendar()}</Text>}
      {invoiceUrl ? (
        <Text>
          {m.registration_email_invoice()} <Link href={invoiceUrl}>{invoiceUrl}</Link>
        </Text>
      ) : null}
      {paid || tickets.some((ticket) => ticket.own) ? (
        <Text>{paid ? m.registration_paid_cancel() : m.registration_email_cancel()}</Text>
      ) : null}
      <Text>
        {m.registration_email_support()}{' '}
        <Link href={`mailto:${event.supportEmail}`}>{event.supportEmail}</Link>
      </Text>
    </EventEmailFrame>
  )
}

export async function namedTicketEmail({
  to,
  event,
  buyer,
  baseUrl,
  ticket,
}: {
  to: string
  event: Pick<RegisteredEvent, 'slug' | 'title' | 'startsAt' | 'timeZone'>
  buyer: string | null
  baseUrl: string
  ticket: OrderTicket & { number: number; token: string | null }
}): Promise<EmailMessage> {
  const code = await codeOf(ticket, ticket.number, ticket.token)
  const url = ticketsUrl(event.slug, baseUrl)
  const email = (
    <EventEmailFrame
      event={event}
      intro={
        buyer === null
          ? m.replacement_ticket_intro({ title: event.title })
          : code
            ? m.named_ticket_code_intro({ buyer, title: event.title })
            : m.named_ticket_intro({ buyer, title: event.title })
      }
    >
      <EventStart event={event} />
      {code ? (
        <>
          <Text>
            {ticket.ticketType} · {holderOf(ticket)}
          </Text>
          <TicketCode code={code} />
          {buyer !== null ? <Text>{m.named_ticket_claim_hint()}</Text> : null}
        </>
      ) : null}
      <Button href={url}>{m.registration_view_tickets()}</Button>
      <Text>{url}</Text>
    </EventEmailFrame>
  )
  return {
    from: sender,
    to: [{ email: to }],
    subject:
      buyer === null
        ? m.replacement_ticket_subject({ title: event.title })
        : m.named_ticket_subject({ title: event.title }),
    html: await render(email),
    text: await render(email, { plainText: true }),
    ...(code ? { inlineImages: [code.image] } : {}),
  }
}

/**
 * Tells a ticket's holder that the organizers, or the Buyer `cancelledBy`, cancelled it,
 * and for a paid one that the organizer handles refunds.
 */
export async function registrationCancelledEmail({
  to,
  event,
  paid,
  cancelledBy,
  baseUrl,
}: CancelledRegistration & { baseUrl: string }): Promise<EmailMessage> {
  const url = to.hasTickets ? ticketsUrl(event.slug, baseUrl) : eventUrl(event.slug, baseUrl)
  const intro =
    cancelledBy === null
      ? m.registration_cancelled_email_intro({ title: event.title })
      : m.registration_cancelled_email_by_buyer({ buyer: cancelledBy, title: event.title })
  const email = (
    <EventEmailFrame event={event} intro={intro}>
      <EventStart event={event} />
      {paid ? <Text>{m.registration_cancelled_email_refund()}</Text> : null}
      <Text>{m.registration_cancelled_email_again()}</Text>
      <Button href={url}>
        {to.hasTickets ? m.registration_view_tickets() : m.registration_email_view()}
      </Button>
      <Text>{url}</Text>
    </EventEmailFrame>
  )
  return {
    from: sender,
    to: [{ email: to.email }],
    subject: m.registration_cancelled_email_subject({ title: event.title }),
    html: await render(email),
    text: await render(email, { plainText: true }),
  }
}

/**
 * Tells attendees the organizers cancelled the Event, and with it their
 * Registration, and holders of a `paid` one that the organizer handles refunds.
 */
export async function eventCancelledEmail({
  event,
  paid,
  hasTickets,
  baseUrl,
}: {
  event: Event
  paid: boolean
  hasTickets: boolean
  baseUrl: string
}): Promise<MessageToEach> {
  const url = hasTickets ? ticketsUrl(event.slug, baseUrl) : eventUrl(event.slug, baseUrl)
  const intro = m.event_cancelled_email_intro({ title: event.title })
  const email = (
    <EventEmailFrame event={event} intro={intro}>
      <EventStart event={event} />
      <Text>{m.event_cancelled_email_registration()}</Text>
      {paid ? <Text>{m.registration_cancelled_email_refund()}</Text> : null}
      <Button href={url}>
        {hasTickets ? m.registration_view_tickets() : m.registration_email_view()}
      </Button>
      <Text>{url}</Text>
    </EventEmailFrame>
  )
  return {
    from: sender,
    subject: m.event_cancelled_email_subject({ title: event.title }),
    html: await render(email),
    text: await render(email, { plainText: true }),
  }
}

/** `times` as a range in their zone, named by its IANA id: an offset alone can't tell zones apart. */
function timeRange(times: { startsAt: Date; endsAt: Date; timeZone: string }) {
  return m.event_email_time_range({
    starts: formatInZone(times.startsAt, times.timeZone),
    ends: formatInZone(times.endsAt, times.timeZone),
    zone: times.timeZone,
  })
}

/**
 * Tells attendees how the Event's times or location changed, old and new, with
 * a calendar file that updates the entry their Registration email added.
 */
export async function eventUpdatedEmail({
  event,
  change,
  baseUrl,
}: {
  event: Event
  change: EventChange
  baseUrl: string
}): Promise<MessageToEach> {
  const url = ticketsUrl(event.slug, baseUrl)
  const intro = m.event_updated_email_intro({ title: event.title })
  const email = (
    <EventEmailFrame event={event} intro={intro}>
      {change.timesBefore ? (
        <Text>
          {m.event_updated_email_when({
            before: timeRange(change.timesBefore),
            after: timeRange(event),
          })}
        </Text>
      ) : null}
      {change.locationBefore ? (
        <Text>
          {m.event_updated_email_where({
            before: placeOf(change.locationBefore),
            after: placeOf(event.location),
          })}
        </Text>
      ) : null}
      <Button href={url}>{m.registration_view_tickets()}</Button>
      <Text>{url}</Text>
      <Text>{m.event_updated_email_calendar()}</Text>
    </EventEmailFrame>
  )
  return {
    from: sender,
    subject: m.event_updated_email_subject({ title: event.title }),
    html: await render(email),
    text: await render(email, { plainText: true }),
    attachments: [calendarFile(event, baseUrl)],
  }
}
