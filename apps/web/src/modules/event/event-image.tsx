import { isDefinedError } from '@orpc/client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { EventImageSlot } from '@venuta/core/rules'
import type { ComponentProps } from 'react'
import { ImagePicker } from '#/components/image-picker'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { BannerImage } from './banner-image'
import { CoverImage } from './cover-image'
import { cacheEvent, type Event, eventQuery } from './event.queries'
import { ConflictAlert, type EventWriter, isConflict } from './event-writer'

type Crop = Pick<
  ComponentProps<typeof ImagePicker>,
  'ratio' | 'outputWidth' | 'quality' | 'blurredEdges'
>

const crops: Record<EventImageSlot, Crop> = {
  cover: { ratio: '16:9', outputWidth: 1920, quality: 0.85 },
  banner: { ratio: '1:1', outputWidth: 1280, quality: 0.85, blurredEdges: true },
}

/** The Event's image in `slot`, or a plain block in its place. */
export function EventImage({ slot, event }: { slot: EventImageSlot; event: Event }) {
  return slot === 'cover' ? (
    <CoverImage src={event.coverUrl} />
  ) : (
    <BannerImage src={event.bannerUrl} title={event.title} />
  )
}

/** Uploads, replaces or removes the Event's image in `slot`. */
export function EventImagePicker({
  slot,
  orgSlug,
  event,
  version,
  writing,
  onWritten,
  onReloaded,
}: EventWriter & { slot: EventImageSlot }) {
  const queryClient = useQueryClient()
  const setImage = useMutation(
    orpc.event.setImage.mutationOptions({
      onSuccess: (saved) => {
        onWritten(saved.version)
        cacheEvent(queryClient, orgSlug, {
          ...event,
          [`${slot}Url`]: saved.url,
          version: saved.version,
        })
      },
      onError: (error) => {
        // Refused for good, so the refetched Event swaps the picker for the read-only view.
        if (
          isDefinedError(error) &&
          (error.code === 'EVENT_CANCELLED' || error.code === 'EVENT_ENDED')
        ) {
          void queryClient.invalidateQueries({
            queryKey: eventQuery(orgSlug, event.shortCode).queryKey,
          })
        }
      },
    }),
  )

  return (
    <ImagePicker
      label={slot === 'cover' ? m.events_cover() : m.events_banner()}
      preview={<EventImage slot={slot} event={event} />}
      hasImage={event[`${slot}Url`] !== null}
      {...crops[slot]}
      disabled={writing}
      alert={
        isConflict(setImage.error) ? (
          <ConflictAlert orgSlug={orgSlug} code={event.shortCode} onReloaded={onReloaded} />
        ) : undefined
      }
      save={async (file) => {
        await setImage.mutateAsync({
          orgSlug,
          code: event.shortCode,
          slot,
          version,
          file,
        })
      }}
    />
  )
}
