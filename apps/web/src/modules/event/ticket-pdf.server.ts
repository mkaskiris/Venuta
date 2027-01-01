import type { EmailAttachment, OrderTicket, RegisteredEvent } from '@venuta/core'
import { type SessionChoice, sessionDate } from '@venuta/core/rules'
import type { Font } from 'fontkit'
import PDFDocument from 'pdfkit'
import { cityOf } from '#/lib/time-zones'
import { capitals, drawable, extraBold, medium } from '#/modules/event/inter.server'
import { ticketCode } from '#/modules/event/ticket-code'
import { ownDates } from '#/modules/event/ticket-date'
import { ticketLookColors } from '#/modules/event/ticket-look-colors'
import { formatDay } from '#/modules/event/wall-clock'
import { placeOf, rangeOf, ticketDay } from '#/modules/event/when-and-where.server'
import { m } from '#/paraglide/messages'

declare global {
  namespace PDFKit.Mixins {
    interface PDFFont {
      // pdfkit also takes an opened font, which its types leave out.
      font(src: Font): this
    }
  }
}

const ink = '#090f1c'
const muted = '#4d5665'
const rule = '#dfe4ea'
const linkColor = '#007192'
// Points, on an A6 page.
const page = { width: 298, height: 420 }
const card = { x: 12, y: 12, width: 274, height: 396 }
const qrPanel = { x: 50, y: 44, size: 198, padding: 21.4 }
const perforation = 286
const left = 30
const width = page.width - 2 * left
const details = { y: 300, height: 98 }
const sessionsPanel = { x: 22, y: 44, width: 254, height: 356 }
const table = { x: 32, y: 52, width: 234, bottom: 374, time: 50, room: 44, gap: 4, size: 7.2 }

/** A Session a ticket has a place in. */
export type TicketSession = Pick<SessionChoice, 'day' | 'startsAt' | 'endsAt' | 'title' | 'room'>

/**
 * A ticket as a PDF, to show at the door or pass on without signing in: one page, then a table of
 * its `sessions`, in agenda order, if it has any. `url` is where its Buyer sees the current ones.
 */
