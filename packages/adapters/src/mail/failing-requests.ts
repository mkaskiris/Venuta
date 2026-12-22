import type { MailFailure } from '@venuta/core'

/** Test cases: ways a provider request fails, each naming the recipient in what comes back. */
export const failingRequests: [string, typeof fetch, MailFailure][] = [
  [
    'the provider rejects the message',
    async () => new Response('{"message":"Invalid: attendee@example.com"}', { status: 422 }),
    { cause: 'rejected', status: 422 },
  ],
  [
    'the provider never answers',
    async () => {
      throw new TypeError('fetch failed', { cause: new Error('for attendee@example.com') })
    },
    { cause: 'unreachable' },
  ],
]
