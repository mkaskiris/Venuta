import { expect, type Page } from '@playwright/test'

export const mailpitUrl = process.env.MAILPIT_URL ?? 'http://localhost:8025'

interface MailpitPart {
  PartID: string
  FileName: string
  ContentType: string
  ContentID: string
}

interface MailpitSearch {
  messages: { ID: string }[]
}

export async function messagesTo(to: string, subject?: string) {
  const query = encodeURIComponent(`to:"${to}"${subject ? ` subject:"${subject}"` : ''}`)
  const response = await fetch(`${mailpitUrl}/api/v1/search?query=${query}`)
  const search = (await response.json()) as MailpitSearch
  return search.messages
}

/**
 * Waits for an email to `to` in Mailpit, optionally with a subject containing
 * `subject`, and returns the latest one.
 */
export async function emailTo(to: string, subject?: string) {
  let id: string | undefined
  await expect
    .poll(async () => (id = (await messagesTo(to, subject))[0]?.ID), {
      message: `email to ${to}`,
      timeout: 15_000,
    })
    .toBeTruthy()

  return (await (await fetch(`${mailpitUrl}/api/v1/message/${id}`)).json()) as {
    ID: string
    Text: string
    Attachments: MailpitPart[]
    Inline: MailpitPart[]
  }
}

/** Shows the latest email to `to`, as Mailpit renders it; see `emailTo`. */
export async function openEmailTo(page: Page, to: string, subject?: string) {
  const { ID } = await emailTo(to, subject)
  await page.goto(`${mailpitUrl}/view/${ID}.html`)
}

/** The first link in the text of the latest email to `to`, or the first that matches `address`; see `emailTo`. */
export async function linkInEmailTo(
  to: string,
  subject?: string,
  address = /https?:\/\/\S+/,
): Promise<string> {
  const message = await emailTo(to, subject)
  const link = message.Text.match(address)?.[0]
  if (!link) throw new Error(`No link in email to ${to}`)
  return link
}

/** The address of an Event's tickets in a ticket email. */
export const ticketsLink = /https?:\/\/\S+\/my-tickets\?event=[\w-]+/

export async function codeFor(email: string) {
  const { Text } = await emailTo(email, 'is your Venuta sign-in code')
  const code = Text.match(/\b\d{6}\b/)?.[0]
  if (!code) throw new Error('No six-digit code in the sign-in email')
  return code
}

/** The bytes of one part (an attachment or inline image) of a message from `emailTo`. */
export async function partOf(message: { ID: string }, part: MailpitPart) {
  const response = await fetch(`${mailpitUrl}/api/v1/message/${message.ID}/part/${part.PartID}`)
  return new Uint8Array(await response.arrayBuffer())
}
