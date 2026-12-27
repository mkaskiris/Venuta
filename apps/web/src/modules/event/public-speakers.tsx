import { Link } from '@tanstack/react-router'
import type { Speaker } from '#/modules/event/event.queries'
import { PersonAvatar } from '#/modules/identity/person-avatar'
import { m } from '#/paraglide/messages'

/**
 * The Speakers part of an Event's public page, not links when `eventSlug` is null. Apart from
 * `speakers.tsx`, so visitors don't download the organizer's forms.
 */
export function PublicSpeakers({
  speakers,
  eventSlug,
  promoCode,
}: {
  speakers: Pick<Speaker, 'id' | 'name' | 'headline' | 'company' | 'photoUrl'>[]
  eventSlug: string | null
  /** The one in the page's URL, which the links keep. */
  promoCode: string | undefined
}) {
  if (!speakers.length) return null
  return (
    <section className="space-y-5">
      <h2 className="text-2xl">{m.speakers_title()}</h2>
      <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {speakers.map((speaker) => (
          <li key={speaker.id} className="relative flex min-w-0 items-center gap-4">
            <PersonAvatar person={speaker} size="lg" />
            <div className="min-w-0 wrap-anywhere">
              <p className="font-semibold">
                {eventSlug ? (
                  <Link
                    to="/events/$slug/speakers/$speakerId"
                    params={{ slug: eventSlug, speakerId: speaker.id }}
                    search={{ code: promoCode }}
                    // Covers the whole entry, so the photo opens the page too.
                    className="after:absolute after:inset-0"
                  >
                    {speaker.name}
                  </Link>
                ) : (
                  speaker.name
                )}
              </p>
              <SpeakerRole speaker={speaker} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function SpeakerRole({ speaker }: { speaker: Pick<Speaker, 'headline' | 'company'> }) {
  const role = [speaker.headline, speaker.company].filter(Boolean).join(' · ')
  // A span, so it can sit in a button.
  return role ? <span className="block text-sm text-muted-foreground">{role}</span> : null
}
