import {
  type CancelledRegistration,
  type EmailMessage,
  icsCalendar,
  type RegisteredEvent,
} from '@venuta/core'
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
  const url = new URL(`/events/${event.slug}`, baseUrl).toString()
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
        </Container>
      </Body>
    </Html>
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
  const url = new URL(`/events/${event.slug}`, baseUrl).toString()
  const intro = m.registration_cancelled_email_intro({ title: event.title })
  const email = (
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
          <Text>{m.registration_cancelled_email_again()}</Text>
          <Button href={url}>{m.registration_email_view()}</Button>
          <Text>{url}</Text>
        </Container>
      </Body>
    </Html>
  )
  return {
    from: sender,
    to: [{ email: to }],
    subject: m.registration_cancelled_email_subject({ title: event.title }),
    html: await render(email),
    text: await render(email, { plainText: true }),
  }
}
