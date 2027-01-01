import {
  type CancelledRegistration,
  type DeletedSession,
  detailsClosed,
  type EmailMessage,
  type Event,
  type EventChange,
  type MessageToEach,
  type MovedSession,
  type OrderTicket,
  type RegisteredEvent,
  type SessionAudience,
} from '@venuta/core'
import { toBuffer } from 'qrcode'
import type { ReactElement } from 'react'
import {
  EmailBox,
  EmailButton,
  EmailFrame,
  EmailHeading,
  EmailLink,
  type EmailOrg,
  EmailRow,
  EmailSmallText,
  EmailText,
  renderEmail,
  withMarkup,
} from '#/lib/email.server'
import { sender } from '#/lib/email-sender'
import { calendarFile, ticketsUrl } from '#/modules/event/calendar-file'
import { SessionsRow, type TicketSession } from '#/modules/event/email-sessions.server'
import { EmailTicket, type ShownTicket } from '#/modules/event/email-ticket.server'
import { EmailTicketList } from '#/modules/event/email-ticket-list.server'
import { admissionText } from '#/modules/event/ticket-date'
import { formatDay, formatFullDay } from '#/modules/event/wall-clock'
import { startOf, TicketWhenRow, WhenRow, WhereRow } from '#/modules/event/when-and-where.server'
import { m } from '#/paraglide/messages'

function eventUrl(slug: string, baseUrl: string) {
  return new URL(`/events/${slug}`, baseUrl).toString()
}

type EmailedEvent = Pick<
  RegisteredEvent,
  'slug' | 'title' | 'startsAt' | 'endsAt' | 'timeZone' | 'location' | 'org'
> & { coverUrl: string | null }

/** The QR code's `token` of each ticket an email is about, by its id. */
type TicketCodes = ReadonlyMap<string, { token: string | null }>

/** The Sessions each ticket has a place in, by its id, in agenda order. */
type TicketSessions = ReadonlyMap<string, TicketSession[]>

/** A ticket's QR code as an image inside its email, or undefined without a `token`. */
async function codeOf(ticket: ShownTicket & { number?: number }, token: string | null | undefined) {
  if (!token) return undefined
  const contentId = 'ticket-code'
  return {
    image: { contentId, content: await toBuffer(token, { scale: 12 }) },
    src: `cid:${contentId}`,
    label: m.registration_ticket_code_label({
      order: 'none',
      ticket: ticket.number ?? 'none',
      type: ticket.ticketType,
      holder: ticket.own ? m.registration_yours() : (ticket.attendeeName ?? m.attendees_unnamed()),
    }),
  }
}

/** When and where `event` is, then what is `inside` its email: shown beside the subject. */
function previewOf(event: EmailedEvent, inside: string) {
  const time = startOf(event)
  return event.location.kind === 'online'
    ? m.ticket_email_preview_online({ time, inside })
    : m.ticket_email_preview({ time, place: event.location.venueName, inside })
}

/**
 * Confirms an Order to its Buyer, with the Event as an .ics file for their
 * calendar, and a link to the invoice when Stripe issued one for it. One of several tickets shows
 * the Buyer's own and lists the others; `emailed` are those sent to their Attendee.
 */
