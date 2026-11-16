import { randomUUID } from 'node:crypto'
import { type APIRequestContext, type Page, test } from '@playwright/test'
import { linkInEmailTo } from './mailpit'
import { newClientIp } from './session'

// Arranges a test through Better Auth's /api/auth endpoints instead of the UI,
// so a spec's steps and screenshots show only the feature it tests.

/** A signed-in Person, who calls /api/auth with the cookies of their request context. */
export interface ApiPerson {
  email: string
  post: <T = unknown>(path: string, data: unknown) => Promise<T>
}

/**
 * Signs up a new Person, opens the verification link from Mailpit and signs in,
 * all through `request` (e.g. the `request` fixture), from their own client IP
 * so reruns aren't rate limited. For a Person who uses the page, see `signInPage`.
 */
export async function signedInPerson(
  request: APIRequestContext,
  name: string,
  ip = newClientIp(),
): Promise<ApiPerson> {
  const origin = test.info().project.use.baseURL ?? 'http://localhost:3000'
  const email = `${randomUUID()}@example.com`
  const password = 'correct horse battery staple'
  const headers = { origin, 'cf-connecting-ip': ip }

  async function post<T>(path: string, data: unknown): Promise<T> {
    const response = await request.post(`/api/auth${path}`, { data, headers })
    if (!response.ok()) {
      throw new Error(`POST /api/auth${path}: ${response.status()} ${await response.text()}`)
    }
    return (await response.json()) as T
  }

  await post('/sign-up/email', { name, email, password })
  // Better Auth verifies, then redirects to the confirmation page; no need to load it.
  await request.get(await linkInEmailTo(email), { headers, maxRedirects: 0 })
  await post('/sign-in/email', { email, password })
  return { email, post }
}

/**
 * A new Person signed in in the page's browser context: `page.request` shares
 * its cookies, and the page and its API calls share one client IP.
 */
export async function signInPage(page: Page, name: string) {
  const ip = newClientIp()
  await page.setExtraHTTPHeaders({ 'cf-connecting-ip': ip })
  return signedInPerson(page.request, name, ip)
}

export interface ApiOrg {
  id: string
  name: string
  slug: string
}

/** Creates an Org owned by `owner`, with a slug no other test uses. */
export function createOrg(owner: ApiPerson, data: { name: string; logo?: string }) {
  const slug = `org-${randomUUID().slice(0, 8)}`
  return owner.post<ApiOrg>('/organization/create', { ...data, slug })
}

/**
 * Makes `person` a Member of the Org with `role`: the owner invites them and they
 * accept, through the organization plugin's public endpoints. No invitation
 * email is sent (the app doesn't configure one), so the invitation id comes from
 * the invite's response.
 */
export async function addMember(
  owner: ApiPerson,
  org: ApiOrg,
  person: ApiPerson,
  role: 'admin' | 'staff',
) {
  const invitation = await owner.post<{ id: string }>('/organization/invite-member', {
    email: person.email,
    role,
    organizationId: org.id,
  })
  await person.post('/organization/accept-invitation', { invitationId: invitation.id })
}
