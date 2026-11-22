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

  it('records one message per recipient, and fails the addresses it was told to', async () => {
    const mailer = new InMemoryMailer()
    mailer.failFor('bob@example.com')

    const result = await mailer.sendToEach(
      { from: { email: 'events@venuta.test' }, subject: 'Cancelled', html: '' },
      [
        { email: 'ada@example.com', id: 'ada' },
        { email: 'bob@example.com', id: 'bob' },
      ],
    )

    expect(result).toEqual({ failed: [{ email: 'bob@example.com', id: 'bob' }] })
    expect(mailer.sent.map((message) => message.to)).toEqual([[{ email: 'ada@example.com' }]])
    await expect(
      mailer.send({
        from: { email: 'events@venuta.test' },
        to: [{ email: 'bob@example.com' }],
        subject: 's',
        html: '',
      }),
    ).rejects.toThrow()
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
