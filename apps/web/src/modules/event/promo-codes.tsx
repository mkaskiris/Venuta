import { useMutation, useSuspenseInfiniteQuery } from '@tanstack/react-query'
import type { PromoCode } from '@venuta/core'
import { type Currency, formatMoney, percentageText } from '@venuta/core/rules'
import { Check, Link, Plus } from 'lucide-react'
import { CardLoadMore } from '#/components/load-more'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardRow,
  CardRows,
  CardTitle,
} from '#/components/ui/card'
import { StatusText } from '#/components/ui/status-text'
import { type Event, promoCodesQuery } from '#/modules/event/event.queries'
import { AddPromoCode } from '#/modules/event/promo-code-form'
import { promoCodeLink } from '#/modules/event/promo-code-link'
import { formatInZone, hasPassed } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/**
 * An Event's promo codes. Every Member sees them and copies their links; owners and admins add
 * them unless `readOnly` says why not.
 */
export function PromoCodes({
  orgSlug,
  event,
  readOnly,
}: {
  orgSlug: string
  event: Event
  readOnly: string | null
}) {
  const query = useSuspenseInfiniteQuery(promoCodesQuery(orgSlug, event.shortCode))
  const promoCodes = query.data.pages.flatMap(({ items }) => items)
  // One for the whole list, so only the link copied last says so.
  const copy = useMutation({
    mutationFn: (code: string) => navigator.clipboard.writeText(promoCodeLink(event, code)),
    // It needs no network.
    networkMode: 'always',
  })
  const copied = copy.isSuccess ? copy.variables : null

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.promo_codes_title()}</CardTitle>
        <CardDescription>{readOnly ?? m.promo_codes_description()}</CardDescription>
        {readOnly ? null : (
          <CardAction>
            <AddPromoCode
              orgSlug={orgSlug}
              event={event}
              trigger={
                <Button>
                  <Plus aria-hidden />
                  {m.promo_codes_add()}
                </Button>
              }
            />
          </CardAction>
        )}
        <output className="sr-only">
          {copied === null ? null : m.promo_codes_link_copied_label({ code: copied })}
        </output>
      </CardHeader>
      {copy.isError ? (
        <CardContent>
          <Alert variant="destructive">
            <AlertDescription className="wrap-anywhere">
              {m.promo_codes_copy_failed({ link: promoCodeLink(event, copy.variables) })}
            </AlertDescription>
          </Alert>
        </CardContent>
      ) : null}
      {promoCodes.length ? (
        <CardRows>
          {promoCodes.map((promoCode) => (
            <li key={promoCode.id}>
              <CardRow className="flex-wrap">
                <div className="min-w-0 flex-1 basis-60 text-sm wrap-anywhere">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <p className="font-bold tracking-wide">{promoCode.code}</p>
                    <StatusText variant={promoCode.state} />
                  </div>
                  <p className="mt-0.5 text-muted-foreground">{termsOf(promoCode, event)}</p>
                </div>
                <Button
                  variant="outline"
                  aria-label={
                    copied === promoCode.code
                      ? m.promo_codes_link_copied_label({ code: promoCode.code })
                      : m.promo_codes_copy_link_label({ code: promoCode.code })
                  }
                  onClick={() => copy.mutate(promoCode.code)}
                >
                  {copied === promoCode.code ? <Check aria-hidden /> : <Link aria-hidden />}
                  {copied === promoCode.code
                    ? m.promo_codes_link_copied()
                    : m.promo_codes_copy_link()}
                </Button>
              </CardRow>
            </li>
          ))}
        </CardRows>
      ) : (
        <CardContent className="text-sm text-muted-foreground">{m.promo_codes_none()}</CardContent>
      )}
      <CardLoadMore query={query} />
    </Card>
  )
}

/** What the promo code gives and its limits, such as "20% off · until Jan 15, 2027, 11:59 PM GMT+1". */
function termsOf(promoCode: PromoCode, { currency, timeZone }: Event) {
  const { ticketTypes, maxTickets } = promoCode
  const names = ticketTypes.map(({ name }) => name)
  return [
    discountLabel(promoCode.discount, currency),
    periodLabel(promoCode, timeZone),
    names.length
      ? m.promo_codes_only({ ticketTypes: new Intl.ListFormat(getLocale()).format(names) })
      : null,
    maxTickets === null
      ? null
      : m.promo_codes_limit({ count: maxTickets, tickets: maxTickets.toLocaleString(getLocale()) }),
  ]
    .filter(Boolean)
    .join(' · ')
}

function discountLabel(discount: PromoCode['discount'], currency: Currency) {
  if (!discount) return m.promo_codes_no_discount()
  if (discount.kind === 'amount') {
    return m.promo_codes_off_each({ discount: formatMoney(discount.cents, currency, getLocale()) })
  }
  return discount.bp === 10_000
    ? m.promo_codes_free()
    : m.promo_codes_off_each({ discount: `${percentageText(discount.bp)}%` })
}

function periodLabel({ startsAt, endsAt }: PromoCode, timeZone: string) {
  const start = startsAt && formatInZone(startsAt, timeZone)
  const end = endsAt && formatInZone(endsAt, timeZone)
  if (end && hasPassed(endsAt)) return m.promo_codes_ended({ end })
  if (start && end) return m.promo_codes_from_until({ start, end })
  if (start) return m.promo_codes_from({ start })
  return end ? m.promo_codes_until({ end }) : null
}
