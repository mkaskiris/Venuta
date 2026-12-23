import type { Speaker } from '#/modules/event/event.queries'
import { PersonAvatar } from '#/modules/identity/person-avatar'
import { m } from '#/paraglide/messages'

/**
 * The Speakers part of an Event's public page; nothing when there are none. Apart from
 * `speakers.tsx`, so visitors don't download the organizer's forms.
 */
export function PublicSpeakers({
  speakers,
}: {
  speakers: Pick<Speaker, 'id' | 'name' | 'headline' | 'company' | 'photoUrl'>[]
}) {
  if (!speakers.length) return null
  return (
    <section className="space-y-5">
      <h2 className="text-2xl">{m.speakers_title()}</h2>
      <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {speakers.map((speaker) => (
          <li key={speaker.id} className="flex min-w-0 items-center gap-4">
            <PersonAvatar person={speaker} size="lg" />
            <div className="min-w-0 wrap-anywhere">
              <p className="font-semibold">{speaker.name}</p>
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
