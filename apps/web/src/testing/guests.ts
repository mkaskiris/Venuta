import { randomUUID } from 'node:crypto'

let test = randomUUID()

/** Gives every guest a new address. setup.ts calls it before each test. */
export function renewGuestEmails() {
  test = randomUUID()
}

/**
 * `name`'s address in the running test. No other test uses it, so together they don't reach the
 * limit on guest ticket emails to one address.
 */
export const guestEmail = (name: string) => `${test}-${name}@example.com`

/** A guest to arrange outside a test: read the email inside one, where it is that test's own. */
export const guestNamed = (name: string) => ({
  name,
  get email() {
    return guestEmail(name.toLowerCase())
  },
})
