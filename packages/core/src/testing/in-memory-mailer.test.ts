import { describe, expect, it } from 'vitest'
import { InMemoryMailer } from './in-memory-mailer.ts'
import { bluePng, calendarFile, messageWithInlineImages, pdfFile, redPng } from './mail-fixtures.ts'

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

  it('records inline PNGs with their content IDs as sent, beside the files and text', async () => {
    const mailer = new InMemoryMailer()
    const logo = redPng.slice()

    await mailer.send({
      ...messageWithInlineImages,
      inlineImages: [
        { contentId: 'logo', content: logo },
        { contentId: 'map', content: bluePng },
      ],
    })
    logo.fill(0)

    const [sent] = mailer.sent
    expect(sent?.inlineImages).toEqual([
      { contentId: 'logo', content: redPng },
      { contentId: 'map', content: bluePng },
    ])
    expect(sent?.attachments).toEqual([calendarFile, pdfFile])
    expect(sent?.text).toBe('See you there')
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

    expect(result).toEqual({
      failed: [
        {
          recipient: { email: 'bob@example.com', id: 'bob' },
          failure: { cause: 'rejected', status: 422 },
        },
      ],
    })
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

  it('refuses inline images in a message for every recipient, even a prebuilt one', async () => {
    const mailer = new InMemoryMailer()
    const { to: _, ...forEveryone } = messageWithInlineImages

    // @ts-expect-error Inline images are recipient-specific, so only `send` takes them.
    await mailer.sendToEach(forEveryone, [{ email: 'ada@example.com' }])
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
