import { useForm } from '@tanstack/react-form'
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { type SpeakerInput, speakerInput, speakerLimits } from '@venuta/core/rules'
import { ArrowDown, ArrowUp, Plus } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { ImagePicker } from '#/components/image-picker'
import { LoadMore } from '#/components/load-more'
import { TextAreaField, TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardRow,
  CardRows,
  CardTitle,
} from '#/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { textFieldProps } from '#/lib/form-field'
import { issuesByField } from '#/lib/form-issues'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import {
  cacheSpeakers,
  type Event,
  type Speaker,
  sessionsQuery,
  speakerMatchesQuery,
  speakersQuery,
} from '#/modules/event/event.queries'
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
  const queryClient = useQueryClient()
  const code = event.shortCode
  const reorder = useMutation(
    orpc.event.reorderSpeakers.mutationOptions({
      onSuccess: (_, { speakerIds }) => {
        const place = ({ id }: Speaker) =>
          speakerIds.includes(id) ? speakerIds.indexOf(id) : speakerIds.length
        cacheSpeakers(queryClient, orgSlug, code, (cached) =>
          [...cached].sort((a, b) => place(a) - place(b)),
        )
      },
      // Awaited, so the refusal shows together with the current list.
      onError: () =>
        queryClient.invalidateQueries({ queryKey: speakersQuery(orgSlug, code).queryKey }),
    }),
  )
  const reorderError = errorMessage(reorder.error)
  const swapButton = (from: number, to: number) => {
    const [moved, other] = [speakers[from], speakers[to]]
    return {
      variant: 'outline',
      size: 'icon-sm',
      pending: reorder.isPending,
      // `disabled` would drop the focus the moved Speaker keeps.
      'aria-disabled': !moved || !other,
      onClick: () => {
        if (!moved || !other) return
        const swapped = speakers.map((each, at) => (at === from ? other : at === to ? moved : each))
        reorder.mutate({ orgSlug, code, speakerIds: swapped.map(({ id }) => id) })
      },
    } as const
  }

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.speakers_title()}</CardTitle>
        <CardDescription>{readOnly ?? m.speakers_description()}</CardDescription>
        {readOnly ? null : (
          <CardAction>
            <SpeakerDialog
              orgSlug={orgSlug}
              event={event}
              trigger={
                <Button>
                  <Plus aria-hidden />
                  {m.speakers_add()}
                </Button>
              }
            />
          </CardAction>
        )}
      </CardHeader>
      {reorderError ? (
        <CardContent>
          <Alert variant="destructive">
            <AlertDescription>{reorderError}</AlertDescription>
          </Alert>
        </CardContent>
      ) : null}
      {speakers.length ? (
        <CardRows>
          {speakers.map((speaker, index) => (
            <li key={speaker.id}>
              <CardRow className="flex-wrap">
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
                    <Button
                      {...swapButton(index, index - 1)}
                      aria-label={m.speakers_move_up({ name: speaker.name })}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      {...swapButton(index, index + 1)}
                      aria-label={m.speakers_move_down({ name: speaker.name })}
                    >
                      <ArrowDown />
                    </Button>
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
              </CardRow>
            </li>
          ))}
        </CardRows>
      ) : (
        <CardContent className="text-muted-foreground">{m.speakers_none()}</CardContent>
      )}
    </Card>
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
        <Button variant="outline" pending={reload.isPending} onClick={() => reload.mutate()}>
          {m.events_reload()}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** Adds a Speaker, new or picked from another Event, or edits `speaker` and their photo, in a dialog. */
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
  const copy = useMutation(
    orpc.event.copySpeaker.mutationOptions({
      onSuccess: onSaved,
      // A refusal means the Speakers changed elsewhere.
      onError: () => {
        void queryClient.invalidateQueries({ queryKey: speakersQuery(orgSlug, code).queryKey })
        void queryClient.invalidateQueries({ queryKey: orpc.event.speakerMatches.key() })
      },
    }),
  )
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
  const writing = save.isPending || copy.isPending || setPhoto.isPending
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
        copy.reset()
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
            writing={writing}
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
          writing={writing}
          error={saveOutdated ? null : errorMessage(save.error)}
          matches={(name) =>
            loaded ? null : (
              <SpeakerMatches
                orgSlug={orgSlug}
                event={event}
                name={name}
                writing={writing}
                error={errorMessage(copy.error)}
                onPick={(speakerId) => {
                  add.reset()
                  copy.mutate({ orgSlug, code, speakerId })
                }}
              />
            )
          }
          onSave={(input) => {
            if (loaded) {
              const { id: speakerId, version } = loaded
              update.mutate({ orgSlug, code, speakerId, version, speaker: input })
            } else {
              copy.reset()
              add.mutate({ orgSlug, code, speaker: input })
            }
          }}
        />
        {saveOutdated}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" pending={writing}>
              {m.dialog_close()}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function SpeakerMatches({
  orgSlug,
  event,
  name,
  writing,
  error,
  onPick,
}: SpeakersProps & {
  name: string
  writing: boolean
  error: string | null
  onPick: (speakerId: string) => void
}) {
  const search = name.trim()
  const found = useInfiniteQuery({
    ...speakerMatchesQuery(orgSlug, event.shortCode, search),
    enabled: search !== '',
    placeholderData: keepPreviousData,
  })
  const matches = (search && found.data?.pages.flatMap((page) => page.items)) || []
  return (
    <>
      <p aria-live="polite" className="text-sm text-muted-foreground not-empty:mt-2">
        {found.isError ? m.speakers_matches_failed() : matches.length ? m.speakers_matches() : null}
      </p>
      {matches.length ? (
        <ul className="mt-2 max-h-52 divide-y overflow-y-auto rounded-md border">
          {matches.map((match) => (
            <li key={match.id}>
              <button
                type="button"
                // `disabled` would drop the focus.
                aria-disabled={writing}
                onClick={() => {
                  if (!writing) onPick(match.id)
                }}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-accent hover:text-accent-foreground focus-visible:-outline-offset-2 aria-disabled:opacity-50"
              >
                <PersonAvatar person={match} size="sm" />
                <span className="min-w-0 wrap-anywhere">
                  <span className="block font-semibold">{match.name}</span>
                  <SpeakerRole speaker={match} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {matches.length && !found.isPlaceholderData ? (
        <div className="mt-2 empty:hidden">
          <LoadMore query={found} />
        </div>
      ) : null}
      {error ? (
        <div className="mt-2">
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        </div>
      ) : null}
    </>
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
  writing,
  error,
  matches,
  onSave,
}: {
  speaker: Speaker | undefined
  saving: boolean
  writing: boolean
  error: string | null
  matches: (name: string) => ReactNode
  onSave: (input: SpeakerInput) => void
}) {
  const [typedName, setTypedName] = useState('')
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
      <div>
        <form.Field
          name="name"
          listeners={{ onChangeDebounceMs: 250, onChange: ({ value }) => setTypedName(value) }}
        >
          {(field) => (
            <TextField
              {...textFieldProps(field)}
              label={m.speakers_field_name()}
              maxLength={speakerLimits.name}
              autoComplete="off"
              required
            />
          )}
        </form.Field>
        {matches(typedName)}
      </div>
      <form.Field name="headline">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.speakers_field_headline()}
            maxLength={speakerLimits.headline}
          />
        )}
      </form.Field>
      <form.Field name="company">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.speakers_field_company()}
            maxLength={speakerLimits.company}
            autoComplete="off"
          />
        )}
      </form.Field>
      <form.Field name="bio">
        {(field) => (
          <TextAreaField
            {...textFieldProps(field)}
            label={m.speakers_field_bio()}
            maxLength={speakerLimits.bio}
          />
        )}
      </form.Field>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" pending={writing}>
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
  const { data: sessions } = useSuspenseQuery(sessionsQuery(orgSlug, code))
  const theirs = sessions.filter(({ speakers }) => speakers.some(({ id }) => id === speaker.id))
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
      description={[
        m.speakers_remove_description(),
        ...(theirs.length
          ? [m.speakers_remove_sessions({ titles: theirs.map(({ title }) => title).join(', ') })]
          : []),
      ]}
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
