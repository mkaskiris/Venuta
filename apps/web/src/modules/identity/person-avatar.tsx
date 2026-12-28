import type { ComponentProps } from 'react'
import { Avatar } from '#/components/ui/avatar'

/** A Person's or Performer's photo, or their first and last initials. Decorative, so show the name beside it. */
export function PersonAvatar({
  person,
  size,
}: {
  person: { name: string; photoUrl: string | null }
  size: ComponentProps<typeof Avatar>['size']
}) {
  const words = person.name.split(/\s+/)
  const initials = words
    .filter((_, index) => index === 0 || index === words.length - 1)
    .map((word) => [...word][0])
    .join('')
    .toUpperCase()
  return (
    <Avatar aria-hidden size={size} src={person.photoUrl}>
      {initials}
    </Avatar>
  )
}
