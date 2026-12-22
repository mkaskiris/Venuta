import { MailError } from '@venuta/core'

export async function postMessage(send: typeof fetch, url: string, init: RequestInit) {
  let response: Response
  try {
    response = await send(url, { method: 'POST', ...init })
  } catch {
    throw new MailError({ cause: 'unreachable' })
  }
  // Nothing reads a refusal's body, and on Workers an unread one keeps its connection open.
  if (!response.ok) await response.body?.cancel().catch(() => {})
  return response
}
