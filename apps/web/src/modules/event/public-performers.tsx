import { Link } from '@tanstack/react-router'
import { cn } from 'cn'
import type { Performer } from '#/modules/event/event.queries'
import { lineUpHeading, performerKindNames } from '#/modules/event/performer-kind'
import { PersonAvatar } from '#/modules/identity/person-avatar'

/**
 * The Performers part of an Event's public page, not links when `eventSlug` is null. Apart from
 * `performers.tsx`, so visitors don't download the organizer's forms.
 */
export function PublicPerformers({
  performers,
  eventSlug,
  promoCode,
}: {
  performers: Pick<Performer, 'id' | 'kind' | 'name' | 'headline' | 'company' | 'photoUrl'>[]
  eventSlug: string | null
  /** The one in the page's URL, which the links keep. */
  promoCode: string | undefined
}) {
  if (!performers.length) return null
  const { heading, mixed } = lineUpHeading(performers)
  return (
    <section className="space-y-5">
      <h2 className="text-2xl">{heading}</h2>
      <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {performers.map((performer) => (
          <li key={performer.id} className="relative flex min-w-0 items-center gap-4">
            <PersonAvatar person={performer} size="lg" />
            <div className="min-w-0">
              <p className="flex items-baseline gap-1 font-semibold">
                {eventSlug ? (
                  <Link
                    to="/events/$slug/line-up/$performerId"
                    params={{ slug: eventSlug, performerId: performer.id }}
                    search={{ code: promoCode }}
                    // Covers the whole entry, so the photo opens the page too.
                    className="truncate after:absolute after:inset-0"
                  >
                    {performer.name}
                  </Link>
                ) : (
                  <span className="truncate">{performer.name}</span>
                )}
                {mixed ? <PerformerRole kind={performer.kind} /> : null}
              </p>
              <PerformerHeadline performer={performer} oneLine />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** A Performer's role, to go beside their name. */
export function PerformerRole({ kind }: Pick<Performer, 'kind'>) {
  return (
    <>
      {' '}
      <span className="shrink-0 text-sm font-normal text-muted-foreground">
        {performerKindNames[kind]({ count: 1 })}
      </span>
    </>
  )
}

export function PerformerHeadline({
  performer,
  oneLine = false,
}: {
  performer: Pick<Performer, 'headline' | 'company'>
  /** Cuts what doesn't fit, where a page of their own has all of it. */
  oneLine?: boolean
}) {
  const text = [performer.headline, performer.company].filter(Boolean).join(' · ')
  // A span, so it can sit in a button.
  return text ? (
    <span className={cn('block text-sm text-muted-foreground', oneLine && 'truncate')}>{text}</span>
  ) : null
}
