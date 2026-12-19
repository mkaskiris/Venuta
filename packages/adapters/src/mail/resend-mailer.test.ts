import { messageWithInlineImages } from '@venuta/core/testing'
import { describe, expect, it, vi } from 'vitest'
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

    await mailer.send({ ...message, to: [{ email: 'ada@example.com', name: 'Ada "A" L' }] })

    expect(sent().url).toBe('https://api.resend.com/emails')
    expect(sent().headers).toMatchObject({ authorization: 'Bearer re_test_key' })
    expect(sent().body).toEqual({
      from: '"Venuta, Events" <events@venuta.test>',
      to: ['"Ada \\"A\\" L" <ada@example.com>'],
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

  it('posts inline PNGs with their content IDs, after the calendar file and beside the text', async () => {
    const { mailer, sent } = setup()

    await mailer.send(messageWithInlineImages)

    expect(sent().body.text).toBe('See you there')
    expect(sent().body.attachments).toEqual([
      {
        filename: 'event.ics',
        content_type: 'text/calendar',
        content:
          'QkVHSU46VkNBTEVOREFSDQpWRVJTSU9OOjIuMA0KQkVHSU46VkVWRU5UDQpTVU1NQVJZOkNhZsOpIG5pZ2h0DQpFTkQ6VkVWRU5UDQpFTkQ6VkNBTEVOREFSDQo=',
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

  it('throws when Resend rejects the message', async () => {
    const fetchMock = vi.fn(async () => new Response('{"message":"Invalid"}', { status: 422 }))
    const mailer = new ResendMailer({ apiKey: 're_test_key', fetch: fetchMock })

    await expect(mailer.send(message)).rejects.toThrow('Resend rejected message: 422')
  })
})
