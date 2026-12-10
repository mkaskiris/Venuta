import { type ReactNode, useState } from 'react'
import { Alert, AlertDescription } from '#/components/ui/alert'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '#/components/ui/alert-dialog'
import { Button } from '#/components/ui/button'
import { errorMessage } from '#/lib/orpc-errors'

/**
 * A destructive action the person confirms first. `onConfirm` runs it and calls
 * `close` once it lands; while it is pending the dialog stays open. A failure
 * shows `alert` when given, else the error's message.
 */
export function ConfirmCancel({
  trigger,
  title,
  description,
  children,
  keepLabel,
  confirmLabel,
  pendingLabel,
  mutation,
  alert,
  onConfirm,
}: {
  trigger: ReactNode
  title: string
  /** One paragraph each. */
  description: string[]
  /** Shown under the description, such as a link. */
  children?: ReactNode
  keepLabel: string
  confirmLabel: string
  pendingLabel: string
  mutation: { isPending: boolean; error: unknown; reset: () => void }
  alert?: ReactNode
  onConfirm: (close: () => void) => void
}) {
  const [open, setOpen] = useState(false)
  const error = errorMessage(mutation.error)

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (mutation.isPending) return
        mutation.reset()
        setOpen(next)
      }}
    >
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description.map((paragraph) => (
            <AlertDialogDescription key={paragraph}>{paragraph}</AlertDialogDescription>
          ))}
        </AlertDialogHeader>
        {children}
        {alert ??
          (error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null)}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={mutation.isPending}>{keepLabel}</AlertDialogCancel>
          {/* Not AlertDialogAction, which closes the dialog before the cancel lands. */}
          <Button
            variant="destructive"
            disabled={mutation.isPending}
            onClick={() => onConfirm(() => setOpen(false))}
          >
            {mutation.isPending ? pendingLabel : confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
