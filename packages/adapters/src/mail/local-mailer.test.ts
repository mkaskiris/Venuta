import { describe, expect, it, vi } from 'vitest'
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

    await mailer.send(message)

    expect(fetchMock).toHaveBeenCalledOnce()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://localhost:8025/api/v1/send')
    expect(JSON.parse(init.body as string)).toEqual({
      From: { Email: 'events@venuta.test', Name: 'Venuta' },
      To: [{ Email: 'attendee@example.com', Name: '' }],
      Subject: 'Your ticket',
      HTML: '<p>See you there</p>',
      Text: '',
    })
  })

  it('throws when Mailpit rejects the message', async () => {
    const fetchMock = vi.fn(async () => new Response('bad request', { status: 400 }))
    const mailer = new LocalMailer({ baseUrl: 'http://localhost:8025', fetch: fetchMock })

    await expect(mailer.send(message)).rejects.toThrow('Mailpit rejected message: 400')
  })
})
