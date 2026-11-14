import { describe, expect, it } from 'vitest'
import { InMemoryMailer } from './in-memory-mailer.ts'

describe('InMemoryMailer', () => {
  it('records sent messages', async () => {
    const mailer = new InMemoryMailer()

    await mailer.send({
      from: { email: 'events@venuta.test' },
      to: [{ email: 'attendee@example.com', name: 'Attendee' }],
      subject: 'Your ticket',
      html: '<p>See you there</p>',
    })

    expect(mailer.sent).toHaveLength(1)
    expect(mailer.sent[0]?.subject).toBe('Your ticket')
  })

  it('clears recorded messages', async () => {
    const mailer = new InMemoryMailer()
    await mailer.send({
      from: { email: 'a@venuta.test' },
      to: [{ email: 'b@example.com' }],
      subject: 's',
      html: '',
    })

    mailer.clear()

    expect(mailer.sent).toEqual([])
  })
})
