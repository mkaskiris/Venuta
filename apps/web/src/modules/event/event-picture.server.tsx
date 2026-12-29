import { env } from 'cloudflare:workers'
import antonFile from '@fontsource/anton/files/anton-latin-400-normal.woff?inline'
import { initWasm, Resvg } from '@resvg/resvg-wasm'
import resvgFile from '@resvg/resvg-wasm/index_bg.wasm'
import type { CSSProperties } from 'react'
import { ImageResponse } from 'workers-og'
import { bytesOf } from '#/lib/data-url'
import { capitals, drawable, extraBoldBytes, mediumBytes } from '#/modules/event/inter.server'
import type { EventPicture } from '#/modules/event/link-preview.server'
import { pictureSize } from '#/modules/event/link-preview-tags'
import { barcodeDashes, barcodePath } from '#/modules/event/ticket-barcode'
import { ticketLookColors } from '#/modules/event/ticket-look-colors'
import { m } from '#/paraglide/messages'

await initWasm(resvgFile)

const fonts = [
  { name: 'Inter', data: mediumBytes.buffer, weight: 500 as const },
  { name: 'Inter', data: extraBoldBytes.buffer, weight: 800 as const },
  { name: 'Anton', data: bytesOf(antonFile).buffer, weight: 400 as const },
]

const ink = '#090f1c'
const card = { width: 318, height: 525, radius: 17, padding: 22 }
const notch = { y: card.height - 80, radius: 12 }

/** The most characters of the Org's and the Ticket Type's name that fit on one line together. */
const maxOnOneLine = 22

/** On its own, and below a banner. */
const dateSizes = { day: [146, 52], days: [100, 52], months: [70, 36] } as const

/** Draws `picture` as a PNG. */
export async function drawEventPicture(picture: EventPicture) {
  const { bannerUrl } = picture.ticket
  const banner = bannerUrl && (await drawableBanner(bannerUrl))
  const svg = await new ImageResponse(<Picture picture={picture} banner={banner} />, {
    ...pictureSize,
    fonts,
    format: 'svg',
  })
  return pngOf(await svg.text())
}

/** `workers-og` can make the PNG too, but never frees its memory: 3 MB a picture, in a Worker of 128 MB. */
function pngOf(svg: string) {
  const resvg = new Resvg(svg)
  try {
    const image = resvg.render()
    try {
      return new Uint8Array(image.asPng())
    } finally {
      image.free()
    }
  } finally {
    resvg.free()
  }
}

/** The banner as a data URL of a JPEG: they are stored as WebP, which Satori can't read. */
async function drawableBanner(url: string) {
  const { ok, status, body } = await fetch(url)
  if (!ok || !body) throw new Error(`The banner answered ${status}`)
  const converted = await env.IMAGES.input(body)
    .transform({ width: 2 * card.width })
    .output({ format: 'image/jpeg', background: '#ffffff' })
  const bytes = await converted.response().arrayBuffer()
  return `data:image/jpeg;base64,${Buffer.from(bytes).toString('base64')}`
}

function Picture({ picture, banner }: { picture: EventPicture; banner: string | null }) {
  const { title, cancelled, when, place, ticket } = picture
  const glow = ticketLookColors[ticket.look].flat
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        width: '100%',
        height: '100%',
        padding: '0 80px 0 72px',
        backgroundColor: '#11161f',
        backgroundImage: `radial-gradient(circle at 80% 50%, ${glow}59, ${glow}00 60%)`,
        color: '#e9ebee',
        fontFamily: 'Inter',
        fontSize: 32,
        fontWeight: 500,
        lineHeight: 1.35,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', width: 660 }}>
        {cancelled ? (
          <div
            style={{
              display: 'flex',
              alignSelf: 'flex-start',
              marginBottom: 28,
              padding: '8px 24px',
              borderRadius: 14,
              backgroundColor: '#ff968d',
              color: '#021109',
              fontWeight: 800,
            }}
          >
            {m.events_status_cancelled()}
          </div>
        ) : null}
        <div style={{ ...clamped(3), fontSize: 64, fontWeight: 800, lineHeight: 1.12 }}>
          {drawable(title)}
        </div>
        <div style={{ ...clamped(3), marginTop: 30 }}>{when}</div>
        <div style={{ ...clamped(2), marginTop: 10, color: '#b0b5ba' }}>{drawable(place)}</div>
      </div>
      <Ticket ticket={ticket} banner={banner} />
    </div>
  )
}

function clamped(lines: number): CSSProperties {
  return { display: 'block', lineClamp: lines, wordBreak: 'break-word' }
}

/** The front of a ticket as `ticket.tsx` draws it, in the styles Satori knows. */
function Ticket({ ticket, banner }: { ticket: EventPicture['ticket']; banner: string | null }) {
  const { width, height, radius, padding } = card
  const { flat, glows } = ticketLookColors[ticket.look]
  const names = [ticket.orgName, ticket.ticketType].map(capitals)
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        width,
        height,
        padding: `20px ${padding}px`,
        color: ink,
        backgroundColor: flat,
        // Fades to the glow's own colour: Satori draws `transparent` as black.
        backgroundImage: glows
          .map(
            ({ x, y, color, fade }) =>
              `radial-gradient(ellipse at ${x}% ${y}%, ${color}, ${color}00 ${fade}%)`,
          )
          .join(', '),
        clipPath: `path('${outline}')`,
        borderRadius: radius,
      }}
    >
      <div
        style={{ ...line, flexDirection: names.join('').length > maxOnOneLine ? 'column' : 'row' }}
      >
        {names.map((name, index) => (
          <div
            key={index === 0 ? 'org' : 'type'}
            style={{
              display: 'block',
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
            }}
          >
            {name}
          </div>
        ))}
      </div>
      {banner ? (
        <img
          src={banner}
          alt=""
          width={width - 2 * padding}
          height={width - 2 * padding}
          style={{ marginTop: 10, borderRadius: 8, objectFit: 'cover' }}
        />
      ) : null}
      <div
        style={{
          display: 'flex',
          flexGrow: 1,
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: 'Anton',
          fontWeight: 400,
          fontSize: dateSizes[ticket.span][banner ? 1 : 0],
          lineHeight: 1.06,
          textAlign: 'center',
          whiteSpace: 'pre',
        }}
      >
        {ticket.lines.map(capitals).join(banner ? '  ' : '\n')}
      </div>
      <div style={{ ...line, justifyContent: 'center' }}>{capitals(ticket.start)}</div>
      <div
        style={{
          position: 'absolute',
          top: notch.y - 1,
          left: padding,
          right: padding,
          borderTop: `2px dashed ${ink}8c`,
        }}
      />
      <Barcode />
    </div>
  )
}

const line: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  fontSize: 15,
  fontWeight: 800,
  letterSpacing: '0.06em',
}

/** The ticket's edge with a notch at each end of the tear line. */
const outline = (() => {
  const { width, height } = card
  const { y, radius } = notch
  const arc = `A${radius} ${radius} 0 0 0`
  return `M0 0H${width}V${y - radius}${arc} ${width} ${y + radius}V${height}H0V${y + radius}${arc} 0 ${y - radius}Z`
})()

function Barcode() {
  return (
    <svg
      aria-hidden="true"
      width={card.width - 2 * card.padding}
      height={42}
      viewBox="0 0 264 32"
      preserveAspectRatio="none"
      style={{ marginTop: 42 }}
    >
      <path d={barcodePath} stroke={ink} strokeWidth="32" strokeDasharray={barcodeDashes} />
    </svg>
  )
}
