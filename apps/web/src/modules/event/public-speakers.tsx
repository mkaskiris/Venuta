import type { Speaker } from '@venuta/core'
import { PersonAvatar } from '#/modules/identity/person-avatar'
import { m } from '#/paraglide/messages'

/**
 * The Speakers part of an Event's public page; nothing when there are none. Apart from
 * `speakers.tsx`, so visitors don't download the organizer's forms.
 */
export function PublicSpeakers({
  speakers,
}: {
  speakers: Pick<Speaker, 'id' | 'name' | 'headline' | 'company'>[]
}) {
  if (!speakers.length) return null
  return (
    <section className="space-y-5">
      <h2 className="text-2xl">{m.speakers_title()}</h2>
      <ul className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {speakers.map((speaker) => (
          <li key={speaker.id} className="flex min-w-0 items-center gap-4">
            <SpeakerInitials name={speaker.name} size="lg" />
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

export function SpeakerInitials({ name, size }: { name: string; size: 'sm' | 'lg' }) {
  return <PersonAvatar person={{ name, photoUrl: null }} size={size} />
}

export function SpeakerRole({ speaker }: { speaker: Pick<Speaker, 'headline' | 'company'> }) {
  const role = [speaker.headline, speaker.company].filter(Boolean).join(' · ')
  return role ? <p className="text-sm text-muted-foreground">{role}</p> : null
}
