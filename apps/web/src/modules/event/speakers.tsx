import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { type SpeakerInput, speakerInput, speakerLimits } from '@venuta/core/rules'
import { type ReactNode, useState } from 'react'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { ImagePicker } from '#/components/image-picker'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { issuesByField } from '#/lib/form-issues'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import {
  cacheSpeakers,
  type Event,
  type Speaker,
  speakersQuery,
} from '#/modules/event/event.queries'
import { TextAreaField, TextField } from '#/modules/event/event-form'
import { SpeakerRole } from '#/modules/event/public-speakers'
import { PersonAvatar } from '#/modules/identity/person-avatar'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

interface SpeakersProps {
  orgSlug: string
  event: Event
}

/**
 * An Event's Speakers, in the order its public page lists them. Owners and admins add, edit and
 * remove them unless `readOnly` says why not, which shows each bio in the list instead.
 */
export function Speakers({
  orgSlug,
  event,
  readOnly,
}: SpeakersProps & { readOnly: string | null }) {
  const { data: latest } = useSuspenseQuery(speakersQuery(orgSlug, event.shortCode))
  // Keeps the row of the Speaker being edited when a refetch finds them removed: its dialog
  // holds what was typed.
  const [editing, setEditing] = useState<Speaker | null>(null)
  const removed = editing && !latest.some(({ id }) => id === editing.id)
  const speakers = removed ? [...latest, editing] : latest

  return (
    <section className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="space-y-1">
          <h2 className="text-2xl">{m.speakers_title()}</h2>
          <p className="text-sm text-muted-foreground">{readOnly ?? m.speakers_description()}</p>
        </div>
        {readOnly ? null : (
          <SpeakerDialog
            orgSlug={orgSlug}
            event={event}
            trigger={<Button variant="outline">{m.speakers_add()}</Button>}
          />
        )}
      </header>
      {speakers.length ? (
        <ul className="divide-y border-y">
          {speakers.map((speaker) => (
            <li key={speaker.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3">
              <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
                <PersonAvatar person={speaker} size="sm" />
                <div className="min-w-0 wrap-anywhere">
                  <p className="font-semibold">{speaker.name}</p>
                  <SpeakerRole speaker={speaker} />
                  {readOnly && speaker.bio ? (
                    <p className="mt-2 max-w-[60ch] text-sm whitespace-pre-line">{speaker.bio}</p>
                  ) : null}
                </div>
              </div>
              {readOnly ? null : (
                <div className="flex gap-2">
                  <SpeakerDialog
                    orgSlug={orgSlug}
                    event={event}
                    speaker={speaker}
                    onOpenChange={(open) => setEditing(open ? speaker : null)}
                    trigger={
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label={m.speakers_edit_named({ name: speaker.name })}
                      >
                        {m.speakers_edit()}
                      </Button>
                    }
                  />
                  <RemoveSpeaker orgSlug={orgSlug} event={event} speaker={speaker} />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="border-y py-6 text-muted-foreground">{m.speakers_none()}</p>
      )}
    </section>
  )
}

/** Whether a write was refused because the Speaker changed, or was removed, since the page loaded them. */
function isOutdated(error: unknown) {
  return isCode(error, 'SPEAKER_CONFLICT') || isCode(error, 'NOT_FOUND')
}

/** Offers the latest Speakers after an outdated write; `onReloaded` gets none when they were removed. */
function OutdatedAlert({
  orgSlug,
  event,
  speakerId,
  onReloaded,
}: SpeakersProps & { speakerId: string; onReloaded: (latest: Speaker | undefined) => void }) {
  const queryClient = useQueryClient()
  const reload = useMutation({
    mutationFn: () =>
      queryClient.fetchQuery({ ...speakersQuery(orgSlug, event.shortCode), staleTime: 0 }),
    onSuccess: (speakers) => onReloaded(speakers.find(({ id }) => id === speakerId)),
  })
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <p>{reload.isError ? m.auth_something_wrong() : m.speakers_conflict()}</p>
        <Button variant="outline" disabled={reload.isPending} onClick={() => reload.mutate()}>
          {m.events_reload()}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** Adds a Speaker, or edits `speaker` and their photo, in a dialog. */
function SpeakerDialog({
  orgSlug,
  event,
  speaker,
  trigger,
  onOpenChange,
}: SpeakersProps & {
  speaker?: Speaker
  trigger: ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const show = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  // The copy the form edits. A background refetch mustn't replace what is being typed.
  const [loaded, setLoaded] = useState(speaker)
  // Keys the picker and the form, so only a Reload, not a new photo, drops what is typed.
  const [reloads, setReloads] = useState(0)
  const queryClient = useQueryClient()
  const code = event.shortCode
  const onSaved = (saved: Speaker) => {
    cacheSpeakers(queryClient, orgSlug, code, (cached) =>
      speaker ? cached.map((each) => (each.id === saved.id ? saved : each)) : [...cached, saved],
    )
    show(false)
  }
  const add = useMutation(orpc.event.addSpeaker.mutationOptions({ onSuccess: onSaved }))
  const update = useMutation(orpc.event.updateSpeaker.mutationOptions({ onSuccess: onSaved }))
  const save = loaded ? update : add
  const setPhoto = useMutation(
    orpc.event.setSpeakerPhoto.mutationOptions({
      onMutate: () => update.reset(),
      onSuccess: (saved, { speakerId }) => {
        setLoaded((current) => current && { ...current, ...saved })
        cacheSpeakers(queryClient, orgSlug, code, (cached) =>
          cached.map((each) => (each.id === speakerId ? { ...each, ...saved } : each)),
        )
      },
    }),
  )
  const writing = save.isPending || setPhoto.isPending
  const outdatedAlert = (error: unknown) =>
    loaded && isOutdated(error) ? (
      <OutdatedAlert
        orgSlug={orgSlug}
        event={event}
        speakerId={loaded.id}
        onReloaded={(latest) => {
          update.reset()
          setPhoto.reset()
          if (!latest) return show(false)
          setLoaded(latest)
          setReloads((count) => count + 1)
        }}
      />
    ) : null
  const saveOutdated = outdatedAlert(update.error)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (writing) return
        save.reset()
        setPhoto.reset()
        setLoaded(speaker)
        show(next)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="max-h-[95dvh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            {loaded ? m.speakers_edit_named({ name: loaded.name }) : m.speakers_add_title()}
          </DialogTitle>
        </DialogHeader>
        {loaded ? (
          <ImagePicker
            key={`photo-${reloads}`}
            label={m.speakers_photo()}
            preview={<PersonAvatar person={loaded} size="xl" />}
            hasImage={loaded.photoUrl !== null}
            ratio="1:1"
            outputWidth={1024}
            disabled={writing}
            alert={outdatedAlert(setPhoto.error) ?? undefined}
            save={async (file) => {
              const { id: speakerId, version } = loaded
              await setPhoto.mutateAsync({ orgSlug, code, speakerId, version, file })
            }}
          />
        ) : (
          <p className="text-sm text-muted-foreground">{m.speakers_photo_later()}</p>
        )}
        <SpeakerForm
          key={`form-${reloads}`}
          speaker={loaded}
          saving={save.isPending}
          disabled={writing}
          error={saveOutdated ? null : errorMessage(save.error)}
          onSave={(input) => {
            if (loaded) {
              const { id: speakerId, version } = loaded
              update.mutate({ orgSlug, code, speakerId, version, speaker: input })
            } else add.mutate({ orgSlug, code, speaker: input })
          }}
        />
        {saveOutdated}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" disabled={writing}>
              {m.dialog_close()}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const invalidMessage: Record<keyof SpeakerInput, () => string> = {
  name: m.speakers_name_invalid,
  headline: m.speakers_headline_invalid,
  company: m.speakers_company_invalid,
  bio: m.speakers_bio_invalid,
}

const fieldAtPath = { name: 'name', headline: 'headline', company: 'company', bio: 'bio' } as const

function SpeakerForm({
  speaker,
  saving,
  disabled,
  error,
  onSave,
}: {
  speaker: Speaker | undefined
  saving: boolean
  disabled: boolean
  error: string | null
  onSave: (input: SpeakerInput) => void
}) {
  const form = useForm({
    defaultValues: {
      name: speaker?.name ?? '',
      headline: speaker?.headline ?? '',
      company: speaker?.company ?? '',
      bio: speaker?.bio ?? '',
    },
    validators: {
      onSubmit: ({ value }) => {
        const result = speakerInput.safeParse(value)
        if (result.success) return undefined
        return { fields: issuesByField(result.error.issues, fieldAtPath, invalidMessage).fields }
      },
    },
    onSubmit: ({ value }) => onSave(value),
  })

  return (
    <form
      method="post"
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Field name="name">
        {(field) => (
          <TextField
            field={field}
            label={m.speakers_field_name()}
            maxLength={speakerLimits.name}
            autoComplete="off"
            required
          />
        )}
      </form.Field>
      <form.Field name="headline">
        {(field) => (
          <TextField
            field={field}
            label={m.speakers_field_headline()}
            maxLength={speakerLimits.headline}
          />
        )}
      </form.Field>
      <form.Field name="company">
        {(field) => (
          <TextField
            field={field}
            label={m.speakers_field_company()}
            maxLength={speakerLimits.company}
            autoComplete="off"
          />
        )}
      </form.Field>
      <form.Field name="bio">
        {(field) => (
          <TextAreaField
            field={field}
            label={m.speakers_field_bio()}
            hint={m.speakers_field_bio_hint()}
            maxLength={speakerLimits.bio}
          />
        )}
      </form.Field>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" disabled={disabled}>
        {saving ? m.events_saving() : m.speakers_save()}
      </Button>
    </form>
  )
}

/** Removes a Speaker once the organizer confirms. */
function RemoveSpeaker({ orgSlug, event, speaker }: SpeakersProps & { speaker: Speaker }) {
  const queryClient = useQueryClient()
  const code = event.shortCode
  // The copy the person confirms. A background refetch mustn't have them remove a newer one unseen.
  const [loaded, setLoaded] = useState(speaker)
  const remove = useMutation(orpc.event.removeSpeaker.mutationOptions())

  return (
    <ConfirmCancel
      trigger={
        <Button
          variant="outline"
          size="sm"
          aria-label={m.speakers_remove_named({ name: speaker.name })}
          onClick={() => setLoaded(speaker)}
        >
          {m.speakers_remove()}
        </Button>
      }
      title={m.speakers_remove_title({ name: loaded.name })}
      description={[m.speakers_remove_description()]}
      keepLabel={m.speakers_remove_keep()}
      confirmLabel={m.speakers_remove()}
      pendingLabel={m.speakers_removing()}
      mutation={remove}
      alert={
        isOutdated(remove.error) ? (
          <OutdatedAlert
            orgSlug={orgSlug}
            event={event}
            speakerId={speaker.id}
            onReloaded={(latest) => {
              if (latest) setLoaded(latest)
              remove.reset()
            }}
          />
        ) : null
      }
      onConfirm={(close) =>
        remove.mutate(
          { orgSlug, code, speakerId: speaker.id, version: loaded.version },
          {
            onSuccess: () => {
              cacheSpeakers(queryClient, orgSlug, code, (cached) =>
                cached.filter((each) => each.id !== speaker.id),
              )
              close()
            },
          },
        )
      }
    />
  )
}
