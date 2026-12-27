import { Link } from '@tanstack/react-router'
import { ArrowLeft } from 'lucide-react'
import { Headline } from '#/components/ui/headline'
import { dayLabel, sessionTimes } from '#/modules/event/agenda-days'
import { PublicSession } from '#/modules/event/public-agenda'
import { SpeakerRole } from '#/modules/event/public-speakers'
import { formatInZone } from '#/modules/event/wall-clock'
import { PersonAvatar } from '#/modules/identity/person-avatar'
import type { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export function PublicSpeaker({
  page: { speaker, event, sessions, org, otherEvents },
  promoCode,
}: {
  page: Awaited<ReturnType<typeof client.event.getPublishedSpeaker>>
  /** For the way back to this Event only: another one's codes are its own. */
  promoCode: string | undefined
}) {
  return (
    <main className="mx-auto max-w-3xl space-y-8 px-4 py-8 wrap-anywhere sm:px-8">
      <Link
        to="/events/$slug"
        params={{ slug: event.slug }}
        search={{ code: promoCode }}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm"
      >
        <ArrowLeft aria-hidden className="size-4 shrink-0" />
        {event.title}
      </Link>
      <div className="flex flex-col gap-6 border-b pb-8 sm:flex-row sm:items-center">
        <PersonAvatar person={speaker} size="xl" />
        <div className="min-w-0 space-y-2">
          <Headline size="compact">{speaker.name}</Headline>
          <SpeakerRole speaker={speaker} />
        </div>
      </div>
      {speaker.bio ? <p className="max-w-[60ch] whitespace-pre-line">{speaker.bio}</p> : null}
      {sessions.length ? (
        <section className="space-y-3">
          <h2 className="text-2xl">{m.speakers_public_sessions()}</h2>
          <ul className="divide-y border-y">
            {sessions.map((session) => (
              // Dated one by one: nothing else on this page says when the Event is.
              <PublicSession
                key={session.id}
                session={session}
                when={`${dayLabel(event, session.day, 'long')} · ${sessionTimes(session)}`}
              />
            ))}
          </ul>
        </section>
      ) : null}
      {otherEvents.length ? (
        <section className="space-y-3">
          <h2 className="text-2xl">{m.speakers_public_other_events({ org: org.name })}</h2>
          <ul className="divide-y">
            {otherEvents.map((other) => (
              <li key={other.slug} className="space-y-1 py-3">
                <Link to="/events/$slug" params={{ slug: other.slug }} className="font-semibold">
                  {other.title}
                </Link>
                <p className="text-sm text-muted-foreground">
                  {formatInZone(other.startsAt, other.timeZone)}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </main>
  )
}
