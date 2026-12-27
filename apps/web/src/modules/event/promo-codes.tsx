import { useMutation, useQueryClient, useSuspenseInfiniteQuery } from '@tanstack/react-query'
import type { PromoCode } from '@venuta/core'
import { type Currency, formatMoney } from '@venuta/core/rules'
import { Check, CircleCheck, CircleOff, Link, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ConfirmCancelDialog } from '#/components/confirm-cancel'
import { CardLoadMore } from '#/components/load-more'
import { ReloadAlert } from '#/components/reload-alert'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { CapacityBar } from '#/components/ui/capacity-bar'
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
import { Menu, MenuItem } from '#/components/ui/menu'
import { StatusText } from '#/components/ui/status-text'
import { errorMessage } from '#/lib/orpc-errors'
import { useKeptRow } from '#/lib/use-kept-row'
import {
  cachePromoCodes,
  type Event,
  promoCodesQuery,
  reloadPromoCode,
} from '#/modules/event/event.queries'
import { discountText } from '#/modules/event/price'
import { outdatedMessage, PromoCodeDialog } from '#/modules/event/promo-code-form'
import { promoCodeLink } from '#/modules/event/promo-code-link'
import { formatInZone } from '#/modules/event/wall-clock'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/**
 * An Event's promo codes. Every Member sees them and copies their links; owners and admins add,
 * edit, turn off and delete them unless `readOnly` says why not.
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
  const { rows: promoCodes, keep } = useKeptRow(query.data.pages.flatMap(({ items }) => items))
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
            <PromoCodeDialog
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
            <PromoCodeItem
              key={promoCode.id}
              orgSlug={orgSlug}
              event={event}
              promoCode={promoCode}
              readOnly={readOnly !== null}
              copied={copied === promoCode.code}
              onCopy={() => copy.mutate(promoCode.code)}
              onEditing={(open) => keep(open ? promoCode : null)}
            />
          ))}
        </CardRows>
      ) : (
        <CardContent className="text-sm text-muted-foreground">{m.promo_codes_none()}</CardContent>
      )}
      <CardLoadMore query={query} />
    </Card>
  )
}

type Target = { orgSlug: string; event: Event; promoCode: PromoCode }

function PromoCodeItem({
  readOnly,
  copied,
  onCopy,
  onEditing,
  ...target
}: Target & {
  readOnly: boolean
  copied: boolean
  onCopy: () => void
  onEditing: (open: boolean) => void
}) {
  const { orgSlug, event, promoCode } = target
  const { code } = promoCode
  const queryClient = useQueryClient()
  const turn = useMutation(
    orpc.event.turnPromoCode.mutationOptions({
      onSuccess: (saved) =>
        cachePromoCodes(queryClient, orgSlug, event.shortCode, (cached) =>
          cached.map((each) => (each.id === saved.id ? saved : each)),
        ),
    }),
  )
  return (
    <li>
      <CardRow className="flex-wrap">
        <div className="min-w-0 flex-1 basis-60 text-sm wrap-anywhere">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <p className="font-bold tracking-wide">{code}</p>
            <StatusText variant={promoCode.state} />
          </div>
          <p className="mt-0.5 text-muted-foreground">{termsOf(promoCode, event)}</p>
        </div>
        <Brought promoCode={promoCode} currency={event.currency} />
        <div className="flex items-center gap-1">
          <Button
            variant="outline"
            aria-label={
              copied
                ? m.promo_codes_link_copied_label({ code })
                : m.promo_codes_copy_link_label({ code })
            }
            onClick={onCopy}
          >
            {copied ? <Check aria-hidden /> : <Link aria-hidden />}
            {copied ? m.promo_codes_link_copied() : m.promo_codes_copy_link()}
          </Button>
          {readOnly ? null : (
            <>
              <PromoCodeDialog
                {...target}
                onOpenChange={onEditing}
                trigger={
                  <Button variant="outline" aria-label={m.promo_codes_edit_title({ code })}>
                    {m.promo_codes_edit()}
                  </Button>
                }
              />
              <PromoCodeMenu
                {...target}
                turning={turn.isPending ? turn.variables.on : null}
                onTurn={(on) =>
                  turn.mutate({ orgSlug, code: event.shortCode, promoCodeId: promoCode.id, on })
                }
              />
            </>
          )}
        </div>
        {turn.isError ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(turn.error)}</AlertDescription>
          </Alert>
        ) : null}
      </CardRow>
    </li>
  )
}

/** The tickets a promo code sold, or its places used when it has a limit, and its sales. */
function Brought({ promoCode, currency }: { promoCode: PromoCode; currency: Currency }) {
  const { maxTickets, usedCount, soldCount, salesCents } = promoCode
  const unpaid = usedCount - soldCount
  return (
    <div className="flex w-full items-center gap-6 text-sm tabular-nums sm:w-auto">
      <div className="w-40">
        {maxTickets === null ? (
          m.promo_codes_tickets_sold({ count: soldCount, tickets: numberText(soldCount) })
        ) : (
          <div className="space-y-1.5">
            <p>
              {m.promo_codes_places_used({
                count: maxTickets,
                used: numberText(usedCount),
                tickets: numberText(maxTickets),
              })}
            </p>
            <CapacityBar taken={usedCount} capacity={maxTickets} />
            {unpaid ? (
              <p className="text-muted-foreground">
                {m.promo_codes_being_paid({ tickets: numberText(unpaid) })}
              </p>
            ) : null}
          </div>
        )}
      </div>
      <div className="min-w-24">
        <p className="font-semibold">{formatMoney(salesCents, currency, getLocale())}</p>
        <p className="text-muted-foreground">{m.promo_codes_sales()}</p>
      </div>
    </div>
  )
}

