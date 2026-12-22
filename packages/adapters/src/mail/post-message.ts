import { MailError } from '@venuta/core'

/** Posts to the provider and returns its answer, or throws a `MailError` when none came. */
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
