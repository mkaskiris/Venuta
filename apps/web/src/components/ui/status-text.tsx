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
  working: { label: m.promo_codes_state_working, icon: null, color: "text-success" },
  scheduled: { label: m.promo_codes_state_scheduled, icon: Clock, color: "text-warning" },
  used_up: { label: m.promo_codes_state_used_up, icon: null, color: "text-muted-foreground" },
  ended: { label: m.promo_codes_state_ended, icon: null, color: "text-muted-foreground" },
  off: { label: m.promo_codes_state_off, icon: null, color: "text-muted-foreground" },
  on_sale: { label: m.ticket_types_on_sale, icon: null, color: "text-success" },
  not_on_sale_yet: { label: m.registration_not_on_sale_yet, icon: Clock, color: "text-warning" },
  sales_ended: { label: m.registration_sales_ended, icon: null, color: "text-muted-foreground" },
  published: { label: m.events_status_published, icon: null, color: "text-success" },
}

export function StatusText({ variant }: { variant: keyof typeof statuses }) {
  const { label, icon: Icon, color } = statuses[variant]
  return (
    <span
      data-slot="status-text"
      className={cn("inline-flex w-fit items-center gap-1.5 rounded-full bg-[color-mix(in_srgb,currentColor_var(--status-tint),var(--background))] px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap", color)}
    >
      {Icon ? (
        <Icon aria-hidden="true" className="size-3.5" />
      ) : (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      )}
      {label()}
    </span>
  )
}
