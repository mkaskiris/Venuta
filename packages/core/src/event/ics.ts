// An iCalendar file (RFC 5545) with one event, for calendar apps to import.

export interface CalendarEvent {
  /** Stays the same for the same Event, so a second import updates the first. */
  uid: string
  title: string
  description: string
  startsAt: Date
  endsAt: Date
  location: string
  url: string
  /** When the file was made. */
  stamp: Date
  /** Grows with each change, so a calendar app replaces its copy rather than keeping the older one. */
  sequence: number
}

/** `event` as an .ics file. */
export function icsCalendar(event: CalendarEvent): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Venuta//Venuta//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${text(event.uid)}`,
    `DTSTAMP:${utc(event.stamp)}`,
    `SEQUENCE:${event.sequence}`,
    `DTSTART:${utc(event.startsAt)}`,
    `DTEND:${utc(event.endsAt)}`,
    `SUMMARY:${text(event.title)}`,
    `DESCRIPTION:${text(event.description)}`,
    `LOCATION:${text(event.location)}`,
    // A URI value, which isn't escaped as text.
    `URL:${event.url}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
  return `${lines.map(fold).join('\r\n')}\r\n`
}

/** `20270520T060000Z`; iCalendar has no fractions of a second. */
function utc(instant: Date) {
  return instant
    .toISOString()
    .replace(/\.\d{3}/, '')
    .replace(/[-:]/g, '')
}

function text(value: string) {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll(';', '\\;')
    .replaceAll(',', '\\,')
    .replace(/\r?\n/g, '\\n')
}

const utf8 = new TextEncoder()

/** Splits `line` into lines of at most 75 octets of UTF-8, each after the first starting with a space. */
function fold(line: string) {
  const lines: string[] = []
  let current = ''
  let octets = 0
  for (const char of line) {
    const size = utf8.encode(char).length
    if (octets + size > 75) {
      lines.push(current)
      current = ' '
      octets = 1
    }
    current += char
    octets += size
  }
  lines.push(current)
  return lines.join('\r\n')
}
