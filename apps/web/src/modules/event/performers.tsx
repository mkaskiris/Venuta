import { useForm } from '@tanstack/react-form'
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import {
  type PerformerInput,
  type PerformerKind,
  performerInput,
  performerKinds,
  performerLimits,
} from '@venuta/core/rules'
import { Plus } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { CheckedForm } from '#/components/checked-form'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { ImagePicker } from '#/components/image-picker'
import { LoadMore } from '#/components/load-more'
import { MoveButtons } from '#/components/move-buttons'
import { ReloadAlert } from '#/components/reload-alert'
import { Field, TextAreaField, TextField } from '#/components/text-field'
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
  DialogContent,
  DialogHeader,
  DialogMessage,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { fieldProps, textFieldProps } from '#/lib/form-field'
import { checkedBy, fieldErrors } from '#/lib/form-issues'
import { inOrderOf } from '#/lib/in-order-of'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { useKeptRow } from '#/lib/use-kept-row'
import {
  cachePerformers,
  type Event,
  type Performer,
  performerMatchesQuery,
  performersQuery,
  sessionsQuery,
} from '#/modules/event/event.queries'
import { performerKindNames } from '#/modules/event/performer-kind'
import { PerformerHeadline, PerformerRole } from '#/modules/event/public-performers'
import { PersonAvatar } from '#/modules/identity/person-avatar'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

interface PerformersProps {
  orgSlug: string
  event: Event
}

/**
 * An Event's Performers, in the order its public page lists them. Owners and admins add, edit and
 * remove them unless `readOnly` says why not, which shows each bio in the list instead.
 */