export async function registrationEmail({
  buyer,
  event,
  tickets,
  emailed,
  codes,
  sessions,
  paid,
  invoicedRegistrationId,
  baseUrl,
}: {
  buyer: { name: string; email: string }
  event: Omit<RegisteredEvent, 'coverKey'> & { coverUrl: string | null }
  tickets: OrderTicket[]
  emailed: ReadonlySet<string>
  codes: TicketCodes
  sessions: TicketSessions
  paid: boolean
  invoicedRegistrationId: string | null
  baseUrl: string
}): Promise<EmailMessage> {
  const { title, location, org } = event
  const group = tickets.length > 1
  const own = tickets.some((ticket) => ticket.own)
  const guests = tickets.some((ticket) => !ticket.own && ticket.attendeeEmail)
  const guestsOnly = guests && !own
  // The Buyer isn't coming when every ticket is a guest's, so they don't get the join link.
  const joinUrl = !guestsOnly && location.kind === 'online' ? location.url : null
  const shown = group ? tickets.find((ticket) => ticket.own) : tickets[0]
  const code = shown && (await codeOf(shown, codes.get(shown.id)?.token))
  const others = tickets.filter((ticket) => ticket !== shown)
  const pdfs = await unnamedTicketPdfs({
    event,
    buyer: buyer.name,
    tickets,
    codes,
    sessions,
    baseUrl,
  })
  const canName =
    others.some((ticket) => ticket.attendeeName === null) && !detailsClosed(event, new Date())
  const intro = [
    group && shown ? m.order_email_own() : null,
    joinUrl && shown ? m.order_email_join_intro() : null,
    code ? (group ? m.order_email_own_code() : m.order_email_code()) : null,
    guests && !group ? m.order_email_guests() : null,
  ].filter((sentence) => sentence !== null)
  const heading = group
    ? m.order_email_title_group({ count: tickets.length, title })
    : guestsOnly
      ? m.order_email_title_guests({ title })
      : m.order_email_title({ title })
  const url = ticketsUrl(event.slug, baseUrl)
  const shownSessions = (shown && sessions.get(shown.id)) ?? []
  const change = tickets.some(({ id }) => sessions.get(id)?.length) ? (
    <SessionsChange url={url} />
  ) : null
  const join = joinUrl ? <EmailButton href={joinUrl}>{m.order_email_join()}</EmailButton> : null
  const message = await eventMessage(
    org,
    heading,
    <EmailFrame
      preview={previewOf(
        event,
        guestsOnly && !group
          ? m.order_email_guests()
          : joinUrl
            ? m.ticket_email_join_inside()
            : m.ticket_email_inside({ count: tickets.length }),
      )}
      coverUrl={event.coverUrl}
      org={org}
    >
      <EmailHeading>{heading}</EmailHeading>
      {intro.length ? <EmailText>{intro.join(' ')}</EmailText> : null}
      {shown ? (
        <EmailTicket ticket={{ ...shown, sessions: shownSessions }} event={event} code={code} />
      ) : null}
      {group ? (
        <>
          {shown ? (
            <>
              {shown.admits.kind === 'days' ? (
                <EmailRow label={m.order_email_days()}>
                  {admissionText(shown.admits, event)}
                </EmailRow>
              ) : null}
              <SessionsRow sessions={shownSessions} event={event} />
              {join}
              <EmailText margin="28px 0 8px">
                <b>{m.order_email_others({ count: others.length })}</b>
              </EmailText>
            </>
          ) : null}
          <EmailTicketList
            event={event}
            tickets={others}
            sessions={sessions}
            emailed={emailed}
            codes={codes}
            attached={pdfs.length > 0}
          />
          {canName ? (
            <EmailText margin="18px 0 0">
              {pdfs.length
                ? m.order_email_name_pdfs({ count: pdfs.length })
                : m.order_email_name_online()}
            </EmailText>
          ) : null}
          {change}
          <EmailButton href={url}>
            {canName ? m.order_email_name_and_send() : m.registration_view_tickets()}
          </EmailButton>
        </>
      ) : null}
      {shown && !group ? (
        <TicketWhenRow ticket={{ ...shown, sessions: shownSessions }} event={event} />
      ) : (
        <WhenRow times={event} />
      )}
      <WhereRow location={location} hideJoinLink={!joinUrl} />
      {group ? null : (
        <>
          <SessionsRow sessions={shownSessions} event={event} />
          {change}
        </>
      )}
      {invoicedRegistrationId ? (
        <EmailRow label={m.order_email_invoice()}>
          <EmailLink
            href={new URL(`/registrations/${invoicedRegistrationId}/invoice`, baseUrl).toString()}
          >
            {m.order_email_invoice_view()}
          </EmailLink>
        </EmailRow>
      ) : null}
      {group ? null : join ? (
        <>
          {join}
          <EmailSmallText margin="0 0 12px">
            {own && !paid ? (
              withMarkup(m.order_email_cancel_online.parts(), url)
            ) : (
              <EmailLink href={url}>{m.event_changed_email_view()}</EmailLink>
            )}
          </EmailSmallText>
        </>
      ) : (
        <EmailButton href={url}>{m.event_changed_email_view()}</EmailButton>
      )}
      {guestsOnly ? null : (
        <EmailSmallText margin={group ? '16px 0 12px' : '0 0 12px'}>
          {m.order_email_calendar()}
        </EmailSmallText>
      )}
      {paid ? (
        <EmailSmallText margin={group && guestsOnly ? '16px 0 0' : '0'}>
          {m.order_email_cancel_paid({ org: org.name })}
        </EmailSmallText>
      ) : own && (group || !joinUrl) ? (
        <EmailSmallText>{m.order_email_cancel()}</EmailSmallText>
      ) : null}
    </EmailFrame>,
  )
  const attachments = [...(guestsOnly ? [] : [calendarFile(event, baseUrl)]), ...pdfs]
  return {
    ...message,
    to: [{ email: buyer.email }],
    ...(attachments.length ? { attachments } : {}),
    ...(code ? { inlineImages: [code.image] } : {}),
  }
}

