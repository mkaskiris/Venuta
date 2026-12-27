import { inspect } from 'node:util'
import { MailError } from '@venuta/core'
import { messageWithInlineImages } from '@venuta/core/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { failingRequests } from './failing-requests.ts'
import { ResendMailer } from './resend-mailer.ts'

const message = {
  from: { email: 'events@venuta.test', name: 'Venuta, Events' },
  to: [{ email: 'attendee@example.com' }],
  subject: 'Your ticket',
  html: '<p>See you there</p>',
}

function setup() {
  const fetchMock = vi.fn(async () => Response.json({ id: 'email-1' }))
  const mailer = new ResendMailer({ apiKey: 're_test_key', fetch: fetchMock })
  const sent = () => {
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    return { url, headers: init.headers, body: JSON.parse(init.body as string) }
  }
  return { fetchMock, mailer, sent }
}

describe('ResendMailer', () => {
  it('posts the message to the Resend API, unchanged when it has no attachments', async () => {
    const { mailer, sent } = setup()

    await mailer.send({
      ...message,
      to: [{ email: 'ada@example.com', name: 'Ada "A" L' }],
      replyTo: { email: 'help@acme.example' },
    })

    expect(sent().url).toBe('https://api.resend.com/emails')
    expect(sent().headers).toMatchObject({
      authorization: 'Bearer re_test_key',
      'user-agent': 'venuta',
    })
    expect(sent().body).toEqual({
      from: '"Venuta, Events" <events@venuta.test>',
      to: ['"Ada \\"A\\" L" <ada@example.com>'],
      reply_to: 'help@acme.example',
      subject: 'Your ticket',
      html: '<p>See you there</p>',
    })
  })

  it('posts a text file as base64', async () => {
    const { mailer, sent } = setup()

    await mailer.send({
      ...message,
      attachments: [{ filename: 'event.ics', contentType: 'text/calendar', content: 'Café\r\n' }],
    })

    expect(sent().body.attachments).toEqual([
      { filename: 'event.ics', content_type: 'text/calendar', content: 'Q2Fmw6kNCg==' },
    ])
  })

  it('posts inline PNGs with their content IDs, after the files and beside the text', async () => {
    const { mailer, sent } = setup()

    await mailer.send(messageWithInlineImages)

    expect(sent().body).not.toHaveProperty('reply_to')
    expect(sent().body.text).toBe('See you there')
    expect(sent().body.attachments).toEqual([
      {
        filename: 'event.ics',
        content_type: 'text/calendar',
        content:
          'QkVHSU46VkNBTEVOREFSDQpWRVJTSU9OOjIuMA0KQkVHSU46VkVWRU5UDQpTVU1NQVJZOkNhZsOpIG5pZ2h0DQpFTkQ6VkVWRU5UDQpFTkQ6VkNBTEVOREFSDQo=',
      },
      {
        filename: 'Ticket 2 - Φοιτητικό.pdf',
        content_type: 'application/pdf',
        content: 'JVBERgD/gAo=',
      },
      {
        filename: 'logo.png',
        content_type: 'image/png',
        content_id: 'logo',
        content:
          'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAOklEQVR42u3OMQ0AAAgDsKmZf0GIwQXhaFIBzbSvREhISEhISEhISEhISEhISEhISEhISEhISEjozgKL7GiXhJ7JqQAAAABJRU5ErkJggg==',
      },
      {
        filename: 'map.png',
        content_type: 'image/png',
        content_id: 'map',
        content:
          'iVBORw0KGgoAAAANSUhEUgAAAGAAAAAwCAIAAABhdOiYAAAAVklEQVR42u3QQQkAAAgEsCtjMuNbwgb+hcESLNXDIQoECRIkSJAgQYIQJEiQIEGCBAlCkCBBggQJEiQIQYIECRIkSJAgQQgSJEiQIEGCBCFIkCBBgn5YxUEXh1Dd5x0AAAAASUVORK5CYII=',
      },
    ])
  })

  it.each(
    failingRequests,
  )('throws a mail error holding nothing sensitive when %s', async (_, fetch, failure) => {
    const mailer = new ResendMailer({ apiKey: 're_test_key', fetch })

    const error = await mailer.send(message).catch((thrown: unknown) => thrown)

    expect(error).toBeInstanceOf(MailError)
    expect(error).toMatchObject({ failure })
    expect(inspect(error, { depth: null })).not.toContain('attendee@example.com')
  })

  describe('pacing', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    /** Resend's mock: answers each request with `responses` in turn, then 200s; records when each started. */
    function pacedSetup(...responses: Response[]) {
      vi.useFakeTimers()
      const startedAt: number[] = []
      const fetchMock = vi.fn(async () => {
        startedAt.push(Date.now())
        return responses.shift() ?? Response.json({ id: 'email-1' })
      })
      const mailer = new ResendMailer({ apiKey: 're_test_key', fetch: fetchMock })
      return { mailer, startedAt }
    }

    const recipients = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ email: `guest${i}@example.com` }))
    const { to: _, ...forEveryone } = message

    it('starts at most 10 requests in any second, Resend’s default limit', async () => {
      const { mailer, startedAt } = pacedSetup()

      const result = mailer.sendToEach(forEveryone, recipients(25))
      await vi.runAllTimersAsync()

      expect(await result).toEqual({ failed: [] })
      expect(startedAt).toHaveLength(25)
      const tenthBefore = startedAt.slice(10).map((at, i) => at - (startedAt[i] ?? at))
      expect(Math.min(...tenthBefore)).toBeGreaterThanOrEqual(1000)
    })

    it('waits out Retry-After on a 429, holding back every copy, then retries', async () => {
      const rateLimited = new Response('{"name":"rate_limit_exceeded"}', {
        status: 429,
        headers: { 'retry-after': '2' },
      })
      const { mailer, startedAt } = pacedSetup(rateLimited)

      const result = mailer.sendToEach(forEveryone, recipients(3))
      await vi.runAllTimersAsync()

      expect(await result).toEqual({ failed: [] })
      expect(startedAt).toHaveLength(4)
      const [first = 0, ...later] = startedAt
      expect(later.map((at) => at - first)).toEqual([2000, 2100, 2200])
    })

    it('gives up on a copy rate-limited three times', async () => {
      const rateLimited = () => new Response('{}', { status: 429, headers: { 'retry-after': '1' } })
      const { mailer, startedAt } = pacedSetup(rateLimited(), rateLimited(), rateLimited())

      const result = mailer.send(message)
      const settled = expect(result).rejects.toMatchObject({
        failure: { cause: 'rejected', status: 429 },
      })
      await vi.runAllTimersAsync()

      await settled
      expect(startedAt).toHaveLength(3)
    })

    it('holds back a waiting copy for Retry-After on the 429 that ends another copy’s retries', async () => {
      vi.useFakeTimers({ now: 0 })
      const started: string[] = []
      const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        const [to] = JSON.parse(init?.body as string).to
        started.push(`${to} at ${Date.now()}`)
        return to === 'guest0@example.com'
          ? new Response('{}', { status: 429, headers: { 'retry-after': '1' } })
          : Response.json({ id: 'email-1' })
      })
      const mailer = new ResendMailer({ apiKey: 're_test_key', fetch: fetchMock })
      const guests = recipients(2)

      const result = mailer.sendToEach(forEveryone, guests)
      await vi.runAllTimersAsync()

      expect(await result).toEqual({
        failed: [{ recipient: guests[0], failure: { cause: 'rejected', status: 429 } }],
      })
      expect(started).toEqual([
        'guest0@example.com at 0',
        'guest0@example.com at 1000',
        'guest0@example.com at 2000',
        'guest1@example.com at 3000',
      ])
    })
  })
})
