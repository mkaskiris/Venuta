import { isDefinedError } from '@orpc/client'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImagePicker } from '#/components/image-picker'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { cacheEvent, eventQuery } from './event.queries'
import { ConflictAlert, type EventWriter, isConflict } from './event-writer'

/** An Event's 16:9 cover, or a plain block in its place. Decorative, so show the title beside it. */
export function CoverImage({ src }: { src: string | null }) {
  const frame = 'aspect-video w-full bg-muted'
  return src ? (
    <img src={src} alt="" data-slot="event-cover" className={`${frame} object-cover`} />
  ) : (
    <div aria-hidden className={frame} />
  )
}

/** Uploads, replaces or removes the Event's cover. */
export function EventCover({
  orgSlug,
  event,
  version,
  writing,
  onWritten,
  onReloaded,
}: EventWriter) {
  const queryClient = useQueryClient()
  const setImage = useMutation(
    orpc.event.setImage.mutationOptions({
      onSuccess: (saved) => {
        onWritten(saved.version)
        cacheEvent(queryClient, orgSlug, {
          ...event,
          coverUrl: saved.url,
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
      label={m.events_cover()}
      preview={
        <div className="w-full max-w-xl">
          <CoverImage src={event.coverUrl} />
        </div>
      }
      hasImage={event.coverUrl !== null}
      ratio="16:9"
      outputWidth={1920}
      quality={0.85}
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
          slot: 'cover',
          version,
          file,
        })
      }}
    />
  )
}
