import { useInfiniteQuery } from '@tanstack/react-query'
import { LoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardRow, CardRows } from '#/components/ui/card'
import { m } from '#/paraglide/messages'
import { myInvitationsQuery, roleLabel, useAnswerInvitation } from './invitation.queries'

/**
 * The signed-in Person's open invitations. A Person who signs up after being
 * invited finds theirs here.
 */
export function MyInvitations() {
  const invitations = useInfiniteQuery(myInvitationsQuery())
  const { mutate, isPending, isError, variables } = useAnswerInvitation()
  const items = invitations.data?.pages.flatMap((page) => page.items) ?? []
  if (!items.length && !isError) return null

  return (
    <section aria-labelledby="invitations" className="grid gap-3">
      <h2 id="invitations" className="sr-only">
        {m.home_invitations_title()}
      </h2>
      {isError ? (
        <Alert variant="destructive">
          <AlertDescription>{m.invitation_invalid_description()}</AlertDescription>
        </Alert>
      ) : null}
      {items.length ? (
        <Card size="compact">
          <CardRows>
            {items.map(({ id, orgName, role }) => {
              const answering = (answer: 'accept' | 'decline') =>
                isPending && variables.invitationId === id && variables.answer === answer
              return (
                <li key={id}>
                  <CardRow>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-4 gap-y-3">
                      <p className="min-w-0">
                        {m.home_invitation_item({ org: orgName, role: roleLabel(role) })}
                      </p>
                      <div className="flex gap-3">
                        <Button
                          variant="outline"
                          pending={isPending}
                          working={answering('decline')}
                          onClick={() => mutate({ invitationId: id, answer: 'decline' })}
                        >
                          {m.invitation_decline()}
                        </Button>
                        <Button
                          pending={isPending}
                          working={answering('accept')}
                          onClick={() => mutate({ invitationId: id, answer: 'accept' })}
                        >
                          {m.invitation_accept()}
                        </Button>
                      </div>
                    </div>
                  </CardRow>
                </li>
              )
            })}
          </CardRows>
        </Card>
      ) : null}
      <div className="justify-self-center empty:hidden">
        <LoadMore query={invitations} />
      </div>
    </section>
  )
}
