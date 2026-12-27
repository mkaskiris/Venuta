import { inspect } from 'node:util'
import { MailError } from '@venuta/core'
import { messageWithInlineImages } from '@venuta/core/testing'
import { describe, expect, it, vi } from 'vitest'
import { failingRequests } from './failing-requests.ts'
import { LocalMailer } from './local-mailer.ts'

const message = {
  from: { email: 'events@venuta.test', name: 'Venuta' },
  to: [{ email: 'attendee@example.com' }],
  subject: 'Your ticket',
  html: '<p>See you there</p>',
}

describe('LocalMailer', () => {
  it('posts the message to the Mailpit send API', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ID":"1"}', { status: 200 }))
    const mailer = new LocalMailer({ baseUrl: 'http://localhost:8025/', fetch: fetchMock })

    await mailer.send({ ...message, replyTo: { email: 'help@acme.example' } })

    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://localhost:8025/api/v1/send')
    expect(JSON.parse(init.body as string)).toEqual({
      From: { Email: 'events@venuta.test', Name: 'Venuta' },
      To: [{ Email: 'attendee@example.com', Name: '' }],
      ReplyTo: [{ Email: 'help@acme.example', Name: '' }],
      Subject: 'Your ticket',
      HTML: '<p>See you there</p>',
      Text: '',
    })
  })

  it('posts attachments as base64', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ID":"1"}', { status: 200 }))
    const mailer = new LocalMailer({ baseUrl: 'http://localhost:8025', fetch: fetchMock })

    await mailer.send({
      ...message,
      attachments: [{ filename: 'event.ics', contentType: 'text/calendar', content: 'Café\r\n' }],
    })

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(JSON.parse(init.body as string).Attachments).toEqual([
      { Filename: 'event.ics', ContentType: 'text/calendar', Content: 'Q2Fmw6kNCg==' },
    ])
  })

  it('posts inline PNGs with their content IDs, after the files and beside the text', async () => {
    const fetchMock = vi.fn(async () => new Response('{"ID":"1"}', { status: 200 }))
    const mailer = new LocalMailer({ baseUrl: 'http://localhost:8025', fetch: fetchMock })

    await mailer.send(messageWithInlineImages)

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const body = JSON.parse(init.body as string)
    expect(body).not.toHaveProperty('ReplyTo')
    expect(body.Text).toBe('See you there')
    expect(body.Attachments).toEqual([
      {
        Filename: 'event.ics',
        ContentType: 'text/calendar',
        Content:
          'QkVHSU46VkNBTEVOREFSDQpWRVJTSU9OOjIuMA0KQkVHSU46VkVWRU5UDQpTVU1NQVJZOkNhZsOpIG5pZ2h0DQpFTkQ6VkVWRU5UDQpFTkQ6VkNBTEVOREFSDQo=',
      },
      {
        Filename: 'Ticket 2 - Φοιτητικό.pdf',
        ContentType: 'application/pdf',
        Content: 'JVBERgD/gAo=',
      },
      {
        Filename: 'logo.png',
        ContentType: 'image/png',
        ContentID: 'logo',
        Content:
          'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAOklEQVR42u3OMQ0AAAgDsKmZf0GIwQXhaFIBzbSvREhISEhISEhISEhISEhISEhISEhISEhISEjozgKL7GiXhJ7JqQAAAABJRU5ErkJggg==',
      },
      {
        Filename: 'map.png',
        ContentType: 'image/png',
        ContentID: 'map',
        Content:
          'iVBORw0KGgoAAAANSUhEUgAAAGAAAAAwCAIAAABhdOiYAAAAVklEQVR42u3QQQkAAAgEsCtjMuNbwgb+hcESLNXDIQoECRIkSJAgQYIQJEiQIEGCBAlCkCBBggQJEiQIQYIECRIkSJAgQQgSJEiQIEGCBCFIkCBBgn5YxUEXh1Dd5x0AAAAASUVORK5CYII=',
      },
    ])
  })

  it('posts each recipient their own copy, naming those Mailpit rejected', async () => {
    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const [to] = JSON.parse(init?.body as string).To
      return to.Email === 'bob@example.com'
        ? new Response('bad request', { status: 400 })
        : new Response('{"ID":"1"}', { status: 200 })
    })
    const mailer = new LocalMailer({ baseUrl: 'http://localhost:8025', fetch: fetchMock })
    const { to: _, ...toEach } = message

    const result = await mailer.sendToEach(toEach, [
      { email: 'ada@example.com', name: 'Ada', id: 'ada' },
      { email: 'bob@example.com', id: 'bob' },
      { email: 'cy@example.com', id: 'cy' },
    ])

    expect(result).toEqual({
      failed: [
        {
          recipient: { email: 'bob@example.com', id: 'bob' },
          failure: { cause: 'rejected', status: 400 },
        },
      ],
    })
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init?.body as string).To)).toEqual([
      [{ Email: 'ada@example.com', Name: 'Ada' }],
      [{ Email: 'bob@example.com', Name: '' }],
      [{ Email: 'cy@example.com', Name: '' }],
    ])
  })

  it.each(
    failingRequests,
  )('throws a mail error holding nothing sensitive when %s', async (_, fetch, failure) => {
    const mailer = new LocalMailer({ baseUrl: 'http://localhost:8025', fetch })

    const error = await mailer.send(message).catch((thrown: unknown) => thrown)

    expect(error).toBeInstanceOf(MailError)
    expect(error).toMatchObject({ failure })
    expect(inspect(error, { depth: null })).not.toContain('attendee@example.com')
  })
})
