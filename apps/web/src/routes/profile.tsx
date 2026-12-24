import type { ORPCError } from '@orpc/client'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { type ProfileInput, profileLimits } from '@venuta/core/rules'
import { type FormEvent, useState } from 'react'
import { ImagePicker } from '#/components/image-picker'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { changedFields } from '#/lib/changed-fields'
import { isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
import { restartFetch } from '#/lib/restart-fetch'
import { AuthCard } from '#/modules/identity/auth-card'
import { PersonAvatar } from '#/modules/identity/person-avatar'
import { client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export const Route = createFileRoute('/profile')({
  ssr: 'data-only',
  // Fetched fresh on every visit, so a Person who signed out is sent to sign in.
  loader: async ({ context, location }) => {
    try {
      await context.queryClient.fetchQuery(orpc.profile.get.queryOptions())
    } catch (error) {
      if (isCode(error, 'UNAUTHORIZED')) throw toSignIn(location)
      throw error
    }
  },
  component: ProfilePage,
})

type Field = keyof ProfileInput

const fieldError: Record<Field, () => string> = {
  name: m.profile_name_invalid,
  headline: m.profile_headline_invalid,
  company: m.profile_company_invalid,
}

function ProfilePage() {
  const { data: profile } = useSuspenseQuery({
    ...orpc.profile.get.queryOptions(),
    // The loader just fetched it.
    refetchOnMount: false,
  })
  // Keyed by its Person, so a refetch after someone else signed in drops the first one's typing.
  return <ProfileEditor key={profile.personId} profile={profile} />
}

function ProfileEditor({ profile }: { profile: Awaited<ReturnType<typeof client.profile.get>> }) {
  // The Profile as this form loaded or last saved it. A background refetch mustn't replace what is being typed.
  const [saved, setSaved] = useState(profile)
  const queryClient = useQueryClient()
  const profileKey = orpc.profile.get.queryKey()
  const [pending, setPending] = useState(false)
  const [invalid, setInvalid] = useState<Field[]>([])
  const [outcome, setOutcome] = useState<'saved' | 'failed' | null>(null)

  async function savePhoto(file: File | null) {
    const { photoUrl } = await client.profile.setPhoto({ file })
    queryClient.setQueryData(profileKey, (current) => current && { ...current, photoUrl })
    restartFetch(queryClient, profileKey)
    queryClient.setQueryData(orpc.me.queryKey(), (current) => current && { ...current, photoUrl })
    restartFetch(queryClient, orpc.me.queryKey())
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setPending(true)
    setInvalid([])
    setOutcome(null)
    try {
      const updated = await client.profile.update(
        changedFields(data, {
          name: saved.name,
          headline: saved.headline,
          company: saved.company,
        }),
      )
      queryClient.setQueryData(profileKey, updated)
      restartFetch(queryClient, profileKey)
      setSaved(updated)
      // `me` and Member lists show the Profile's name, so they changed too.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: orpc.me.queryKey() }),
        queryClient.invalidateQueries({ queryKey: orpc.member.key() }),
      ])
      setOutcome('saved')
    } catch (error) {
      const fields = invalidFields(error)
      setInvalid(fields)
      setOutcome(fields.length ? null : 'failed')
    }
    setPending(false)
  }

  return (
    <AuthCard
      title={m.profile_title()}
      description={m.profile_description()}
      footer={<Link to="/">{m.profile_back_home()}</Link>}
    >
      <ImagePicker
        label={m.profile_photo()}
        preview={<PersonAvatar person={profile} size="xl" />}
        hasImage={profile.photoUrl !== null}
        ratio="1:1"
        outputWidth={1024}
        round
        save={savePhoto}
      />
      {/* Keyed by the values it saves, so the inputs show them after a save. */}
      <form
        key={JSON.stringify([saved.name, saved.headline, saved.company])}
        method="post"
        onSubmit={onSubmit}
        className="grid gap-4"
        noValidate
      >
        <ProfileField
          name="name"
          label={m.profile_name()}
          defaultValue={saved.name}
          invalid={invalid}
          autoComplete="name"
          maxLength={profileLimits.name}
          required
        />
        <ProfileField
          name="headline"
          label={m.profile_headline()}
          defaultValue={saved.headline}
          invalid={invalid}
          maxLength={profileLimits.headline}
        />
        <ProfileField
          name="company"
          label={m.profile_company()}
          defaultValue={saved.company}
          invalid={invalid}
          autoComplete="organization"
          maxLength={profileLimits.company}
        />
        {outcome === 'failed' ? (
          <Alert variant="destructive">
            <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
          </Alert>
        ) : null}
        {outcome === 'saved' ? (
          <output className="text-sm font-semibold text-success">{m.profile_saved()}</output>
        ) : null}
        <Button type="submit" disabled={pending}>
          {pending ? m.profile_saving() : m.profile_save()}
        </Button>
      </form>
    </AuthCard>
  )
}

function ProfileField({
  name,
  label,
  defaultValue,
  invalid,
  ...input
}: {
  name: Field
  label: string
  defaultValue: string | null
  invalid: Field[]
} & Omit<React.ComponentProps<typeof Input>, 'name' | 'defaultValue'>) {
  const error = invalid.includes(name) ? fieldError[name]() : null
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        defaultValue={defaultValue ?? ''}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${name}-error` : undefined}
        {...input}
      />
      {error ? (
        <p id={`${name}-error`} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

/** The Profile fields the server rejected, from oRPC's input validation error. */
function invalidFields(error: unknown): Field[] {
  if (!isCode(error, 'BAD_REQUEST')) return []
  const issues = (error as ORPCError<string, { issues?: { path?: unknown[] }[] }>).data?.issues
  return (issues ?? [])
    .map((issue) => issue.path?.[0])
    .filter((field): field is Field => typeof field === 'string' && field in fieldError)
}
