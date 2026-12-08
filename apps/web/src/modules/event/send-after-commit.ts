import type { Recipient } from '@venuta/core'
import type * as registrationEmails from '#/modules/event/registration-email.server'

/**
 * Runs `deliver` after the write committed, so a failure is logged as `what`
 * rather than undoing the write. Failed recipients are logged by id, never address.
 */
export async function sendAfterCommit(
  what: string,
  deliver: (emails: typeof registrationEmails) => Promise<{ failed: Recipient[] } | undefined>,
): Promise<void> {
  try {
    // Loaded here so a Worker cold start for any other procedure skips React Email
    // (the chunk is ~318 KB, ~15 ms to evaluate in Node).
    const emails = await import('#/modules/event/registration-email.server')
    const failed = (await deliver(emails))?.failed ?? []
    if (failed.length) {
      console.error(
        `${what} failed for ${failed.length} recipients`,
        failed.map((recipient) => recipient.id),
      )
    }
  } catch (error) {
    console.error(`${what} failed`, error)
  }
}
