import type {
  CancelledRegistration,
  EmailMessage,
  Event,
  EventChange,
  MessageToEach,
  OrderTicket,
  RegisteredEvent,
} from '@venuta/core'
import { toBuffer } from 'qrcode'
import type { ReactElement, ReactNode } from 'react'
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
import {
  EmailButton,
  EmailFrame,
  EmailHeading,
  type EmailOrg,
  EmailSmallText,
  EmailText,
  renderEmail,
  withMarkup,
} from '#/lib/email.server'
import { sender } from '#/lib/email-sender'
import { calendarFile, placeOf, ticketsUrl } from '#/modules/event/calendar-file'
import { formatDay, formatFullDay, formatInZone } from '#/modules/event/wall-clock'
import { startOf, WhenRow, WhereRow } from '#/modules/event/when-and-where.server'
import { m } from '#/paraglide/messages'

function eventUrl(slug: string, baseUrl: string) {
  return new URL(`/events/${slug}`, baseUrl).toString()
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
  questions,
  baseUrl,
  ticket,
}: {
  to: string
  event: Pick<RegisteredEvent, 'slug' | 'title' | 'startsAt' | 'timeZone'>
  buyer: string | null
  /** Set while the guest has questions to answer, with the last day they can, if one is set. */
  questions: { lastDay: string | null } | undefined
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
      {questions ? (
        <Text>
          {questions.lastDay === null
            ? m.named_ticket_questions()
            : m.named_ticket_questions_until({ day: formatDay(questions.lastDay, 'long') })}{' '}
          <Link href={url}>{m.named_ticket_answer()}</Link>
        </Text>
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

/** Tells a ticket's holder that the Org, or the Buyer `cancelledBy`, cancelled it. */
export async function registrationCancelledEmail({
  to,
  event,
  org,
  paid,
  cancelledBy,
  baseUrl,
}: CancelledRegistration & { baseUrl: string }): Promise<EmailMessage> {
  const intro = m.ticket_cancelled_email_intro({
    by: cancelledBy ?? org.name,
    title: event.title,
    day: formatFullDay(event.startsAt, event.timeZone),
  })
  const message = await eventMessage(
    org,
    m.ticket_cancelled_email_subject({ title: event.title }),
    <EmailFrame
      preview={
        event.inPerson
          ? m.ticket_cancelled_email_preview()
          : m.ticket_cancelled_email_preview_online()
      }
      org={org}
    >
      <EmailHeading>{m.ticket_cancelled_email_title()}</EmailHeading>
      <EmailText>
        {intro}
        {event.inPerson ? ` ${m.ticket_cancelled_email_code()}` : null}
      </EmailText>
      {paid ? <RefundText org={org} refund={m.ticket_cancelled_email_refund} /> : null}
      <EmailSmallText>
        {withMarkup(
          cancelledBy === null
            ? m.ticket_cancelled_email_mistake.parts()
            : m.ticket_cancelled_email_mistake_by_buyer.parts({ buyer: cancelledBy }),
          eventUrl(event.slug, baseUrl),
        )}
      </EmailSmallText>
    </EmailFrame>,
  )
  return { ...message, to: [{ email: to.email }] }
}

/** Tells attendees the Org cancelled the Event, and with it their tickets. */
export function eventCancelledEmail({
  event,
  org,
  paid,
}: {
  event: Event
  org: EmailOrg
  paid: boolean
}): Promise<MessageToEach> {
  const title = m.event_cancelled_email_title({ title: event.title })
  const day = formatFullDay(event.startsAt, event.timeZone)
  return eventMessage(
    org,
    title,
    <EmailFrame preview={m.event_cancelled_email_preview({ day })} org={org}>
      <EmailHeading>{title}</EmailHeading>
      <EmailText>{m.event_cancelled_email_intro({ org: org.name, day })}</EmailText>
      {paid ? <RefundText org={org} refund={m.event_cancelled_email_refund} /> : null}
      <EmailSmallText>{m.event_cancelled_email_calendar()}</EmailSmallText>
    </EmailFrame>,
  )
}

/** Who refunds a paid ticket, and how to reach them. */
function RefundText({
  org,
  refund,
}: {
  org: EmailOrg
  refund: typeof m.event_cancelled_email_refund | typeof m.ticket_cancelled_email_refund
}) {
  return (
    <EmailText>
      {withMarkup(
        refund.parts({ org: org.name, email: org.supportEmail }),
        `mailto:${org.supportEmail}`,
      )}
    </EmailText>
  )
}

/**
 * Tells attendees how the Event's times or location changed, new and old, with
 * a calendar file that updates the entry their Registration email added.
 */
export async function eventUpdatedEmail({
  event,
  org,
  change: { timesBefore, locationBefore },
  baseUrl,
}: {
  event: Omit<Event, 'coverKey' | 'bannerKey'> & { coverUrl: string | null }
  org: EmailOrg
  change: EventChange
  baseUrl: string
}): Promise<MessageToEach> {
  const { title, location } = event
  const changed = timesBefore && locationBefore ? 'both' : timesBefore ? 'time' : 'place'
  const time = startOf(event)
  const message = await eventMessage(
    org,
    m.event_changed_email_subject({ changed, title }),
    <EmailFrame
      preview={
        location.kind === 'online'
          ? m.event_changed_email_preview_online({ changed, time })
          : m.event_changed_email_preview({ changed, time, place: location.venueName })
      }
      coverUrl={event.coverUrl}
      org={org}
    >
      <EmailHeading>{m.event_changed_email_title({ changed, title })}</EmailHeading>
      <EmailText>{m.event_changed_email_intro()}</EmailText>
      {timesBefore ? <WhenRow times={event} before={timesBefore} /> : null}
      {locationBefore ? <WhereRow location={location} before={locationBefore} /> : null}
      <EmailButton href={ticketsUrl(event.slug, baseUrl)}>
        {m.event_changed_email_view()}
      </EmailButton>
      <EmailSmallText>{m.event_changed_email_calendar()}</EmailSmallText>
    </EmailFrame>,
  )
  return { ...message, attachments: [calendarFile(event, baseUrl)] }
}

/** A message about one of the Org's Events, which replies to the Org. */
async function eventMessage(org: EmailOrg, subject: string, email: ReactElement) {
  return {
    from: sender,
    replyTo: { email: org.supportEmail },
    subject,
    ...(await renderEmail(email)),
  }
}
