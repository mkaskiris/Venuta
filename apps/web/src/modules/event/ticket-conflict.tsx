import { useMutation } from '@tanstack/react-query'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { m } from '#/paraglide/messages'

export function TicketConflict({ reload }: { reload: () => Promise<void> }) {
  const reloading = useMutation({ mutationFn: reload })
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <p>{reloading.isError ? m.auth_something_wrong() : m.registration_conflict()}</p>
        <Button
          type="button"
          variant="outline"
          pending={reloading.isPending}
          onClick={() => reloading.mutate()}
        >
          {m.events_reload()}
        </Button>
      </AlertDescription>
    </Alert>
  )
}
