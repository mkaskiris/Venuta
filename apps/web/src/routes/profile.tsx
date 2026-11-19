import type { ORPCError } from '@orpc/client'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import type { Profile } from '@venuta/core'
import { imageUrlLimits, profileLimits } from '@venuta/core/rules'
import { type FormEvent, useState } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { isCode } from '#/lib/orpc-errors'
import { toSignIn } from '#/lib/redirect'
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

type Field = keyof Profile

const fieldError: Record<Field, () => string> = {
  name: m.profile_name_invalid,
  headline: m.profile_headline_invalid,
  company: m.profile_company_invalid,
  avatarUrl: m.profile_avatar_url_invalid,
}

function ProfilePage() {
  const { data: profile } = useSuspenseQuery({
    ...orpc.profile.get.queryOptions(),
    // The loader just fetched it.
    refetchOnMount: false,
  })
  const queryClient = useQueryClient()
  const [pending, setPending] = useState(false)
  const [invalid, setInvalid] = useState<Field[]>([])
  const [outcome, setOutcome] = useState<'saved' | 'failed' | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setPending(true)
    setInvalid([])
    setOutcome(null)
    try {
      const saved = await client.profile.update({
        name: String(data.get('name')),
        headline: String(data.get('headline')),
        company: String(data.get('company')),
        avatarUrl: String(data.get('avatarUrl')),
      })
      queryClient.setQueryData(orpc.profile.get.queryKey(), saved)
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
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 className="text-2xl">{m.profile_title()}</h1>
          </CardTitle>
          <CardDescription>{m.profile_description()}</CardDescription>
        </CardHeader>
        <CardContent>
          {/* Keyed by the saved values, so the inputs show them after a save. */}
          <form
            key={JSON.stringify(profile)}
            method="post"
            onSubmit={onSubmit}
            className="space-y-4"
            noValidate
          >
            <ProfileField
              name="name"
              label={m.profile_name()}
              defaultValue={profile.name}
              invalid={invalid}
              autoComplete="name"
              maxLength={profileLimits.name}
              required
            />
            <ProfileField
              name="headline"
              label={m.profile_headline()}
              defaultValue={profile.headline}
              invalid={invalid}
              maxLength={profileLimits.headline}
            />
            <ProfileField
              name="company"
              label={m.profile_company()}
              defaultValue={profile.company}
              invalid={invalid}
              autoComplete="organization"
              maxLength={profileLimits.company}
            />
            <ProfileField
              name="avatarUrl"
              label={m.profile_avatar_url()}
              hint={m.profile_avatar_url_hint()}
              defaultValue={profile.avatarUrl}
              invalid={invalid}
              type="url"
              maxLength={imageUrlLimits.max}
            />
            {outcome === 'failed' ? (
              <Alert variant="destructive">
                <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
              </Alert>
            ) : null}
            {outcome === 'saved' ? (
              <output className="block text-sm text-muted-foreground">{m.profile_saved()}</output>
            ) : null}
            <Button type="submit" disabled={pending}>
              {pending ? m.profile_saving() : m.profile_save()}
            </Button>
          </form>
        </CardContent>
        <CardFooter className="text-sm text-muted-foreground">
          <Link to="/" className="underline">
            {m.profile_back_home()}
          </Link>
        </CardFooter>
      </Card>
    </main>
  )
}

function ProfileField({
  name,
  label,
  hint,
  defaultValue,
  invalid,
  ...input
}: {
  name: Field
  label: string
  hint?: string
  defaultValue: string | null
  invalid: Field[]
} & Omit<React.ComponentProps<typeof Input>, 'name' | 'defaultValue'>) {
  const error = invalid.includes(name) ? fieldError[name]() : null
  const describedBy = [hint && `${name}-hint`, error && `${name}-error`].filter(Boolean).join(' ')
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        id={name}
        name={name}
        defaultValue={defaultValue ?? ''}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy || undefined}
        {...input}
      />
      {hint ? (
        <p id={`${name}-hint`} className="text-sm text-muted-foreground">
          {hint}
        </p>
      ) : null}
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
