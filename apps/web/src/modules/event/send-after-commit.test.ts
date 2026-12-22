import { inspect } from 'node:util'
import { ResendMailer } from '@venuta/adapters/mail'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sendAfterCommit } from './send-after-commit'

const ada = { id: 'ada', email: 'ada@example.com' }
const bob = { id: 'bob', email: 'bob@example.com' }
const message = {
  from: { email: 'no-reply@venuta.test' },
  subject: 'Your ticket',
  html: '<p>See you there</p>',
  attachments: [{ filename: 'event.ics', contentType: 'text/calendar', content: 'BEGIN' }],
}

/** Resend, answering `ada`'s copy with a rejection that repeats the whole request. */
function mailerRejectingAda() {
  const accepted: string[] = []
  const mailer = new ResendMailer({
    apiKey: 're_test_key',
    fetch: async (_url, init) => {
      const body = String(init?.body)
      if (body.includes(ada.email)) return new Response(body, { status: 422 })
      accepted.push(...JSON.parse(body).to)
      return Response.json({ id: 'email-1' })
    },
  })
  return { mailer, accepted }
}

describe('sendAfterCommit', () => {
  const log = vi.spyOn(console, 'error')
  beforeEach(() => {
    log.mockReset().mockImplementation(() => {})
  })
  afterEach(() => {
    const logged = inspect(log.mock.calls, { depth: null })
    for (const sensitive of [ada.email, message.html, 'event.ics', 'QkVHSU4=']) {
      expect(logged).not.toContain(sensitive)
    }
  })

  it('logs the id, cause and status of a rejected email', async () => {
    const { mailer } = mailerRejectingAda()

    await sendAfterCommit('Ticket email', ada.id, async () => {
      await mailer.send({ ...message, to: [ada] })
    })

    expect(log.mock.calls).toEqual([
      ['Ticket email failed', [{ id: 'ada', cause: 'rejected', status: 422 }]],
    ])
  })

  it('logs the cause beside each failed recipient of an attendee-wide email, and still emails the rest', async () => {
    const { mailer, accepted } = mailerRejectingAda()

    await sendAfterCommit('Event emails', null, () => mailer.sendToEach(message, [ada, bob]))

    expect(accepted).toEqual([bob.email])
    expect(log.mock.calls).toEqual([
      ['Event emails failed for 1 recipients', [{ id: 'ada', cause: 'rejected', status: 422 }]],
    ])
  })

  it.each([
    ['a single-recipient', 'ada', [{ id: 'ada', error: 'TypeError' }]],
    ['an attendee-wide', null, [{ error: 'TypeError' }]],
  ])('logs only the name of an error that isn’t a mail error, from %s email', async (_, id, logged) => {
    await sendAfterCommit('Ticket email', id, async () => {
      throw new TypeError(`Failed query: ${ada.email}`, { cause: new Error(message.html) })
    })

    expect(log.mock.calls).toEqual([['Ticket email failed', logged]])
  })
})
