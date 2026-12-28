import { call } from '@orpc/server'
import { describe, expect, it, vi } from 'vitest'
import { event } from '#/modules/event/event.router'
import { createTestAuth, testBaseUrl, testContext } from '#/testing/auth'
import { addPromoCode, cancelEvent, orgWithPublishedEvent, versionOf } from '#/testing/event'
import { visit, visitHeaders } from '#/testing/visit'

vi.mock('@tanstack/react-start/server', () => ({ getRequestHeaders: () => visitHeaders.current }))
// The router imports every route, and the webhook's reads the server's environment, which tests don't set.
vi.mock('#/env', () => ({ env: {} }))

const productNight = {
  title: 'Athens Product Night',
  startsAt: '2099-05-20T19:00',
  endsAt: '2099-05-20T23:00',
  timeZone: 'Europe/Athens',
  location: { kind: 'in_person' as const, venueName: 'Technopolis', address: 'Pireos 100' },
}
const when = 'Wednesday 20 May 2099, 19:00 – 23:00, Athens time (GMT+3)'

/** The page's HTML, and its tags by name, as an app that previews its link reads them. */
async function tagsOf(path: string, origin?: string) {
  const response = await visit(path, testContext(createTestAuth()), origin)
  expect(response.status).toBe(200)
  const html = await response.text()
  const decoded = (text: string) =>
    text
      .replace(/&#x27;/g, "'")
      .replace(/&quot;/g, '"')
      .replace(/&amp;/g, '&')
  const tags = Object.fromEntries(
    [...html.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)"/g)].map(
      ([, name = '', content = '']) => [name, decoded(content)],
    ),
  )
  const canonical = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map(
    ([, url]) => url,
  )
  return { html, tags, canonical }
}

describe('the preview of a link', () => {
  it('to an Event says what, when, where and by whom, at the app’s own address', async () => {
    const org = await orgWithPublishedEvent(productNight)
    const { name } = (await call(event.getPublished, { code: org.code }, { context: org.owner }))
      .event.org
    const url = `${testBaseUrl}/events/${org.eventSlug}`

    const { tags, canonical } = await tagsOf(`/events/${org.eventSlug}`, 'http://evil.example')

    const description = `${when} · Technopolis · ${name}`
    const picture = expect.stringMatching(new RegExp(`^${url}/picture\\.png\\?v=[0-9a-f]{16}$`))
    const alt = `A ticket for Athens Product Night: ${when}, Technopolis`
    expect(tags).toMatchObject({
      description,
      'og:title': 'Athens Product Night',
      'og:description': description,
      'og:url': url,
      'og:image': picture,
      'og:image:width': '1200',
      'og:image:height': '630',
      'og:image:alt': alt,
      'twitter:card': 'summary_large_image',
      'twitter:title': 'Athens Product Night',
      'twitter:description': description,
      'twitter:image': picture,
      'twitter:image:alt': alt,
    })
    expect(canonical).toEqual([url])
  })

  it('leaves out the promo code the page was opened with', async () => {
    const org = await orgWithPublishedEvent(productNight)
    await addPromoCode(org.owner, org, { code: 'SAVE20' })

    const { tags, canonical } = await tagsOf(`/events/${org.eventSlug}?code=SAVE20`)

    expect(canonical).toEqual([`${testBaseUrl}/events/${org.eventSlug}`])
    expect(JSON.stringify(tags)).not.toContain('SAVE20')
  })

  it('to an online Event says so, without its join link', async () => {
    const joinLink = 'https://meet.example/secret-room'
    const org = await orgWithPublishedEvent({
      ...productNight,
      location: { kind: 'online', url: joinLink },
    })

    const { html, tags } = await tagsOf(`/events/${org.eventSlug}`)

    expect(tags['og:description']).toContain(`${when} · Online · `)
    expect(html).not.toContain('secret-room')
  })

  it('to someone on the line-up names them and shows the Event’s picture', async () => {
    const org = await orgWithPublishedEvent(productNight)
    const ada = await call(
      event.addPerformer,
      {
        orgSlug: org.slug,
        code: org.code,
        performer: { kind: 'speaker', name: 'Ada Lovelace', headline: '', company: '', bio: '' },
      },
      { context: org.owner },
    )
    const path = `/events/${org.eventSlug}/line-up/${ada.id}`

    const { tags, canonical } = await tagsOf(`${path}?code=SAVE20`)

    expect(tags).toMatchObject({
      'og:title': 'Ada Lovelace · Athens Product Night',
      'og:description': expect.stringContaining(`${when} · Technopolis · `),
      'og:image': (await tagsOf(`/events/${org.eventSlug}`)).tags['og:image'],
    })
    expect(canonical).toEqual([`${testBaseUrl}${path}`])
  })

  it('to a Cancelled Event says it is cancelled', async () => {
    const org = await orgWithPublishedEvent(productNight)
    await cancelEvent(org.owner, org, await versionOf(org))

    const { tags } = await tagsOf(`/events/${org.eventSlug}`)

    expect(tags['og:title']).toBe('Cancelled: Athens Product Night')
  })
})
