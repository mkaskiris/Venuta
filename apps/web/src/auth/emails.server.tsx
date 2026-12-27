import type { EmailMessage } from '@venuta/core'
import type { ReactElement } from 'react'
import {
  EmailBox,
  EmailButton,
  EmailFrame,
  EmailHeading,
  EmailSmallText,
  EmailText,
  renderEmail,
  withMarkup,
} from '#/lib/email.server'
import { sender } from '#/lib/email-sender'
import { m } from '#/paraglide/messages'
import type { InvitableRole } from './roles'

// Emails never include what a visitor typed: they can go to someone else's address.
// Emails are English-only until a Person has a stored locale.

/** The code is in the subject too, so it can be read from the notification. */
export function signInCodeEmail({ to, otp }: { to: string; otp: string }) {
  return message(
    to,
    m.sign_in_code_email_subject({ code: otp }),
    <EmailFrame preview={m.sign_in_code_email_preview()}>
      <EmailHeading>{m.sign_in_code_email_title()}</EmailHeading>
      <EmailText>{m.sign_in_code_email_intro()}</EmailText>
      <EmailBox
        style={{
          padding: 22,
          textAlign: 'center',
          fontSize: 38,
          lineHeight: 1,
          fontWeight: 800,
          letterSpacing: '.18em',
        }}
      >
        {otp}
      </EmailBox>
      <EmailSmallText>{m.sign_in_code_email_ignore()}</EmailSmallText>
    </EmailFrame>,
  )
}

/** The link a Person asked for to set a new password. */
export function passwordResetEmail({ to, url }: { to: string; url: string }) {
  return message(
    to,
    m.password_reset_email_subject(),
    <EmailFrame preview={m.password_reset_email_expiry()}>
      <EmailHeading>{m.password_reset_email_title()}</EmailHeading>
      <EmailText>{m.password_reset_email_intro()}</EmailText>
      <EmailButton href={url}>{m.password_reset_email_title()}</EmailButton>
      <EmailSmallText>
        {m.password_reset_email_expiry()} {m.password_reset_email_ignore()}
      </EmailSmallText>
    </EmailFrame>,
  )
}

/**
 * An invitation to become a Member of an Org. It names no Org or inviter: those
 * are typed by whoever invites, and anyone can create an Org. The invitation
 * page shows them once the invitee signs in with this address.
 */
export function invitationEmail({
  to,
  role,
  url,
}: {
  to: string
  role: InvitableRole
  url: string
}) {
  return message(
    to,
    m.invitation_email_subject(),
    <EmailFrame preview={m.invitation_email_preview()}>
      <EmailHeading>{m.invitation_email_title()}</EmailHeading>
      <EmailText>{withMarkup(m.invitation_email_intro.parts({ role }))}</EmailText>
      <EmailButton href={url}>{m.invitation_email_link()}</EmailButton>
      <EmailSmallText>
        {m.invitation_email_expiry()} {m.invitation_email_ignore()}
      </EmailSmallText>
    </EmailFrame>,
  )
}

async function message(to: string, subject: string, email: ReactElement): Promise<EmailMessage> {
  return { from: sender, to: [{ email: to }], subject, ...(await renderEmail(email)) }
}
