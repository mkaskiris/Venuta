import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PaymentAccountStatus } from '@venuta/core'
import { type PaymentCountry, paymentCountries } from '@venuta/core/rules'
import { useId, useState } from 'react'
import { canManagePayments } from '#/auth/roles'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { errorMessage } from '#/lib/orpc-errors'
import { ConfirmCancel } from '#/modules/event/confirm-cancel'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/** The Org's Stripe account: every Member sees its status; the owner connects and disconnects it. */
export function PaymentAccountCard({ orgSlug, role }: { orgSlug: string; role: string }) {
  const queryClient = useQueryClient()
  const statusQuery = orpc.paymentAccount.status.queryOptions({ input: { orgSlug } })
  const { data: status, error, isPending } = useQuery(statusQuery)
  const owner = canManagePayments(role)
  const onConnected = ({ onboardingUrl }: { onboardingUrl: string | null }) => {
    if (onboardingUrl) window.location.assign(onboardingUrl)
    else void queryClient.invalidateQueries({ queryKey: statusQuery.queryKey })
  }
  const connect = useMutation(
    orpc.paymentAccount.connect.mutationOptions({ onSuccess: onConnected }),
  )
  const connectNew = useMutation(
    orpc.paymentAccount.connectNew.mutationOptions({ onSuccess: onConnected }),
  )
  const disconnect = useMutation(
    orpc.paymentAccount.disconnect.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: statusQuery.queryKey }),
    }),
  )
  // Leaving for Stripe keeps the buttons disabled until the page unloads.
  const busy =
    connect.isPending || connect.isSuccess || connectNew.isPending || connectNew.isSuccess
  const writeError = errorMessage(connect.error ?? connectNew.error)

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>
          <h2 className="text-xl">{m.payments_title()}</h2>
        </CardTitle>
        <CardDescription>{m.payments_description()}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {isPending ? (
          <p className="text-sm text-muted-foreground">{m.payments_checking()}</p>
        ) : null}
        {error ? (
          <Alert variant="destructive">
            <AlertDescription>{errorMessage(error)}</AlertDescription>
          </Alert>
        ) : null}
        {status ? <p className="text-sm">{stateText(status.state)}</p> : null}
        {status && 'defaultCurrency' in status && status.defaultCurrency ? (
          <p className="text-sm text-muted-foreground">
            {m.payments_currency({ currency: status.defaultCurrency.toUpperCase() })}
          </p>
        ) : null}
        {writeError ? (
          <Alert variant="destructive">
            <AlertDescription>{writeError}</AlertDescription>
          </Alert>
        ) : null}
        {status && owner ? (
          status.state === 'not_connected' ? (
            status.previousAccount ? (
              <div className="space-y-4">
                <Button disabled={busy} onClick={() => connect.mutate({ orgSlug })}>
                  {busy
                    ? m.payments_opening()
                    : status.previousAccount.displayName
                      ? m.payments_reconnect({ name: status.previousAccount.displayName })
                      : m.payments_reconnect_unnamed()}
                </Button>
                <CountryForm
                  label={m.payments_new_account()}
                  variant="outline"
                  busy={busy}
                  onSubmit={(country) => connectNew.mutate({ orgSlug, country })}
                />
              </div>
            ) : (
              <CountryForm
                label={m.payments_connect()}
                busy={busy}
                onSubmit={(country) => connect.mutate({ orgSlug, country })}
              />
            )
          ) : (
            <div className="flex flex-wrap gap-2">
              {status.state === 'onboarding_incomplete' ? (
                <Button disabled={busy} onClick={() => connect.mutate({ orgSlug })}>
                  {busy ? m.payments_opening() : m.payments_resume()}
                </Button>
              ) : null}
              <ConfirmCancel
                trigger={
                  <Button variant="outline" disabled={busy}>
                    {m.payments_disconnect()}
                  </Button>
                }
                title={m.payments_disconnect_title()}
                description={[m.payments_disconnect_description()]}
                keepLabel={m.payments_disconnect_keep()}
                confirmLabel={m.payments_disconnect()}
                pendingLabel={m.payments_disconnecting()}
                mutation={disconnect}
                onConfirm={(close) => disconnect.mutate({ orgSlug }, { onSuccess: close })}
              />
            </div>
          )
        ) : null}
        {status && !owner ? (
          <p className="text-sm text-muted-foreground">{m.payments_owner_only()}</p>
        ) : null}
      </CardContent>
    </Card>
  )
}

function stateText(state: PaymentAccountStatus['state']) {
  switch (state) {
    case 'not_connected':
      return m.payments_not_connected()
    case 'onboarding_incomplete':
      return m.payments_onboarding_incomplete()
    case 'restricted':
      return m.payments_restricted()
    case 'can_take_payments':
      return m.payments_can_take_payments()
    case 'unreachable':
      return m.payments_unreachable()
  }
}

/** The browser's region when a Stripe account can be in it. */
function browserCountry(): string {
  const region = new Intl.Locale(navigator.language).maximize().region
  return paymentCountries.find((country) => country === region) ?? ''
}

/** A new Stripe account: the owner picks its country, which Stripe never lets change. */
function CountryForm({
  label,
  variant,
  busy,
  onSubmit,
}: {
  label: string
  variant?: 'outline'
  busy: boolean
  onSubmit: (country: PaymentCountry) => void
}) {
  const id = useId()
  const [country, setCountry] = useState(browserCountry)
  const names = new Intl.DisplayNames([getLocale()], { type: 'region' })
  const options = paymentCountries
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, getLocale()))

  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault()
        const picked = paymentCountries.find((code) => code === country)
        if (picked) onSubmit(picked)
      }}
    >
      <Label htmlFor={`${id}-country`}>{m.payments_country()}</Label>
      <NativeSelect
        id={`${id}-country`}
        value={country}
        onChange={(event) => setCountry(event.target.value)}
        required
        aria-describedby={`${id}-hint`}
      >
        <NativeSelectOption value="" disabled>
          {m.payments_country_pick()}
        </NativeSelectOption>
        {options.map(({ code, name }) => (
          <NativeSelectOption key={code} value={code}>
            {name}
          </NativeSelectOption>
        ))}
      </NativeSelect>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {m.payments_country_hint()}
      </p>
      <Button type="submit" variant={variant} disabled={busy}>
        {busy ? m.payments_opening() : label}
      </Button>
    </form>
  )
}
