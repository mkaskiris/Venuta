import { describe, expect, it } from 'vitest'
import type { EmailMessage } from './mailer.ts'
import { sendToEachLimited } from './send-to-each.ts'

const message = {
  from: { email: 'events@venuta.test' },
  subject: 'Tech Summit was cancelled',
  html: '<p>Sorry</p>',
}

describe('sendToEachLimited', () => {
  it('sends every recipient a copy addressed to them alone, never more than `limit` at once', async () => {
    const sent: EmailMessage[] = []
    let inFlight = 0
    let mostInFlight = 0
    const send = async (copy: EmailMessage) => {
      inFlight++
      mostInFlight = Math.max(mostInFlight, inFlight)
      await Promise.resolve()
      sent.push(copy)
      inFlight--
    }
    const recipients = ['a', 'b', 'c', 'd', 'e'].map((name) => ({
      email: `${name}@example.com`,
      name,
    }))

    const result = await sendToEachLimited(send, message, recipients, 2)

    expect(result).toEqual({ failed: [] })
    expect(mostInFlight).toBe(2)
    expect(sent.map((copy) => copy.to)).toEqual(
      recipients.map((recipient) => [{ email: recipient.email, name: recipient.name }]),
    )
    expect(sent.every((copy) => copy.subject === message.subject)).toBe(true)
  })

  it('keeps sending after a recipient fails, and returns each failed recipient as passed', async () => {
    const sent: string[] = []
    const send = async (copy: EmailMessage) => {
      const [to] = copy.to
      if (to?.email.startsWith('bad')) throw new Error('Rejected')
      sent.push(to?.email ?? '')
    }
    const recipients = [
      { email: 'bad1@example.com', id: 'p1' },
      { email: 'good@example.com', id: 'p2' },
      { email: 'bad2@example.com', id: 'p3' },
    ]

    const result = await sendToEachLimited(send, message, recipients, 1)

    expect(sent).toEqual(['good@example.com'])
    expect(result.failed).toEqual([
      { email: 'bad1@example.com', id: 'p1' },
      { email: 'bad2@example.com', id: 'p3' },
    ])
  })
})
