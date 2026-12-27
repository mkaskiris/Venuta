import type { EmailMessage } from '@venuta/core'
import type { CSSProperties, ReactElement, ReactNode } from 'react'
import { Button, Head, Html, Img, Preview, render } from 'react-email'
import { m } from '#/paraglide/messages'
import type { MessagePart } from '#/paraglide/runtime'

// The look every email shares, built for mail apps: tables, inline styles, no web fonts, no SVG.
// Outlook and Yahoo drop gradients, so each has a flat colour behind it. Gmail ignores the dark
// styles, so the light ones must read well alone. A class names what dark recolours.

const styles = `
@media (prefers-color-scheme:dark){
.page{background-color:#11161f!important}
.glow{background-image:radial-gradient(420px 220px at 15% 0,#20b56140,transparent 70%),radial-gradient(420px 240px at 85% 0,#5283e040,transparent 70%)!important}
.card{background-color:#1a212b!important;border-color:#2b323c!important}
.fg{color:#e9ebee!important}
.muted{color:#b0b5ba!important}
.box{background-color:#232b36!important}
.line{border-color:#2f3640!important}
.link{color:#50ddd5!important}
.was{color:#8d949c!important}
}
@media (max-width:480px){.pad{padding:26px 20px!important}}
@media (max-width:370px){.ticket,.ticket img{width:100%!important;height:auto!important}.date{font-size:36px!important}}
`

const ink = '#1a2029'
const page = '#f8fafd'
const small = { fontSize: 14, lineHeight: 1.55, color: '#5c646f' }

/** The Org an email is sent for: its footer names it, and replies go to its support email. */
export type EmailOrg = { name: string; supportEmail: string }

/**
 * An email: the Venuta mark, `children` on a card, below the image at `coverUrl` if any, and the
 * footer. `preview` shows in the inbox beside the subject.
 */
export function EmailFrame({
  preview,
  coverUrl = null,
  org,
  children,
}: {
  preview: string
  coverUrl?: string | null
  org?: EmailOrg
  children: ReactNode
}) {
  return (
    <Html>
      <Head>
        <meta name="viewport" content="width=device-width" />
        <meta name="color-scheme" content="light dark" />
        <style>{styles}</style>
      </Head>
      <body className="page" style={{ margin: 0, backgroundColor: page }}>
        <Preview>{preview}</Preview>
        <EmailTable width="100%">
          <td
            className="page glow"
            align="center"
            style={{
              padding: '28px 12px 40px',
              // A long link or name wraps instead of widening the email.
              wordBreak: 'break-word',
              // Not on `body`: Outlook's tables don't inherit from it.
              fontFamily:
                "'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
              backgroundColor: page,
              backgroundImage:
                'radial-gradient(420px 220px at 15% 0,#69d98d59,transparent 70%),radial-gradient(420px 240px at 85% 0,#80adff4d,transparent 70%)',
            }}
          >
            <EmailTable width="100%" style={{ maxWidth: 560 }}>
              <td data-skip-in-text={true} style={{ padding: '0 8px 18px' }}>
                <VenutaMark />
              </td>
            </EmailTable>
            <EmailTable width="100%" style={{ maxWidth: 560 }}>
              <td
                className="card"
                style={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #e6e9ed',
                  borderRadius: 20,
                  overflow: 'hidden',
                }}
              >
                {coverUrl ? (
                  <Img
                    src={coverUrl}
                    alt=""
                    width={558}
                    style={{
                      display: 'block',
                      width: '100%',
                      height: 'auto',
                      borderRadius: '19px 19px 0 0',
                    }}
                  />
                ) : null}
                <EmailTable width="100%">
                  <td className="pad" style={{ padding: '34px 36px' }}>
                    {children}
                  </td>
                </EmailTable>
              </td>
            </EmailTable>
            <p className="muted" style={{ ...small, margin: '20px 12px 0', fontSize: 13 }}>
              {org ? (
                <>
                  {withMarkup(
                    m.email_questions.parts({ email: org.supportEmail }),
                    `mailto:${org.supportEmail}`,
                  )}
                  <br />
                  {m.email_sent_for({ org: org.name })}
                </>
              ) : (
                m.email_sent_by()
              )}
            </p>
          </td>
        </EmailTable>
      </body>
    </Html>
  )
}

export function EmailHeading({ children }: { children: ReactNode }) {
  return (
    <h1
      className="fg"
      style={{
        margin: '0 0 12px',
        fontSize: 28,
        lineHeight: 1.15,
        letterSpacing: '-.035em',
        fontWeight: 800,
        color: ink,
      }}
    >
      {children}
    </h1>
  )
}

