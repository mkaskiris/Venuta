import { useForm } from '@tanstack/react-form'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { PaymentAccountStatus } from '@venuta/core'
import { type PaymentCountry, paymentCountries, paymentCountry } from '@venuta/core/rules'
import { type ReactNode, useId, useState } from 'react'
import { canManagePayments } from '#/auth/roles'
import { CheckedForm } from '#/components/checked-form'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { Field } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '#/components/ui/card'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { fieldProps } from '#/lib/form-field'
import { checkedBy } from '#/lib/form-issues'
import { errorMessage } from '#/lib/orpc-errors'
import { paymentAccountQuery } from '#/modules/organization/payment-account.queries'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/** The Org's Stripe account, as Stripe reports it now. */
export function PaymentAccountSection({ orgSlug, role }: { orgSlug: string; role: string }) {
  const queryClient = useQueryClient()
  const statusQuery = paymentAccountQuery(orgSlug)
  const { data: status, error, isPending } = useQuery(statusQuery)
  const owner = canManagePayments(role)
  const onConnected = ({ onboardingUrl }: { onboardingUrl: string | null }) => {
    if (onboardingUrl) window.location.assign(onboardingUrl)
    else void queryClient.invalidateQueries({ queryKey: statusQuery.queryKey })
  }
  // A refused connect means Stripe or the Org changed since the status was read.
  const refreshStatus = () => queryClient.invalidateQueries({ queryKey: statusQuery.queryKey })
  const connect = useMutation(
    orpc.paymentAccount.connect.mutationOptions({ onSuccess: onConnected, onError: refreshStatus }),
  )
  const connectNew = useMutation(
    orpc.paymentAccount.connectNew.mutationOptions({
      onSuccess: onConnected,
      onError: refreshStatus,
    }),
  )
  const disconnect = useMutation(
    orpc.paymentAccount.disconnect.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: statusQuery.queryKey }),
    }),
  )
  // Leaving for Stripe keeps the buttons disabled until the page unloads.
  const openingNew = connectNew.isPending || connectNew.isSuccess
  const busy = connect.isPending || connect.isSuccess || openingNew
  const writeError = errorMessage(connect.error ?? connectNew.error)

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.payments_title()}</CardTitle>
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
        {writeError ? (
          <Alert variant="destructive">
            <AlertDescription>{writeError}</AlertDescription>
          </Alert>
        ) : null}
        {status ? (
          <StatusView
            status={status}
            owner={owner}
            busy={busy}
            openingNew={openingNew}
            onConnect={(country) => connect.mutate({ orgSlug, country })}
            onConnectNew={(country) => connectNew.mutate({ orgSlug, country })}
            disconnectButton={
              <ConfirmCancel
                trigger={
                  <Button variant="outline" pending={busy}>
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
            }
          />
        ) : null}
        {status && !owner ? (
          <p className="text-sm text-muted-foreground">{m.payments_owner_only()}</p>
        ) : null}
      </CardContent>
    </Card>
  )
}

type Actions = {
  owner: boolean
  busy: boolean
  /** What it is busy with is a new account. */
  openingNew: boolean
  /** Without a country, reconnects or resumes the stored account. */
  onConnect: (country?: PaymentCountry) => void
  onConnectNew: (country: PaymentCountry) => void
  disconnectButton: ReactNode
}

/** What Stripe reports, and the owner's buttons for it. */
function StatusView({ status, ...actions }: { status: PaymentAccountStatus } & Actions) {
  switch (status.state) {
    case 'not_connected':
      return <NotConnected previousAccount={status.previousAccount} {...actions} />
    case 'onboarding_incomplete':
      return (
        <Connected
          text={m.payments_onboarding_incomplete()}
          currency={status.defaultCurrency}
          resume
          {...actions}
        />
      )
    case 'restricted':
      return (
        <Connected text={m.payments_restricted()} currency={status.defaultCurrency} {...actions} />
      )
    case 'can_take_payments':
      return (
        <Connected
          text={m.payments_can_take_payments()}
          currency={status.defaultCurrency}
          {...actions}
        />
      )
    case 'unreachable':
      return <Connected text={m.payments_unreachable()} currency={null} {...actions} />
  }
}

