/**
 * The VAT inside a price that includes it, in minor units, rounded half up:
 * price × rate / (1 + rate), with the rate in basis points (2100 is 21%).
 * Integer arithmetic stays exact while price × rate is below 2^53.
 */
export function vatAmountCents(priceCents: number, vatRateBp: number): number {
  const divisor = 10_000 + vatRateBp
  return Math.floor((2 * priceCents * vatRateBp + divisor) / (2 * divisor))
}
