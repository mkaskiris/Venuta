import type { PerformerKind } from '@venuta/core/rules'
import { expect, it } from 'vitest'
import { lineUpHeading } from './performer-kind'

it.each<[PerformerKind[], string, boolean]>([
  [['speaker'], 'Speaker', false],
  [['speaker', 'speaker'], 'Speakers', false],
  [['instructor'], 'Instructor', false],
  [['instructor', 'instructor'], 'Instructors', false],
  [['host'], 'Host', false],
  [['host', 'host'], 'Hosts', false],
  [['artist'], 'Artist', false],
  [['artist', 'artist', 'artist'], 'Artists', false],
  [['speaker', 'host'], 'Line-up', true],
  [['artist', 'artist', 'instructor'], 'Line-up', true],
])('heads a line-up of %j as %s', (kinds, heading, mixed) => {
  expect(lineUpHeading(kinds.map((kind) => ({ kind })))).toEqual({ heading, mixed })
})
