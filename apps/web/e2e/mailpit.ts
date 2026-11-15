import { expect } from '@playwright/test'

const mailpitUrl = process.env.MAILPIT_URL ?? 'http://localhost:8025'

interface MailpitSearch {
  messages: { ID: string }[]
}

async function latestMessageIdTo(to: string): Promise<string | undefined> {
  const query = encodeURIComponent(`to:"${to}"`)
  const response = await fetch(`${mailpitUrl}/api/v1/search?query=${query}`)
  const search = (await response.json()) as MailpitSearch
  return search.messages[0]?.ID
}

/** Waits for an email to `to` in Mailpit and returns the first link in its text body. */
export async function linkInEmailTo(to: string): Promise<string> {
  await expect
    .poll(() => latestMessageIdTo(to), { message: `email to ${to}`, timeout: 15_000 })
    .toBeTruthy()
  const id = await latestMessageIdTo(to)

  const message = (await (await fetch(`${mailpitUrl}/api/v1/message/${id}`)).json()) as {
    Text: string
  }
  const link = message.Text.match(/https?:\/\/\S+/)?.[0]
  if (!link) throw new Error(`No link in email to ${to}`)
  return link
}
