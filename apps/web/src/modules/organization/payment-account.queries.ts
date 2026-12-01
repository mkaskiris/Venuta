import { useQuery } from '@tanstack/react-query'
import { orpc } from '#/orpc/client'

/** The Org's Stripe account as Stripe reports it now. */
export function paymentAccountQuery(orgSlug: string) {
  return orpc.paymentAccount.status.queryOptions({ input: { orgSlug } })
}

/**
 * The Org's Stripe account's default currency, uppercase, or null when none is
 * connected or Stripe can't say. Advice only, so a failed read shows nothing.
 */
export function useAccountCurrency(orgSlug: string): string | null {
  const { data } = useQuery({ ...paymentAccountQuery(orgSlug), retry: false })
  if (!data || !('defaultCurrency' in data)) return null
  return data.defaultCurrency?.toUpperCase() ?? null
}