function NotConnected({
  previousAccount,
  owner,
  busy,
  openingNew,
  onConnect,
  onConnectNew,
}: {
  previousAccount: Extract<PaymentAccountStatus, { state: 'not_connected' }>['previousAccount']
} & Actions) {
  const newAccount = (
    <CountryForm
      label={m.payments_new_account()}
      variant="outline"
      busy={busy}
      opening={openingNew}
      onSubmit={onConnectNew}
    />
  )
  return (
    <>
      <p className="font-semibold">{m.payments_not_connected()}</p>
      {owner && previousAccount === null ? (
        <CountryForm label={m.payments_connect()} busy={busy} opening={busy} onSubmit={onConnect} />
      ) : null}
      {owner && previousAccount === 'unreachable' ? (
        <>
          <p className="text-sm text-muted-foreground">{m.payments_previous_unreachable()}</p>
          {newAccount}
        </>
      ) : null}
      {owner && typeof previousAccount === 'object' && previousAccount ? (
        <>
          <Button pending={busy} working={busy && !openingNew} onClick={() => onConnect()}>
            {busy && !openingNew
              ? m.payments_opening()
              : previousAccount.displayName
                ? m.payments_reconnect({ name: previousAccount.displayName })
                : m.payments_reconnect_unnamed()}
          </Button>
          {newAccount}
        </>
      ) : null}
    </>
  )
}

function Connected({
  text,
  currency,
  resume = false,
  owner,
  busy,
  onConnect,
  disconnectButton,
}: { text: string; currency: string | null; resume?: boolean } & Actions) {
  return (
    <>
      <p className="font-semibold">{text}</p>
      {currency ? (
        <p className="text-sm text-muted-foreground">
          {m.payments_currency({ currency: currency.toUpperCase() })}
        </p>
      ) : null}
      {owner ? (
        <div className="flex flex-wrap gap-2">
          {resume ? (
            <Button working={busy} onClick={() => onConnect()}>
              {busy ? m.payments_opening() : m.payments_resume()}
            </Button>
          ) : null}
          {disconnectButton}
        </div>
      ) : null}
    </>
  )
}

/** The browser's region when a Stripe account can be in it. */
function browserCountry(): string {
  const region = new Intl.Locale(navigator.language).maximize().region
  return paymentCountry.safeParse(region).data ?? ''
}

/** A new Stripe account: the owner picks its country, which Stripe never lets change. */
function CountryForm({
  label,
  variant,
  busy,
  opening,
  onSubmit,
}: {
  label: string
  variant?: 'outline'
  busy: boolean
  /** This form is what it is busy with. */
  opening: boolean
  onSubmit: (country: PaymentCountry) => void
}) {
  const id = useId()
  const [defaultValues] = useState(() => ({ country: browserCountry() }))
  const form = useForm({
    defaultValues,
    ...checkedBy(({ country }: { country: string }) =>
      paymentCountry.safeParse(country).success
        ? undefined
        : { fields: { country: m.payments_country_pick() } },
    ),
    onSubmit: ({ value }) => onSubmit(paymentCountry.parse(value.country)),
  })
  const names = new Intl.DisplayNames([getLocale()], { type: 'region' })
  const options = paymentCountries
    .map((code) => ({ code, name: names.of(code) ?? code }))
    .sort((a, b) => a.name.localeCompare(b.name, getLocale()))

  return (
    <CheckedForm form={form}>
      <form.Field name="country">
        {(field) => (
          <Field
            name={`${id}-country`}
            label={m.payments_country()}
            hint={m.payments_country_hint()}
            error={fieldProps(field).error}
            required
          >
            {(control) => (
              <NativeSelect
                {...control}
                fullWidth
                value={field.state.value}
                onChange={(event) => field.handleChange(event.target.value)}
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
            )}
          </Field>
        )}
      </form.Field>
      <Button type="submit" variant={variant} pending={busy} working={opening}>
        {opening ? m.payments_opening() : label}
      </Button>
    </CheckedForm>
  )
}