const numberText = (count: number) => count.toLocaleString(getLocale())

/** Turns a promo code off or on, and deletes one nobody has used once the organizer confirms. */
function PromoCodeMenu({
  orgSlug,
  event,
  promoCode,
  turning,
  onTurn,
}: Target & {
  /** What it is being turned to, or null. */
  turning: boolean | null
  onTurn: (on: boolean) => void
}) {
  const queryClient = useQueryClient()
  const remove = useMutation(orpc.event.deletePromoCode.mutationOptions())
  // The copy the person confirms. A background refetch mustn't have them delete a newer one unseen.
  const [loaded, setLoaded] = useState(promoCode)
  const outdated = outdatedMessage(remove.error)
  const [confirming, setConfirming] = useState(false)
  const isOff = promoCode.state === 'off'

  return (
    <>
      <Menu
        label={m.menu_label({ name: promoCode.code })}
        pendingLabel={
          turning !== null && (turning ? m.promo_codes_turning_on() : m.promo_codes_turning_off())
        }
      >
        <MenuItem disabled={turning !== null} onSelect={() => onTurn(isOff)}>
          {isOff ? <CircleCheck aria-hidden /> : <CircleOff aria-hidden />}
          {isOff ? m.promo_codes_turn_on() : m.promo_codes_turn_off()}
        </MenuItem>
        {promoCode.hasRegistrations ? null : (
          <MenuItem
            variant="destructive"
            onSelect={() => {
              setLoaded(promoCode)
              setConfirming(true)
            }}
          >
            <Trash2 aria-hidden />
            {m.promo_codes_delete()}
          </MenuItem>
        )}
      </Menu>
      <ConfirmCancelDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={m.promo_codes_delete_title({ code: loaded.code })}
        description={[m.promo_codes_delete_description()]}
        keepLabel={m.promo_codes_delete_keep()}
        confirmLabel={m.promo_codes_delete()}
        pendingLabel={m.promo_codes_deleting()}
        mutation={remove}
        alert={
          outdated ? (
            <ReloadAlert
              message={outdated}
              onReload={async () => {
                const latest = await reloadPromoCode(
                  queryClient,
                  orgSlug,
                  event.shortCode,
                  loaded.id,
                )
                if (latest) setLoaded(latest)
                remove.reset()
              }}
            />
          ) : null
        }
        onConfirm={(close) =>
          remove.mutate(
            {
              orgSlug,
              code: event.shortCode,
              promoCodeId: loaded.id,
              version: loaded.version,
            },
            {
              onSuccess: () => {
                cachePromoCodes(queryClient, orgSlug, event.shortCode, (cached) =>
                  cached.filter(({ id }) => id !== loaded.id),
                )
                // Read again: once every code shown is deleted, the next ones take their place.
                void queryClient.invalidateQueries({
                  queryKey: promoCodesQuery(orgSlug, event.shortCode).queryKey,
                })
                close()
              },
            },
          )
        }
      />
    </>
  )
}

/** What the promo code gives, when and on what, such as "20% off · until Jan 15, 2027, 11:59 PM GMT+1". */
function termsOf(promoCode: PromoCode, { currency, timeZone }: Event) {
  const names = promoCode.ticketTypes.map(({ name }) => name)
  return [
    discountLabel(promoCode.discount, currency),
    periodLabel(promoCode, timeZone),
    names.length
      ? m.promo_codes_only({ ticketTypes: new Intl.ListFormat(getLocale()).format(names) })
      : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

function discountLabel(discount: PromoCode['discount'], currency: Currency) {
  if (!discount) return m.promo_codes_no_discount()
  const off = discountText(discount, currency)
  return off === null ? m.promo_codes_free() : m.promo_codes_off_each({ discount: off })
}

function periodLabel({ startsAt, endsAt, state }: PromoCode, timeZone: string) {
  const start = startsAt && formatInZone(startsAt, timeZone)
  const end = endsAt && formatInZone(endsAt, timeZone)
  if (end && state === 'ended') return m.promo_codes_ended({ end })
  if (start && end) return m.promo_codes_from_until({ start, end })
  if (start) return m.promo_codes_from({ start })
  return end ? m.promo_codes_until({ end }) : null
}
