import type { EmailMessage } from '../mail/mailer.ts'

const png = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))

/** A 48×48 red PNG. */
export const redPng = png(
  'iVBORw0KGgoAAAANSUhEUgAAADAAAAAwCAIAAADYYG7QAAAAOklEQVR42u3OMQ0AAAgDsKmZf0GIwQXhaFIBzbSvREhISEhISEhISEhISEhISEhISEhISEhISEjozgKL7GiXhJ7JqQAAAABJRU5ErkJggg==',
)
/** A 96×48 blue PNG: rendered, it is told apart from `redPng` by its width. */
export const bluePng = png(
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAAAwCAIAAABhdOiYAAAAVklEQVR42u3QQQkAAAgEsCtjMuNbwgb+hcESLNXDIQoECRIkSJAgQYIQJEiQIEGCBAlCkCBBggQJEiQIQYIECRIkSJAgQQgSJEiQIEGCBCFIkCBBgn5YxUEXh1Dd5x0AAAAASUVORK5CYII=',
)

export const calendarFile = {
  filename: 'event.ics',
  contentType: 'text/calendar',
  content:
    'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:Café night\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n',
}

/** Bytes that aren't text: read as UTF-8, they don't survive. */
export const pdfFile = {
  filename: 'Ticket 2 - Φοιτητικό.pdf',
  contentType: 'application/pdf',
  content: Uint8Array.of(0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0x80, 0x0a),
}

/** Two inline PNGs beside a calendar file, a PDF and a plain-text fallback. */
export const messageWithInlineImages = {
  from: { email: 'events@venuta.test', name: 'Venuta' },
  to: [{ email: 'attendee@example.com' }],
  subject: 'Your ticket',
  html: '<p><img src="cid:logo" alt="Logo"><img src="cid:map" alt="Map"></p>',
  text: 'See you there',
  attachments: [calendarFile, pdfFile],
  inlineImages: [
    { contentId: 'logo', content: redPng },
    { contentId: 'map', content: bluePng },
  ],
} satisfies EmailMessage