/** A PDF for each ticket the Buyer can pass on: those with a code and no name, which aren't their own. */
async function unnamedTicketPdfs({
  event,
  buyer,
  tickets,
  codes,
  sessions,
  baseUrl,
}: {
  event: EmailedEvent
  buyer: string
  tickets: OrderTicket[]
  codes: TicketCodes
  sessions: TicketSessions
  baseUrl: string
}) {
  const unnamed = tickets.flatMap((ticket) => {
    const token = codes.get(ticket.id)?.token
    return token && !ticket.own && ticket.attendeeName === null
      ? [{ ...ticket, token, sessions: sessions.get(ticket.id) ?? [] }]
      : []
  })
  if (!unnamed.length) return []
  // Loaded here because the PDF library and its fonts are about 1.9 MB.
  const { ticketPdf } = await import('#/modules/event/ticket-pdf.server')
  const url = ticketsUrl(event.slug, baseUrl)
  const files = []
  for (const ticket of unnamed) {
    files.push(await ticketPdf({ event, ticket, total: tickets.length, buyer, url }))
  }
  return files
}

/**
 * Brings someone the ticket `buyer` got them, or, when `buyer` is null, its holder its new code.
 * An online Event's join link is never in it: only its claimant may see that.
 */
export async function namedTicketEmail({
  to,
  event,
  buyer,
  questions,
  baseUrl,
  ticket,
}: {
  to: string
  event: EmailedEvent
  buyer: string | null
  /** Set while the guest has questions to answer, with the last day they can, if one is set. */
  questions: { lastDay: string | null } | undefined
  baseUrl: string
  /** `claimed` once its holder signed in, which they may do while its Order is being paid. */
  ticket: ShownTicket & {
    number?: number
    token: string | null
    claimed: boolean
    sessions: TicketSession[]
    /** Whether it covers Sessions its holder needs a place in. */
    needsPlaces: boolean
  }
}): Promise<EmailMessage> {
  const { title, location, org } = event
  const code = await codeOf(ticket, ticket.token)
  const url = ticketsUrl(event.slug, baseUrl)
  const online = location.kind === 'online'
  const { subject, preview, heading, intro } =
    buyer === null
      ? {
          subject: m.new_code_email_subject({ title }),
          preview: m.new_code_email_preview(),
          heading: m.new_code_email_title(),
          intro: m.new_code_email_intro({ title }),
        }
      : {
          subject: m.named_ticket_email_subject({ buyer, title }),
          preview: previewOf(
            event,
            online ? m.named_ticket_email_join_inside() : m.ticket_email_inside({ count: 1 }),
          ),
          heading: m.named_ticket_email_title({ title }),
          intro: online
            ? m.named_ticket_email_intro_online({ buyer })
            : code
              ? m.named_ticket_email_intro_code({ buyer })
              : m.named_ticket_email_intro({ buyer }),
        }
  const message = await eventMessage(
    org,
    subject,
    <EmailFrame preview={preview} coverUrl={event.coverUrl} org={org}>
      <EmailHeading>{heading}</EmailHeading>
      <EmailText>{intro}</EmailText>
      <EmailTicket ticket={ticket} event={event} code={code} />
      <TicketWhenRow ticket={ticket} event={event} />
      <WhereRow location={location} hideJoinLink />
      <SessionsRow sessions={ticket.sessions} event={event} />
      {ticket.claimed && ticket.sessions.length ? <SessionsChange url={url} /> : null}
      {online || ticket.claimed ? (
        <EmailButton href={url} margin={buyer === null ? '24px 0 0' : '24px 0'}>
          {online ? m.named_ticket_email_join() : m.event_changed_email_view()}
        </EmailButton>
      ) : null}
      {questions ? (
        <EmailBox style={{ padding: '18px 18px 4px' }}>
          <EmailText margin="0 0 4px">
            <b>{m.named_ticket_email_questions({ org: org.name })}</b>
          </EmailText>
          {questions.lastDay === null ? null : (
            <EmailSmallText>
              {m.named_ticket_email_questions_until({ day: formatDay(questions.lastDay, 'long') })}
            </EmailSmallText>
          )}
          <EmailButton href={url} margin="14px 0 16px">
            {m.named_ticket_email_answer()}
          </EmailButton>
        </EmailBox>
      ) : null}
      {ticket.claimed ? null : ticket.needsPlaces || ticket.sessions.length ? (
        <EmailSmallText margin="16px 0 0">
          {withMarkup(
            ticket.needsPlaces
              ? m.named_ticket_email_places.parts()
              : m.named_ticket_email_sessions.parts(),
            url,
          )}
          {code ? ` ${m.named_ticket_email_new_code()}` : null}
        </EmailSmallText>
      ) : code ? (
        <EmailSmallText margin="16px 0 0">
          {withMarkup(m.named_ticket_email_claim.parts(), url)}
        </EmailSmallText>
      ) : null}
    </EmailFrame>,
  )
  return {
    ...message,
    to: [{ email: to }],
    ...(code ? { inlineImages: [code.image] } : {}),
  }
}

