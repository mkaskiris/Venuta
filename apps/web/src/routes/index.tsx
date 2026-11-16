import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createFileRoute, Link } from '@tanstack/react-router'
import { OrgSwitcher } from '#/components/org-switcher'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { authClient } from '#/lib/auth-client'
import { myInvitationsQuery, roleLabel } from '#/lib/invitations'
import { type client, orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export const Route = createFileRoute('/')({ component: Home })

/** The signed-in Person, with their Profile's name and photo. */
type Me = Awaited<ReturnType<typeof client.me>>

function Home() {
  const me = useQuery(orpc.me.queryOptions({ retry: false }))

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-8">
      <h1 className="text-4xl font-bold">Venuta</h1>
      <Session me={me} />
    </main>
  )
}

function Session({ me }: { me: ReturnType<typeof useQuery<Me>> }) {
  if (me.isPending) return null
  // A failed refetch (e.g. after sign-out) keeps the old data, so check isSuccess.
  if (me.isSuccess) return <SignedIn person={me.data} />
  return (
    <div className="flex gap-2">
      <Button asChild>
        <Link to="/sign-up">{m.auth_sign_up()}</Link>
      </Button>
      <Button asChild variant="outline">
        <Link to="/sign-in">{m.auth_sign_in()}</Link>
      </Button>
    </div>
  )
}

function SignedIn({ person }: { person: Me }) {
  const queryClient = useQueryClient()

  async function signOut() {
    await authClient.signOut()
    await queryClient.invalidateQueries()
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-4">
        <p>{m.auth_signed_in_as({ name: person.name, email: person.email })}</p>
        <Button asChild variant="outline">
          <Link to="/profile">{m.profile_link()}</Link>
        </Button>
        <Button variant="outline" onClick={signOut}>
          {m.auth_sign_out()}
        </Button>
      </div>
      <MyInvitations />
      <OrgSwitcher />
      <Button asChild>
        <Link to="/new">{m.org_new_link()}</Link>
      </Button>
    </div>
  )
}

/**
 * The signed-in Person's open invitations. A Person who signs up after being
 * invited finds theirs here.
 */
function MyInvitations() {
  const queryClient = useQueryClient()
  const invitations = useQuery(myInvitationsQuery())
  const accept = useMutation({
    mutationFn: async (invitationId: string) => {
      const { error } = await authClient.organization.acceptInvitation({ invitationId })
      if (error) throw error
    },
    // The new Org shows in the Org switcher.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: myInvitationsQuery().queryKey }),
        queryClient.invalidateQueries({ queryKey: orpc.org.list.queryKey() }),
      ]),
  })
  if (!invitations.data?.length) return null

  return (
    <section className="space-y-2">
      <h2 className="text-sm font-medium text-muted-foreground">{m.home_invitations_title()}</h2>
      {accept.isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.invitation_invalid_description()}</AlertDescription>
        </Alert>
      ) : null}
      <ul className="space-y-2">
        {invitations.data.map((invitation) => (
          <li key={invitation.id} className="flex items-center justify-between gap-4">
            <span>
              {m.home_invitation_item({
                org: invitation.organizationName,
                role: roleLabel(invitation.role),
              })}
            </span>
            <Button
              size="sm"
              disabled={accept.isPending}
              onClick={() => accept.mutate(invitation.id)}
            >
              {m.invitation_accept()}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
