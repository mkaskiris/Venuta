import type { PerformerKind } from '@venuta/core/rules'
import { m } from '#/paraglide/messages'

/** What people read for each kind, for `count` people. */
export const performerKindNames: Record<PerformerKind, (of: { count: number }) => string> = {
  speaker: m.performers_kind_speaker,
  instructor: m.performers_kind_instructor,
  host: m.performers_kind_host,
  artist: m.performers_kind_artist,
}

/** The heading over a public line-up: the role when everyone has the same one. When `mixed`, each needs their own beside their name. */
export function lineUpHeading(performers: readonly { kind: PerformerKind }[]) {
  const [first] = performers
  const mixed = performers.some(({ kind }) => kind !== first?.kind)
  const heading =
    first && !mixed
      ? performerKindNames[first.kind]({ count: performers.length })
      : m.performers_title()
  return { heading, mixed }
}
