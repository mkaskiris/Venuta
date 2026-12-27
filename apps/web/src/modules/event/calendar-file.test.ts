import { InMemoryMailer } from '@venuta/core/testing'
import { describe, expect, it } from 'vitest'
import { calendarFile } from '#/modules/event/calendar-file'
import { event } from '#/modules/event/event.router'
import { toInstant } from '#/modules/event/wall-clock'
import { createOpenAPIHandler } from '#/orpc/handlers'
import type { ORPCContext } from '#/orpc/procedures'
import {
  createTestAuth,
  emailOf,
  sentTo,
  signedInPerson,
  testBaseUrl,
  testContext,
} from '#/testing/auth'
import {
  buy,
  cancelEvent,
  cancelOwnTicket,
  moveEvent,
  orderNamedTickets,
  orgWithPaidTicketType,
  orgWithPublishedEvent,
  past,
  register,
} from '#/testing/event'
import { guestEmail } from '#/testing/guests'

const joinLink = 'https://meet.example.com/summit'
const online = { location: { kind: 'online', url: joinLink } } as const

const handler = createOpenAPIHandler({ event })

/** The app's response to downloading the calendar file of the Event with short code `code`. */
async function download(context: ORPCContext, code: string) {
  const request = new Request(`${testBaseUrl}/api/my-tickets/${code}/calendar`, {
    headers: context.headers,
  })
  const { response } = await handler.handle(request, { prefix: '/api', context })
  if (!response) throw new Error('No route')
  return response
}

/** The lines of `ics`, unfolded as a calendar app reads them, apart from when the file was made. */
function linesOf(ics: string | undefined) {
  return ics
    ?.replaceAll('\r\n ', '')
    .split('\r\n')
    .filter((line) => !line.startsWith('DTSTAMP'))
}

async function expectRefused(context: ORPCContext, code: string, status = 404) {
  const response = await download(context, code)
  expect(response.status).toBe(status)
  expect(await response.text()).not.toContain(joinLink)
}

describe('calendarFile', () => {
  it('has the instants the Event’s wall-clock times mean when the clocks change during it', () => {
    // Athens goes from UTC+2 to UTC+3 at 03:00 on 28 March 2027.
    const { content } = calendarFile(
      {
        id: 'event-1',
        title: 'Night Hack',
        description: '',
        startsAt: toInstant('2027-03-28T01:00', 'Europe/Athens'),
        endsAt: toInstant('2027-03-28T06:00', 'Europe/Athens'),
        version: 1,
        slug: 'night-hack-ab23cd45',
        location: { kind: 'online', url: joinLink },
      },
      testBaseUrl,
    )

    expect(content).toContain('DTSTART:20270327T230000Z')
    expect(content).toContain('DTEND:20270328T030000Z')
  })
})

describe('the calendar file address', () => {
  it('downloads the same entry as the emailed file, with the join link and the ticket', async () => {
    const org = await orgWithPublishedEvent(online)
    const mailer = new InMemoryMailer()
    const attendee = { ...(await signedInPerson('Attendee')), mailer }
    await register(attendee, org.code)
    const [email] = sentTo(mailer, await emailOf(attendee))

    const response = await download(attendee, org.code)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/calendar')
    expect(response.headers.get('content-disposition')).toContain(`"${org.eventSlug}.ics"`)
    const lines = linesOf(await response.text())
    expect(lines).toEqual(linesOf(String(email?.attachments?.[0]?.content)))
    expect(lines).toEqual(
      expect.arrayContaining([
        `UID:${org.id}@localhost:3000`,
        'SUMMARY:Tech Summit',
        'DTSTART:20990520T060000Z',
        'DTEND:20990520T140000Z',
        `LOCATION:${joinLink}`,
        `URL:${testBaseUrl}/my-tickets?event=${org.eventSlug}`,
      ]),
    )
  })

  it('refuses anyone without an active ticket of their own', async () => {
    const org = await orgWithPublishedEvent(online)
    const attendee = await signedInPerson('Attendee')
    await register(attendee, org.code)

    await expectRefused(await signedInPerson('Other'), org.code)
    await expectRefused(testContext(createTestAuth()), org.code, 401)
    await cancelOwnTicket(attendee, org.code)
    await expectRefused(attendee, org.code)
  })

  it('refuses a Buyer whose tickets are all for others', async () => {
    const org = await orgWithPublishedEvent({ ...online, namedTickets: true })
    await orderNamedTickets(org, [{ name: 'Grace', email: guestEmail('grace') }])

    await expectRefused(org.owner, org.code)
  })

  it('refuses a Buyer who hasn’t paid yet', async () => {
    const org = await orgWithPaidTicketType(online)
    const buyer = await signedInPerson('Buyer')
    await buy(buyer, org)

    await expectRefused(buyer, org.code)
  })

  it('refuses once the Event is Cancelled or has ended', async () => {
    const [cancelled, ended] = await Promise.all([
      orgWithPublishedEvent(online),
      orgWithPublishedEvent(online),
    ])
    const attendee = await signedInPerson('Attendee')
    await register(attendee, cancelled.code)
    await register(attendee, ended.code)
    await cancelEvent(cancelled.owner, cancelled, cancelled.current.version)
    await moveEvent(ended.owner, ended.id, past)

    await expectRefused(attendee, cancelled.code)
    await expectRefused(attendee, ended.code)
  })
})
