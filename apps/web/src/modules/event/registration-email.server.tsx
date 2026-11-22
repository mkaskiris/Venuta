import {
  type CancelledRegistration,
  type EmailMessage,
  type Event,
  icsCalendar,
  type RegisteredEvent,
} from '@venuta/core'
import type { ReactNode } from 'react'
import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Html,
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

/** The shell every Event email shares: the Event's title, `intro` and start, then `children`. */
function EventEmailFrame({
  event,
  intro,
  children,
}: {
  event: { title: string; startsAt: Date; timeZone: string }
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
          <Text>
            {m.registration_email_when({ time: formatInZone(event.startsAt, event.timeZone) })}
          </Text>
          {children}
        </Container>
      </Body>
    </Html>
  )
}

/** Confirms a Registration, with the Event as an .ics file for the attendee's calendar. */
export async function registrationEmail({
  to,
  event,
  baseUrl,
}: {
  to: string
  event: RegisteredEvent
  baseUrl: string
}): Promise<EmailMessage> {
  const url = eventUrl(event.slug, baseUrl)
  const { location } = event
  const place =
    location.kind === 'online' ? location.url : `${location.venueName}, ${location.address}`
  const email = <RegistrationEmail event={event} place={place} url={url} />
  const ics = icsCalendar({
    uid: `${event.id}@${new URL(baseUrl).host}`,
    title: event.title,
    description: event.description,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    location: place,
    url,
    stamp: new Date(),
  })
  return {
    from: sender,
    to: [{ email: to }],
    subject: m.registration_email_subject({ title: event.title }),
    html: await render(email),
    text: await render(email, { plainText: true }),
    attachments: [{ filename: `${event.slug}.ics`, contentType: 'text/calendar', content: ics }],
  }
}

function RegistrationEmail({
  event,
  place,
  url,
}: {
  event: RegisteredEvent
  place: string
  url: string
}) {
  const { location } = event
  const intro = m.registration_email_intro({ title: event.title })
  return (
    <EventEmailFrame event={event} intro={intro}>
      {location.kind === 'online' ? (
        <Text>
          {m.registration_email_join()} <Link href={location.url}>{location.url}</Link>
        </Text>
      ) : (
        <Text>{m.registration_email_where({ place })}</Text>
      )}
      <Button href={url}>{m.registration_email_view()}</Button>
      <Text>{url}</Text>
      <Text>{m.registration_email_calendar()}</Text>
      <Text>{m.registration_email_cancel()}</Text>
    </EventEmailFrame>
  )
}

/** Tells an attendee an organizer cancelled their Registration, linking back to register again. */
export async function registrationCancelledEmail({
  to,
  event,
  baseUrl,
}: {
  to: string
  event: CancelledRegistration['event']
  baseUrl: string
}): Promise<EmailMessage> {
  const url = eventUrl(event.slug, baseUrl)
  const intro = m.registration_cancelled_email_intro({ title: event.title })
  const email = (
    <EventEmailFrame event={event} intro={intro}>
      <Text>{m.registration_cancelled_email_again()}</Text>
      <Button href={url}>{m.registration_email_view()}</Button>
      <Text>{url}</Text>
    </EventEmailFrame>
  )
  return {
    from: sender,
    to: [{ email: to }],
    subject: m.registration_cancelled_email_subject({ title: event.title }),
    html: await render(email),
    text: await render(email, { plainText: true }),
  }
}

/**
 * Tells each attendee in `to` the organizers cancelled the Event, and with it
 * their Registration: one message each, rendered once.
 */
export async function eventCancelledEmails({
  to,
  event,
  baseUrl,
}: {
  to: string[]
  event: Event
  baseUrl: string
}): Promise<EmailMessage[]> {
  const url = eventUrl(event.slug, baseUrl)
  const intro = m.event_cancelled_email_intro({ title: event.title })
  const email = (
    <EventEmailFrame event={event} intro={intro}>
      <Text>{m.event_cancelled_email_registration()}</Text>
      <Button href={url}>{m.registration_email_view()}</Button>
      <Text>{url}</Text>
    </EventEmailFrame>
  )
  const message = {
    from: sender,
    subject: m.event_cancelled_email_subject({ title: event.title }),
    html: await render(email),
    text: await render(email, { plainText: true }),
  }
  return to.map((address) => ({ ...message, to: [{ email: address }] }))
}
