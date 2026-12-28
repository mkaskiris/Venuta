import { Link } from '@tanstack/react-router'
import { Fragment, type ReactNode } from 'react'
import { byHeadedDay, sessionTimes } from '#/modules/event/agenda-days'
import type { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'

type PublicPage = Awaited<ReturnType<typeof client.event.getPublished>>['event']

/**
 * The agenda part of an Event's public page, its Performers links when `linked`, which keep the
 * `promoCode` in the page's URL. Apart from `agenda.tsx`, so visitors don't download the
 * organizer's forms.
 */
export function PublicAgenda({
  event,
  linked,
  promoCode,
}: {
  event: PublicPage
  linked: boolean
  promoCode: string | undefined
}) {
  if (!event.sessions.length) return null
  return (
    <section className="space-y-5">
      <h2 className="text-2xl">{m.agenda_title()}</h2>
      {byHeadedDay(event, event.sessions).map(({ day, heading, sessions }) => (
        <div key={day} className="space-y-2">
          {heading ? <h3 className="font-semibold">{heading}</h3> : null}
          <ul className="divide-y border-t">
            {sessions.map((session) => (
              <PublicSession key={session.id} session={session} when={sessionTimes(session)}>
                {session.performers.length ? (
                  <p className="text-sm">
                    {session.performers.map(({ id, name }, index) => (
                      <Fragment key={id}>
                        {index ? ', ' : null}
                        {linked ? (
                          <Link
                            to="/events/$slug/line-up/$performerId"
                            params={{ slug: event.slug, performerId: id }}
                            search={{ code: promoCode }}
                          >
                            {name}
                          </Link>
                        ) : (
                          name
                        )}
                      </Fragment>
                    ))}
                  </p>
                ) : null}
              </PublicSession>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}

/** A Session as visitors see it, at `when`, with `children` under its title and room. */
export function PublicSession({
  session: { title, room, description },
  when,
  children,
}: {
  session: Pick<PublicPage['sessions'][number], 'title' | 'room' | 'description'>
  when: string
  children?: ReactNode
}) {
  return (
    <li className="space-y-1 py-4 wrap-anywhere">
      <p className="text-sm text-muted-foreground">{[when, room].filter(Boolean).join(' · ')}</p>
      <p className="font-semibold">{title}</p>
      {children}
      {description ? (
        <p className="max-w-[60ch] pt-1 text-sm whitespace-pre-line">{description}</p>
      ) : null}
    </li>
  )
}
