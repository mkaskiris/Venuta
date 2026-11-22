import { describe, expect, it } from 'vitest'
import { icsCalendar } from './ics.ts'

const summit = {
  uid: 'event-1@venuta.app',
  title: 'Tech Summit',
  description: 'Talks and workshops.',
  startsAt: new Date('2027-05-20T06:00:00Z'),
  endsAt: new Date('2027-05-20T14:00:00.500Z'),
  location: 'Megaron, Athens',
  url: 'https://venuta.app/events/tech-summit-ab23cd45',
  stamp: new Date('2027-05-01T09:30:15Z'),
  sequence: 3,
}

/** The lines of `ics`, unfolded as a calendar app reads them. */
function unfolded(ics: string) {
  return ics.replaceAll('\r\n ', '').split('\r\n')
}

describe('icsCalendar', () => {
  it('writes one event in UTC, with CRLF line endings', () => {
    expect(icsCalendar(summit)).toBe(
      [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Venuta//Venuta//EN',
        'CALSCALE:GREGORIAN',
        'METHOD:PUBLISH',
        'BEGIN:VEVENT',
        'UID:event-1@venuta.app',
        'DTSTAMP:20270501T093015Z',
        'SEQUENCE:3',
        'DTSTART:20270520T060000Z',
        'DTEND:20270520T140000Z',
        'SUMMARY:Tech Summit',
        'DESCRIPTION:Talks and workshops.',
        'LOCATION:Megaron\\, Athens',
        'URL:https://venuta.app/events/tech-summit-ab23cd45',
        'END:VEVENT',
        'END:VCALENDAR',
        '',
      ].join('\r\n'),
    )
  })

  it('escapes backslashes, semicolons, commas and line breaks in text', () => {
    const ics = icsCalendar({ ...summit, description: 'a\\b;c,d\ne\r\nf' })

    expect(unfolded(ics)).toContain('DESCRIPTION:a\\\\b\\;c\\,d\\ne\\nf')
  })

  it('folds lines longer than 75 octets without splitting a character', () => {
    // "é" is 2 octets and "€" 3: "SUMMARY:" (8) + 33 × "é" (66) leaves 1 octet, too few for "€".
    const title = `${'é'.repeat(33)}€${'a'.repeat(80)}`

    const ics = icsCalendar({ ...summit, title })

    const lines = ics.split('\r\n')
    const summary = lines.slice(lines.findIndex((line) => line.startsWith('SUMMARY:')))
    expect(summary[0]).toBe(`SUMMARY:${'é'.repeat(33)}`)
    expect(summary[1]).toBe(` €${'a'.repeat(71)}`)
    expect(summary[2]).toBe(` ${'a'.repeat(9)}`)
    for (const line of lines) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75)
    expect(unfolded(ics)).toContain(`SUMMARY:${title}`)
  })
})
