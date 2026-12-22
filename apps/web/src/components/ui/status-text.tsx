import { cn } from "cn"
import { Check, Clock, Tag, X } from "lucide-react"
import { m } from "#/paraglide/messages"

const statuses = {
  done: { label: m.status_done, icon: Check, color: "text-success" },
  paid: { label: m.attendees_payment_paid, icon: Check, color: "text-success" },
  free: { label: m.ticket_types_free, icon: Tag, color: "text-muted-foreground" },
  paymentPending: { label: m.status_payment_pending, icon: Clock, color: "text-warning" },
  cancelled: { label: m.events_status_cancelled, icon: X, color: "text-destructive" },
  draft: { label: m.events_status_draft, icon: null, color: "text-muted-foreground" },
  published: { label: m.events_status_published, icon: null, color: "text-success" },
}

export function StatusText({ variant }: { variant: keyof typeof statuses }) {
  const { label, icon: Icon, color } = statuses[variant]
  return (
    <span
      data-slot="status-text"
      className={cn("inline-flex items-center gap-1.5 text-[13px] font-semibold", color)}
    >
      {Icon ? (
        <Icon aria-hidden="true" className="size-4" />
      ) : (
        <span aria-hidden="true" className="size-[7px] rounded-full bg-current" />
      )}
      {label()}
    </span>
  )
}
