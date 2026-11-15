import { ORPCError } from '@orpc/client'
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, redirect, useHydrated } from '@tanstack/react-router'
import type { Profile } from '@venuta/core'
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
import { client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export const Route = createFileRoute('/profile')({
  // Fetched fresh on every visit, so a Person who signed out is sent to sign in.
  loader: async ({ context }) => {
    try {
      await context.queryClient.fetchQuery(orpc.profile.get.queryOptions())
    } catch (error) {
      if (isCode(error, 'UNAUTHORIZED')) throw redirect({ to: '/sign-in' })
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
  const { data: profile } = useSuspenseQuery(orpc.profile.get.queryOptions())
  const queryClient = useQueryClient()
  const hydrated = useHydrated()
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState<
    { saved: true } | { invalid: Field[] } | { failed: true } | null
  >(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setPending(true)
    setStatus(null)
    try {
      const saved = await client.profile.update({
        name: String(data.get('name')),
        headline: String(data.get('headline')),
        company: String(data.get('company')),
        avatarUrl: String(data.get('avatarUrl')),
      })
      queryClient.setQueryData(orpc.profile.get.queryKey(), saved)
      setStatus({ saved: true })
    } catch (error) {
      const invalid = invalidFields(error)
      setStatus(invalid.length ? { invalid } : { failed: true })
    }
    setPending(false)
  }

  const invalid = status && 'invalid' in status ? status.invalid : []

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
              maxLength={100}
              required
            />
            <ProfileField
              name="headline"
              label={m.profile_headline()}
              defaultValue={profile.headline}
              invalid={invalid}
              maxLength={120}
            />
            <ProfileField
              name="company"
              label={m.profile_company()}
              defaultValue={profile.company}
              invalid={invalid}
              autoComplete="organization"
              maxLength={100}
            />
            <ProfileField
              name="avatarUrl"
              label={m.profile_avatar_url()}
              hint={m.profile_avatar_url_hint()}
              defaultValue={profile.avatarUrl}
              invalid={invalid}
              type="url"
              maxLength={2048}
            />
            {status && 'failed' in status ? (
              <Alert variant="destructive">
                <AlertDescription>{m.auth_something_wrong()}</AlertDescription>
              </Alert>
            ) : null}
            {status && 'saved' in status ? (
              <output className="block text-sm text-muted-foreground">{m.profile_saved()}</output>
            ) : null}
            <Button type="submit" disabled={pending || !hydrated}>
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

function isCode(error: unknown, code: string) {
  return error instanceof ORPCError && error.code === code
}

/** The Profile fields the server rejected, from oRPC's input validation error. */
function invalidFields(error: unknown): Field[] {
  if (!isCode(error, 'BAD_REQUEST')) return []
  const issues = (error as ORPCError<string, { issues?: { path?: unknown[] }[] }>).data?.issues
  return (issues ?? [])
    .map((issue) => issue.path?.[0])
    .filter((field): field is Field => typeof field === 'string' && field in fieldError)
}