export async function ticketPdf({
  event,
  ticket,
  total,
  buyer,
  url,
}: {
  event: Pick<RegisteredEvent, 'title' | 'startsAt' | 'endsAt' | 'timeZone' | 'location' | 'org'>
  ticket: Pick<OrderTicket, 'ticketType' | 'look' | 'admits' | 'number' | 'orderNumber'> & {
    token: string
    sessions: TicketSession[]
  }
  total: number
  buyer: string
  url: string
}): Promise<EmailAttachment> {
  // The first Order's say none: when they are sent, it is the only one.
  const order = ticket.orderNumber > 1 ? ticket.orderNumber : 'none'
  const doc = new PDFDocument({
    size: [page.width, page.height],
    margin: 0,
    // Empty, or pdfkit starts with Helvetica, which its build for Workers lacks.
    font: '',
    info: { Title: m.ticket_pdf_title({ title: event.title, order, ticket: ticket.number }) },
  })
  const chunks: Uint8Array<ArrayBuffer>[] = []
  const written = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', resolve)
    doc.on('error', reject)
  })

  drawCard(doc, ticket.look)
  drawPerforation(doc)
  drawQrCode(doc, ticket.token)
  drawHeader(doc, capitals(event.org.name), capitals(ticket.ticketType))
  const { day, start } = ticketDay(ticket.admits, event)
  doc.font(extraBold).fontSize(17).text(capitals(day), left, 252, { lineBreak: false })
  drawRight(doc.fontSize(9), capitals(start), 258.5)
  const number = m.ticket_pdf_number({ order, ticket: ticket.number, total })
  const name = drawable(buyer)
  const times = ownDates(ticket, event) ?? rangeOf(event)
  const count = ticket.sessions.length
  drawDetails(doc, {
    title: drawable(event.title),
    when: drawable(m.ticket_pdf_when({ times, city: cityOf(event.timeZone) })),
    place: drawable(placeOf(event.location)),
    bought: name ? m.ticket_pdf_bought({ number, buyer: name }) : number,
    sessions: count ? m.ticket_pdf_sessions({ count }) : '',
  })
  drawSessions(doc, { event, ticket, url })

  doc.end()
  await written
  return {
    // Characters that some systems don't allow in a file's name.
    filename: m.ticket_pdf_file({
      order,
      ticket: ticket.number,
      type: ticket.ticketType.replace(/[\p{Cc}\\/:*?"<>|]+/gu, '-'),
    }),
    contentType: 'application/pdf',
    content: new Uint8Array(await new Blob(chunks).arrayBuffer()),
  }
}

type Doc = InstanceType<typeof PDFDocument>

/** The card in its `look`, as every page has. */
function drawCard(doc: Doc, look: OrderTicket['look']) {
  const { x, y, width, height } = card
  const { flat, glows } = ticketLookColors[look]
  doc.save()
  doc.roundedRect(x, y, width, height, 16).clip()
  doc.rect(x, y, width, height).fill(flat)
  for (const glow of [...glows].reverse()) {
    const centerX = (glow.x / 100) * width
    const centerY = (glow.y / 100) * height
    // CSS's farthest-corner ellipse: the one touching the farthest sides, √2 times as large.
    const radiusX = Math.max(centerX, width - centerX) * Math.SQRT2
    const radiusY = Math.max(centerY, height - centerY) * Math.SQRT2
    const fill = doc.radialGradient(0, 0, 0, 0, 0, radiusX)
    fill.stop(0, glow.color, 1).stop(glow.fade / 100, glow.color, 0)
    doc.save()
    doc.translate(x + centerX, y + centerY).scale(1, radiusY / radiusX)
    doc.rect(-radiusX, -radiusX, 2 * radiusX, 2 * radiusX).fill(fill)
    doc.restore()
  }
  doc.restore()
}

function drawPerforation(doc: Doc) {
  const { x, width } = card
  for (const edge of [x, x + width]) doc.circle(edge, perforation, 9).fill('white')
  doc.save()
  doc.moveTo(28, perforation).lineTo(270, perforation)
  doc.lineWidth(1.4).dash(5, { space: 4 }).strokeOpacity(0.55).stroke(ink)
  doc.restore()
}

function drawQrCode(doc: Doc, token: string) {
  const { x, y, size, padding } = qrPanel
  doc.roundedRect(x, y, size, size, 8).fill('white')
  const code = ticketCode(token)
  doc.save()
  doc.translate(x + padding, y + padding).scale((size - 2 * padding) / code.size)
  doc.path(code.path).fill('black')
  doc.restore()
}

function drawHeader(doc: Doc, org: string, ticketType: string) {
  doc.font(extraBold).fontSize(8).fillColor(ink)
  if (doc.widthOfString(org) + 12 + doc.widthOfString(ticketType) <= width) {
    doc.text(org, left, 26, { lineBreak: false })
    drawRight(doc, ticketType, 26)
  } else {
    doc.text(org, left, 19, fitting(doc, 1, 0))
    doc.text(ticketType, left, 30, fitting(doc, 1, 0))
  }
}

function drawRight(doc: Doc, text: string, y: number) {
  doc.text(text, left + width - doc.widthOfString(text), y, { lineBreak: false })
}

/** Keeps text on at most `lines` lines, ending in … when it is cut. */
function fitting(doc: Doc, lines: number, lineGap: number) {
  // A little over, so rounding can't cost the last line.
  const height = lines * (doc.currentLineHeight(true) + lineGap) + 0.1
  return { width, height, lineGap, ellipsis: true }
}

/** What is under the perforation, all of it smaller when long names need more room than there is. */
function drawDetails(
  doc: Doc,
  {
    title,
    when,
    place,
    bought,
    sessions,
  }: { title: string; when: string; place: string; bought: string; sessions: string },
) {
  const rows = [
    { text: title, font: extraBold, size: 13, lines: 2, lineGap: 0, after: 3.3 },
    { text: when, font: medium, size: 8.5, lines: 2, lineGap: 1.7, after: 0 },
    { text: place, font: medium, size: 8.5, lines: 2, lineGap: 1.7, after: 9 },
    { text: bought, font: extraBold, size: 7.5, lines: 1, lineGap: 0, after: 5 },
    { text: sessions, font: extraBold, size: 7.5, lines: 1, lineGap: 0, after: 5 },
    { text: m.ticket_pdf_note(), font: medium, size: 7, lines: 3, lineGap: 1, after: 0 },
  ].filter(({ text }) => text)
  const layOut = (scale: number, draw: boolean) => {
    let y = details.y
    for (const { text, font, size, lines, lineGap, after } of rows) {
      doc.font(font).fontSize(size * scale)
      const options = fitting(doc, lines, lineGap * scale)
      // pdfkit measures all of the text, also the lines it won't draw.
      const height = Math.min(doc.heightOfString(text, options), options.height)
      if (draw) doc.text(text, left, y, options)
      y += height + after * scale
    }
    return y - details.y
  }
  let scale = 1
  while (layOut(scale, false) > details.height) scale -= 0.05
  layOut(scale, true)
}

/** The ticket's Sessions by day, on as many more pages as they need. */
function drawSessions(
  doc: Doc,
  {
    event,
    ticket,
    url,
  }: {
    event: Pick<RegisteredEvent, 'title' | 'startsAt' | 'timeZone'>
    ticket: Pick<OrderTicket, 'look'> & { sessions: TicketSession[] }
    url: string
  },
) {
  const { x, width, time, room: roomWidth, gap, size } = table
  const titleWidth = width - time - roomWidth - 2 * gap
  let y = table.bottom
  let shownDay: number | undefined
  for (const { day, startsAt, endsAt, ...session } of ticket.sessions) {
    const title = drawable(session.title)
    const room = drawable(session.room ?? '')
    const height = Math.max(
      doc.font(extraBold).fontSize(size).heightOfString(title, { width: titleWidth }),
      doc.font(medium).heightOfString(room, { width: roomWidth }),
      doc.currentLineHeight(true),
    )
    if (y + (day === shownDay ? 0 : 21) + height > table.bottom) {
      doc.addPage()
      drawCard(doc, ticket.look)
      drawHeader(doc, capitals(event.title), capitals(m.ticket_pdf_sessions_title()))
      const { x: left, y: top, width: wide, height: high } = sessionsPanel
      doc.roundedRect(left, top, wide, high, 8).fill('white')
      drawSessionsNote(doc, url)
      y = table.y
      shownDay = undefined
    }
    if (day !== shownDay) {
      if (shownDay !== undefined) y += 3
      const date = formatDay(sessionDate(event, day), 'long')
      doc.font(extraBold).fontSize(8).fillColor(ink).text(date, x, y, { lineBreak: false })
      y += 18
      shownDay = day
    }
    doc
      .moveTo(x, y - 3)
      .lineTo(x + width, y - 3)
      .lineWidth(0.5)
      .stroke(rule)
    doc.font(medium).fontSize(size).fillColor(muted)
    doc.text(`${startsAt} – ${endsAt}`, x, y, { lineBreak: false })
    doc.text(room, x + width - roomWidth, y, { width: roomWidth, align: 'right' })
    doc
      .font(extraBold)
      .fillColor(ink)
      .text(title, x + time + gap, y, { width: titleWidth })
    y += height + 4
  }
}

function drawSessionsNote(doc: Doc, url: string) {
  doc.font(medium).fontSize(6.5)
  doc.x = table.x
  doc.y = 379
  let link: string | null = null
  const parts = m.ticket_pdf_sessions_change.parts()
  for (const [index, part] of parts.entries()) {
    if (part.type !== 'text') {
      link = part.type === 'markup-start' ? url : null
      continue
    }
    doc.fillColor(link ? linkColor : muted).text(part.value, {
      width: table.width,
      link,
      underline: link !== null,
      continued: index < parts.length - 1,
    })
  }
}