/** `margin` replaces the space around it, as on the parts below. */
export function EmailText({
  margin = '0 0 16px',
  children,
}: {
  margin?: string
  children: ReactNode
}) {
  return (
    <p className="fg" style={{ margin, fontSize: 16, lineHeight: 1.55, color: ink }}>
      {children}
    </p>
  )
}

export function EmailSmallText({
  margin = '0',
  children,
}: {
  margin?: string
  children: ReactNode
}) {
  return (
    <p className="muted" style={{ ...small, margin }}>
      {children}
    </p>
  )
}

/** The email's one main action. The plain-text version writes `href` out after the label. */
export function EmailButton({
  href,
  margin = '24px 0',
  children,
}: {
  href: string
  margin?: string
  children: string
}) {
  return (
    <EmailTable style={{ margin }}>
      <td
        style={{
          borderRadius: 999,
          backgroundColor: '#32b364',
          backgroundImage: 'linear-gradient(120deg,#32b364,#00a6ae)',
        }}
      >
        <Button
          href={href}
          style={{ padding: '14px 26px', fontSize: 16, fontWeight: 700, color: '#021109' }}
        >
          {children}
        </Button>
      </td>
    </EmailTable>
  )
}

/** A grey box; `style` sets its padding and text. */
export function EmailBox({ style, children }: { style: CSSProperties; children: ReactNode }) {
  return (
    <EmailTable width="100%" style={{ margin: '22px 0' }}>
      <td
        className="box fg"
        style={{ backgroundColor: '#eef2f7', borderRadius: 14, color: ink, ...style }}
      >
        {children}
      </td>
    </EmailTable>
  )
}

/** A fact with its label on the left, under a line. Stack several in a row. */
export function EmailRow({ label, children }: { label: string; children: ReactNode }) {
  const cell = { padding: '14px 0', borderTop: '1px solid #e6e9ed', lineHeight: 1.5 }
  return (
    <EmailTable width="100%">
      <td className="muted line" valign="top" style={{ ...small, ...cell, width: 76 }}>
        {label}
      </td>
      <td className="fg line" style={{ ...cell, fontSize: 15, fontWeight: 700, color: ink }}>
        {children}
      </td>
    </EmailTable>
  )
}

/** A line under an `EmailRow`'s value; `was` is a value it no longer has. */
export function EmailRowDetail({ was, children }: { was?: boolean; children: ReactNode }) {
  return (
    <>
      <br />
      <span
        className={was ? 'was' : 'muted'}
        style={{ fontWeight: 400, fontSize: 14, color: was ? '#6b727c' : small.color }}
      >
        {children}
      </span>
    </>
  )
}

export function EmailLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="link" href={href} style={{ color: '#007192', textDecoration: 'underline' }}>
      {children}
    </a>
  )
}

function VenutaMark() {
  return (
    <EmailTable>
      <td
        style={{
          width: 24,
          height: 24,
          borderRadius: 8,
          backgroundColor: '#32b364',
          backgroundImage: 'linear-gradient(135deg,#32b364,#5f8de4)',
          fontSize: 0,
          lineHeight: 0,
        }}
      >
        &nbsp;
      </td>
      <td
        className="fg"
        style={{
          paddingLeft: 9,
          fontSize: 20,
          fontWeight: 800,
          letterSpacing: '-.03em',
          color: ink,
        }}
      >
        venuta
      </td>
    </EmailTable>
  )
}

/** A one-row table for layout; `children` are its cells. */
export function EmailTable({
  className,
  align,
  width,
  style,
  children,
}: {
  className?: string
  align?: 'center'
  width?: string
  style?: CSSProperties
  children: ReactNode
}) {
  return (
    <table
      className={className}
      align={align}
      role="presentation"
      cellPadding={0}
      cellSpacing={0}
      border={0}
      width={width}
      style={{ borderCollapse: 'separate', ...style }}
    >
      <tbody>
        <tr>{children}</tr>
      </tbody>
    </table>
  )
}

/** The `parts()` of a message that marks bold words `{#b}like this{/b}` and those linking to `href` `{#link}like this{/link}`. */
export function withMarkup(parts: MessagePart[], href?: string): ReactNode[] {
  let tag: string | null = null
  return parts.map((part) => {
    if (part.type !== 'text') {
      tag = part.type === 'markup-start' ? part.name : null
      return null
    }
    if (tag === 'b') return <b key={part.value}>{part.value}</b>
    if (tag === 'link' && href) {
      return (
        <EmailLink key={part.value} href={href}>
          {part.value}
        </EmailLink>
      )
    }
    return part.value
  })
}

/** Both bodies of a message. */
export async function renderEmail(
  email: ReactElement,
): Promise<Required<Pick<EmailMessage, 'html' | 'text'>>> {
  return {
    html: await render(email),
    text: await render(email, {
      plainText: true,
      htmlToTextOptions: { selectors: [{ selector: 'h1', options: { uppercase: false } }] },
    }),
  }
}