function SessionsChange({ url }: { url: string }) {
  return (
    <EmailSmallText margin="14px 0 0">
      {withMarkup(m.order_email_sessions_change.parts(), url)}
    </EmailSmallText>
  )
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
 * Only ticket holders get the join link and a calendar update.
 */
export async function eventUpdatedEmail({
  audience,
  event,
  org,
  change: { timesBefore, locationBefore },
  baseUrl,
}: {
  audience: 'holder' | 'unpaid'
  event: Omit<Event, 'coverKey' | 'bannerKey'> & { coverUrl: string | null }
  org: EmailOrg
  change: EventChange
  baseUrl: string
}): Promise<MessageToEach> {
  const { title, location } = event
  const unpaid = audience === 'unpaid'
  const changedTo = <Where extends 'place' | 'link'>(where: Where) =>
    !locationBefore ? 'time' : timesBefore ? (`time_and_${where}` as const) : where
  const linkChanged = locationBefore?.kind === 'online' && location.kind === 'online'
  const changed = changedTo(linkChanged ? 'link' : 'place')
  const time = startOf(event)
  const message = await eventMessage(
    org,
    m.event_changed_email_subject({ changed, title }),
    <EmailFrame
      preview={
        unpaid
          ? m.event_changed_email_unpaid()
          : location.kind === 'online'
            ? m.event_changed_email_preview_online({ changed, time })
            : m.event_changed_email_preview({
                changed: changedTo('place'),
                time,
                place: location.venueName,
              })
      }
      coverUrl={event.coverUrl}
      org={org}
    >
      <EmailHeading>{m.event_changed_email_title({ changed, title })}</EmailHeading>
      <EmailText>
        {unpaid ? m.event_changed_email_unpaid() : m.event_changed_email_intro()}
      </EmailText>
      {timesBefore ? <WhenRow times={event} before={timesBefore} /> : null}
      {locationBefore && !(unpaid && linkChanged) ? (
        <WhereRow location={location} before={locationBefore} hideJoinLink={unpaid} />
      ) : null}
      {unpaid ? null : (
        <>
          <EmailButton href={ticketsUrl(event.slug, baseUrl)}>
            {m.event_changed_email_view()}
          </EmailButton>
          <EmailSmallText>{m.event_changed_email_calendar()}</EmailSmallText>
        </>
      )}
    </EmailFrame>,
  )
  return unpaid ? message : { ...message, attachments: [calendarFile(event, baseUrl)] }
}

type SessionEmail = { audience: SessionAudience; org: EmailOrg; baseUrl: string }

function SessionNext({ audience, href }: { audience: SessionAudience; href: string }) {
  if (audience === 'none') return null
  if (audience === 'unpaid') return <EmailText>{m.event_changed_email_unpaid()}</EmailText>
  return (
    <EmailButton href={href}>
      {audience === 'choose'
        ? m.session_deleted_email_choose_button()
        : m.event_changed_email_view()}
    </EmailButton>
  )
}

/** Tells those who chose a Session that it has a new day or time. */
export function sessionMovedEmail({
  event,
  session,
  times,
  timesBefore,
  audience,
  org,
  baseUrl,
}: Omit<MovedSession, 'audiences'> & SessionEmail): Promise<MessageToEach> {
  return eventMessage(
    org,
    m.session_moved_email_subject({ session, title: event.title }),
    <EmailFrame preview={m.session_moved_email_preview({ time: startOf(times) })} org={org}>
      <EmailHeading>{m.session_moved_email_title({ session })}</EmailHeading>
      <EmailText>{m.session_moved_email_intro({ org: org.name, title: event.title })}</EmailText>
      <WhenRow times={times} before={timesBefore} />
      <SessionNext audience={audience} href={ticketsUrl(event.slug, baseUrl)} />
    </EmailFrame>,
  )
}

/** Tells those who chose a Session that it is off, and whether their ticket can choose another. */
export function sessionDeletedEmail({
  event,
  session,
  times,
  audience,
  org,
  baseUrl,
}: Omit<DeletedSession, 'audiences'> & SessionEmail): Promise<MessageToEach> {
  const canChoose = audience === 'choose'
  const time = startOf(times)
  return eventMessage(
    org,
    m.session_deleted_email_subject({ session, title: event.title }),
    <EmailFrame
      preview={
        canChoose ? m.session_deleted_email_choose() : m.session_deleted_email_preview({ time })
      }
      org={org}
    >
      <EmailHeading>{m.session_deleted_email_title({ session })}</EmailHeading>
      <EmailText>
        {m.session_deleted_email_intro({ org: org.name, title: event.title, time })}
        {canChoose ? ` ${m.session_deleted_email_choose()}` : null}
      </EmailText>
      <SessionNext audience={audience} href={ticketsUrl(event.slug, baseUrl)} />
    </EmailFrame>,
  )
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