export function Performers({
  orgSlug,
  event,
  readOnly,
}: PerformersProps & { readOnly: string | null }) {
  const { data: latest } = useSuspenseQuery(performersQuery(orgSlug, event.shortCode))
  const { rows: performers, keep } = useKeptRow(latest)
  const queryClient = useQueryClient()
  const code = event.shortCode
  const reorder = useMutation(
    orpc.event.reorderPerformers.mutationOptions({
      onSuccess: (_, { performerIds }) =>
        cachePerformers(queryClient, orgSlug, code, (cached) => inOrderOf(performerIds, cached)),
      // Awaited, so the refusal shows together with the current list.
      onError: () =>
        queryClient.invalidateQueries({ queryKey: performersQuery(orgSlug, code).queryKey }),
    }),
  )
  const reorderError = errorMessage(reorder.error)

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.performers_title()}</CardTitle>
        <CardDescription>{readOnly ?? m.performers_description()}</CardDescription>
        {readOnly ? null : (
          <CardAction>
            <PerformerDialog
              orgSlug={orgSlug}
              event={event}
              trigger={
                <Button>
                  <Plus aria-hidden />
                  {m.performers_add()}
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
      {performers.length ? (
        <CardRows>
          {performers.map((performer, index) => (
            <li key={performer.id}>
              <CardRow className="flex-wrap">
                <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
                  <PersonAvatar person={performer} size="sm" />
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-semibold">
                      {performer.name}
                      <PerformerRole kind={performer.kind} />
                    </p>
                    <PerformerHeadline performer={performer} />
                    {readOnly && performer.bio ? (
                      <p className="mt-2 max-w-[60ch] text-sm whitespace-pre-line">
                        {performer.bio}
                      </p>
                    ) : null}
                  </div>
                </div>
                {readOnly ? null : (
                  <div className="flex gap-2">
                    <MoveButtons
                      ids={performers.map(({ id }) => id)}
                      index={index}
                      name={performer.name}
                      pending={reorder.isPending}
                      onMove={(performerIds) => reorder.mutate({ orgSlug, code, performerIds })}
                    />
                    <PerformerDialog
                      orgSlug={orgSlug}
                      event={event}
                      performer={performer}
                      onOpenChange={(open) => keep(open ? performer : null)}
                      trigger={
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={m.performers_edit_named({ name: performer.name })}
                        >
                          {m.performers_edit()}
                        </Button>
                      }
                    />
                    <RemovePerformer orgSlug={orgSlug} event={event} performer={performer} />
                  </div>
                )}
              </CardRow>
            </li>
          ))}
        </CardRows>
      ) : (
        <CardContent className="text-muted-foreground">{m.performers_none()}</CardContent>
      )}
    </Card>
  )
}

/** Whether a write was refused because the Performer changed, or was removed, since the page loaded them. */
function isOutdated(error: unknown) {
  return isCode(error, 'PERFORMER_CONFLICT') || isCode(error, 'NOT_FOUND')
}

/** Offers the latest Performers after an outdated write; `onReloaded` gets none when they were removed. */
function OutdatedAlert({
  orgSlug,
  event,
  performerId,
  onReloaded,
}: PerformersProps & { performerId: string; onReloaded: (latest: Performer | undefined) => void }) {
  const queryClient = useQueryClient()
  return (
    <ReloadAlert
      message={m.performers_conflict()}
      onReload={async () => {
        const performers = await queryClient.fetchQuery({
          ...performersQuery(orgSlug, event.shortCode),
          staleTime: 0,
        })
        onReloaded(performers.find(({ id }) => id === performerId))
      }}
    />
  )
}

/** Adds a Performer, new or picked from another Event, or edits `performer` and their photo, in a dialog. */
function PerformerDialog({
  orgSlug,
  event,
  performer,
  trigger,
  onOpenChange,
}: PerformersProps & {
  performer?: Performer
  trigger: ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const show = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  // The copy the form edits. A background refetch mustn't replace what is being typed.
  const [loaded, setLoaded] = useState(performer)
  // Keys the picker and the form, so only a Reload, not a new photo, drops what is typed.
  const [reloads, setReloads] = useState(0)
  const queryClient = useQueryClient()
  const code = event.shortCode
  const onSaved = (saved: Performer) => {
    cachePerformers(queryClient, orgSlug, code, (cached) =>
      performer ? cached.map((each) => (each.id === saved.id ? saved : each)) : [...cached, saved],
    )
    show(false)
  }
  const add = useMutation(orpc.event.addPerformer.mutationOptions({ onSuccess: onSaved }))
  const copy = useMutation(
    orpc.event.copyPerformer.mutationOptions({
      onSuccess: onSaved,
      // A refusal means the Performers changed elsewhere.
      onError: () => {
        void queryClient.invalidateQueries({ queryKey: performersQuery(orgSlug, code).queryKey })
        void queryClient.invalidateQueries({ queryKey: orpc.event.performerMatches.key() })
      },
    }),
  )
  const update = useMutation(orpc.event.updatePerformer.mutationOptions({ onSuccess: onSaved }))
  const save = loaded ? update : add
  const setPhoto = useMutation(
    orpc.event.setPerformerPhoto.mutationOptions({
      onMutate: () => update.reset(),
      onSuccess: (saved, { performerId }) => {
        setLoaded((current) => current && { ...current, ...saved })
        cachePerformers(queryClient, orgSlug, code, (cached) =>
          cached.map((each) => (each.id === performerId ? { ...each, ...saved } : each)),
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
        performerId={loaded.id}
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
        save.reset()
        copy.reset()
        setPhoto.reset()
        setLoaded(performer)
        show(next)
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        pending={writing}
        aria-describedby={undefined}
        className="max-h-[95dvh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            {loaded ? m.performers_edit_named({ name: loaded.name }) : m.performers_add_title()}
          </DialogTitle>
        </DialogHeader>
        {loaded ? (
          <ImagePicker
            key={`photo-${reloads}`}
            label={m.performers_photo()}
            preview={<PersonAvatar person={loaded} size="xl" />}
            hasImage={loaded.photoUrl !== null}
            compact
            round
            ratio="1:1"
            outputWidth={1024}
            writing={writing}
            alert={outdatedAlert(setPhoto.error) ?? undefined}
            save={async (file) => {
              const { id: performerId, version } = loaded
              await setPhoto.mutateAsync({ orgSlug, code, performerId, version, file })
            }}
          />
        ) : (
          <p className="text-sm text-muted-foreground">{m.performers_photo_later()}</p>
        )}
        <PerformerForm
          key={`form-${reloads}`}
          performer={loaded}
          saving={save.isPending}
          writing={writing}
          error={saveOutdated ? null : errorMessage(save.error)}
          matches={(name) =>
            loaded ? null : (
              <PerformerMatches
                orgSlug={orgSlug}
                event={event}
                name={name}
                writing={writing}
                error={errorMessage(copy.error)}
                onPick={(performerId) => {
                  add.reset()
                  copy.mutate({ orgSlug, code, performerId })
                }}
              />
            )
          }
          onSave={(input) => {
            if (loaded) {
              const { id: performerId, version } = loaded
              update.mutate({ orgSlug, code, performerId, version, performer: input })
            } else {
              copy.reset()
              add.mutate({ orgSlug, code, performer: input })
            }
          }}
        />
        <DialogMessage>{saveOutdated}</DialogMessage>
      </DialogContent>
    </Dialog>
  )
}

function PerformerMatches({
  orgSlug,
  event,
  name,
  writing,
  error,
  onPick,
}: PerformersProps & {
  name: string
  writing: boolean
  error: string | null
  onPick: (performerId: string) => void
}) {
  const search = name.trim()
  const found = useInfiniteQuery({
    ...performerMatchesQuery(orgSlug, event.shortCode, search),
    enabled: search !== '',
    placeholderData: keepPreviousData,
  })
  const matches = (search && found.data?.pages.flatMap((page) => page.items)) || []
  return (
    <>
      <p aria-live="polite" className="text-sm text-muted-foreground not-empty:mt-2">
        {found.isError
          ? m.performers_matches_failed()
          : matches.length
            ? m.performers_matches()
            : null}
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
                  <span className="block font-semibold">
                    {match.name}
                    <PerformerRole kind={match.kind} />
                  </span>
                  <PerformerHeadline performer={match} />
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
          <DialogMessage>
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          </DialogMessage>
        </div>
      ) : null}
    </>
  )
}

const invalidMessage: Record<Exclude<keyof PerformerInput, 'kind'>, () => string> = {
  name: m.performers_name_invalid,
  headline: m.performers_headline_invalid,
  company: m.performers_company_invalid,
  bio: m.performers_bio_invalid,
}

const fieldAtPath = { name: 'name', headline: 'headline', company: 'company', bio: 'bio' } as const

function PerformerForm({
  performer,
  saving,
  writing,
  error,
  matches,
  onSave,
}: {
  performer: Performer | undefined
  saving: boolean
  writing: boolean
  error: string | null
  matches: (name: string) => ReactNode
  onSave: (input: PerformerInput) => void
}) {
  const [typedName, setTypedName] = useState('')
  const form = useForm({
    defaultValues: {
      kind: performer?.kind ?? performerKinds[0],
      name: performer?.name ?? '',
      headline: performer?.headline ?? '',
      company: performer?.company ?? '',
      bio: performer?.bio ?? '',
    },
    ...checkedBy((values: PerformerInput) =>
      fieldErrors(performerInput.safeParse(values), fieldAtPath, invalidMessage, values),
    ),
    onSubmit: ({ value }) => onSave(value),
  })

  return (
    <CheckedForm form={form}>
      <div>
        <form.Field
          name="name"
          listeners={{ onChangeDebounceMs: 250, onChange: ({ value }) => setTypedName(value) }}
        >
          {(field) => (
            <TextField
              {...textFieldProps(field)}
              label={m.performers_field_name()}
              maxLength={performerLimits.name}
              autoComplete="off"
              required
            />
          )}
        </form.Field>
        {matches(typedName)}
      </div>
      <form.Field name="kind">
        {(field) => (
          <Field {...fieldProps(field)} label={m.performers_field_kind()}>
            {(control) => (
              <NativeSelect
                {...control}
                onBlur={field.handleBlur}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value as PerformerKind)}
              >
                {performerKinds.map((kind) => (
                  <NativeSelectOption key={kind} value={kind}>
                    {performerKindNames[kind]({ count: 1 })}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </Field>
        )}
      </form.Field>
      <form.Field name="headline">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.performers_field_headline()}
            maxLength={performerLimits.headline}
          />
        )}
      </form.Field>
      <form.Field name="company">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.performers_field_company()}
            maxLength={performerLimits.company}
            autoComplete="off"
          />
        )}
      </form.Field>
      <form.Field name="bio">
        {(field) => (
          <TextAreaField
            {...textFieldProps(field)}
            label={m.performers_field_bio()}
            maxLength={performerLimits.bio}
          />
        )}
      </form.Field>
      <DialogMessage>
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </DialogMessage>
      <div className="flex justify-end">
        <Button type="submit" pending={writing} working={saving}>
          {saving ? m.events_saving() : m.performers_save()}
        </Button>
      </div>
    </CheckedForm>
  )
}

/** Removes a Performer once the organizer confirms. */
function RemovePerformer({
  orgSlug,
  event,
  performer,
}: PerformersProps & { performer: Performer }) {
  const queryClient = useQueryClient()
  const code = event.shortCode
  // The copy the person confirms. A background refetch mustn't have them remove a newer one unseen.
  const [loaded, setLoaded] = useState(performer)
  const { data: sessions } = useSuspenseQuery(sessionsQuery(orgSlug, code))
  const theirs = sessions.filter(({ performers }) =>
    performers.some(({ id }) => id === performer.id),
  )
  const remove = useMutation(orpc.event.removePerformer.mutationOptions())

  return (
    <ConfirmCancel
      trigger={
        <Button
          variant="outline"
          size="sm"
          aria-label={m.performers_remove_named({ name: performer.name })}
          onClick={() => setLoaded(performer)}
        >
          {m.performers_remove()}
        </Button>
      }
      title={m.performers_remove_title({ name: loaded.name })}
      description={[
        m.performers_remove_description(),
        ...(theirs.length
          ? [m.performers_remove_sessions({ titles: theirs.map(({ title }) => title).join(', ') })]
          : []),
      ]}
      keepLabel={m.performers_remove_keep()}
      confirmLabel={m.performers_remove()}
      pendingLabel={m.performers_removing()}
      mutation={remove}
      alert={
        isOutdated(remove.error) ? (
          <OutdatedAlert
            orgSlug={orgSlug}
            event={event}
            performerId={performer.id}
            onReloaded={(latest) => {
              if (latest) setLoaded(latest)
              remove.reset()
            }}
          />
        ) : null
      }
      onConfirm={(close) =>
        remove.mutate(
          { orgSlug, code, performerId: performer.id, version: loaded.version },
          {
            onSuccess: () => {
              cachePerformers(queryClient, orgSlug, code, (cached) =>
                cached.filter((each) => each.id !== performer.id),
              )
              close()
            },
          },
        )
      }
    />
  )
}
