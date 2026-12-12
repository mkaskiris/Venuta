import type { Attendee } from '@venuta/core'
import { type Currency, formatMoney } from '@venuta/core/rules'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

type Status = Attendee['status']

/** How the attendee list names a Registration's status. */
export function attendeeStatusLabel(status: Status): string {
  switch (status) {
    case 'pending':
      return m.attendees_status_pending()
    case 'active':
      return m.attendees_status_active()
    case 'cancelled':
      return m.attendees_status_cancelled()
    default:
      return status satisfies never
  }
}

/** Whether an organizer may cancel a Registration with `status`: only an active one. */
export function canCancelAttendee(status: Status): boolean {
  switch (status) {
    case 'active':
      return true
    case 'pending':
    case 'cancelled':
      return false
    default:
      return status satisfies never
  }
}

/** How the attendee list names where a paid Order's money stands; null for a Registration with no payment. */
export function paymentLabel(payment: Attendee['payment'], currency: Currency): string | null {
  if (!payment) return null
  switch (payment.status) {
    case 'paid':
      return m.attendees_payment_paid()
    case 'refunded':
      return m.attendees_payment_refunded()
    case 'partly_refunded':
      return m.attendees_payment_partly_refunded({
        amount: formatMoney(payment.refundedCents, currency, getLocale()),
      })
    case 'refund_failed':
      return m.attendees_payment_refund_failed()
    case 'needs_refund':
      return m.attendees_payment_needs_refund()
    default:
      return payment.status satisfies never
  }
}
