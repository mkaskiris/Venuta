import { randomUUID } from 'node:crypto'
import { LocalMailer } from '@venuta/adapters/mail'
import {
  bluePng,
  calendarFile,
  messageWithInlineImages,
  pdfFile,
  redPng,
} from '@venuta/core/testing'
import { expect, test } from './fixtures'
import { emailTo, mailpitUrl, partOf } from './mailpit'
import { screenshots } from './shots'

test('an email shows each inline PNG by its content ID, with its files and text intact', async ({
  page,
}) => {
  const to = `inline-${randomUUID()}@example.com`
  await new LocalMailer({ baseUrl: mailpitUrl }).send({
    ...messageWithInlineImages,
    to: [{ email: to }],
  })

  const email = await emailTo(to, 'Your ticket')
  expect(email.Text).toBe('See you there')
  const inline = await Promise.all(
    email.Inline.map(async (part) => [part.ContentID, part.ContentType, await partOf(email, part)]),
  )
  expect(inline).toEqual([
    ['logo', 'image/png', redPng],
    ['map', 'image/png', bluePng],
  ])
  const attachments = await Promise.all(
    email.Attachments.map(async (part) => [
      part.FileName,
      part.ContentType,
      await partOf(email, part),
    ]),
  )
  expect(attachments).toEqual([
    ['event.ics', 'text/calendar', new TextEncoder().encode(calendarFile.content)],
    [pdfFile.filename, 'application/pdf', pdfFile.content],
  ])

  // Mailpit's rendering points each cid: URL at the part with that Content-ID.
  const shot = screenshots(page)
  await page.goto(`${mailpitUrl}/view/${email.ID}.html`)
  await expect(page.getByAltText('Logo')).toHaveJSProperty('naturalWidth', 48)
  await expect(page.getByAltText('Map')).toHaveJSProperty('naturalWidth', 96)
  await shot('inline-images')
})
