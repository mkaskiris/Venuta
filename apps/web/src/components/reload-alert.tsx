import { useMutation } from '@tanstack/react-query'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { m } from '#/paraglide/messages'

/** Offers the latest after an outdated write. A failed `onReload` shows, and can be tried again. */
export function ReloadAlert({
  intro,
  message,
  onReload,
}: {
  /** Says which write was refused, where its control isn't on screen. */
  intro?: string | undefined
  message: string
  onReload: () => Promise<unknown>
}) {
  const reload = useMutation({ mutationFn: onReload })
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {intro ? <p>{intro}</p> : null}
        <p>{reload.isError ? m.auth_something_wrong() : message}</p>
        <Button
          type="button"
          variant="outline"
          pending={reload.isPending}
          onClick={() => reload.mutate()}
        >
          {m.events_reload()}
        </Button>
      </AlertDescription>
    </Alert>
  )
}
