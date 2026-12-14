import type { EmailMessage } from '@venuta/core'
import type { ReactElement, ReactNode } from 'react'
import { Body, Container, Head, Html, Link, Preview, render, Text } from 'react-email'
import { sender } from '#/lib/email-sender'
import { m } from '#/paraglide/messages'

// Emails never include what a visitor typed (like their name): anyone can sign
// up with someone else's address.
// Emails are English-only until a Person has a stored locale.

export function signInCodeEmail({ to, otp }: { to: string; otp: string }) {
  return message(
    to,
    m.sign_in_code_email_subject(),
    <AuthEmailFrame intro={m.sign_in_code_email_intro()}>
      <Text style={{ fontSize: '24px', fontWeight: 'bold' }}>{otp}</Text>
      <Text>{m.sign_in_code_email_expiry()}</Text>
    </AuthEmailFrame>,
  )
}

/** The email a new Person receives to verify their address. */
export function verificationEmail({ to, url }: { to: string; url: string }) {
  return message(
    to,
    m.verification_email_subject(),
    <AuthEmailFrame intro={m.verification_email_intro()}>
      <LinkLine href={url}>{m.verification_email_link()}</LinkLine>
      <Text>{m.verification_email_ignore()}</Text>
    </AuthEmailFrame>,
  )
}

/** Sent instead of a second account when someone signs up with a registered address. */
export function existingAccountEmail({
  to,
  signInUrl,
  forgotPasswordUrl,
}: {
  to: string
  signInUrl: string
  forgotPasswordUrl: string
}) {
  return message(
    to,
    m.existing_account_email_subject(),
    <AuthEmailFrame intro={m.existing_account_email_intro()}>
      <LinkLine href={signInUrl}>{m.existing_account_email_sign_in()}</LinkLine>
      <Text>{m.existing_account_email_forgot()}</Text>
      <LinkLine href={forgotPasswordUrl}>{m.existing_account_email_reset()}</LinkLine>
      <Text>{m.existing_account_email_ignore()}</Text>
    </AuthEmailFrame>,
  )
}

/** The link a Person asked for to set a new password. */
export function passwordResetEmail({ to, url }: { to: string; url: string }) {
  return message(
    to,
    m.password_reset_email_subject(),
    <AuthEmailFrame intro={m.password_reset_email_intro()}>
      <LinkLine href={url}>{m.password_reset_email_link()}</LinkLine>
      <Text>{m.password_reset_email_expiry()}</Text>
      <Text>{m.password_reset_email_ignore()}</Text>
    </AuthEmailFrame>,
  )
}

/**
 * An invitation to become a Member of an Org. It names no Org or inviter: those
 * are typed by whoever invites, and anyone can create an Org. The invitation
 * page shows them once the invitee signs in with this address.
 */
export function invitationEmail({ to, role, url }: { to: string; role: string; url: string }) {
  return message(
    to,
    m.invitation_email_subject(),
    <AuthEmailFrame intro={m.invitation_email_intro({ role })}>
      <LinkLine href={url}>{m.invitation_email_link()}</LinkLine>
      <Text>{m.invitation_email_expiry()}</Text>
      <Text>{m.invitation_email_ignore()}</Text>
    </AuthEmailFrame>,
  )
}

async function message(to: string, subject: string, email: ReactElement): Promise<EmailMessage> {
  return {
    from: sender,
    to: [{ email: to }],
    subject,
    html: await render(email),
    text: await render(email, { plainText: true }),
  }
}

/** The shell every auth email shares: a greeting and `intro`, then `children`. */
function AuthEmailFrame({ intro, children }: { intro: string; children: ReactNode }) {
  return (
    <Html>
      <Head />
      <Preview>{intro}</Preview>
      <Body style={{ fontFamily: 'sans-serif' }}>
        <Container>
          <Text>{m.auth_email_greeting()}</Text>
          <Text>{intro}</Text>
          {children}
        </Container>
      </Body>
    </Html>
  )
}

function LinkLine({ href, children }: { href: string; children: string }) {
  return (
    <Text>
      <Link href={href}>{children}</Link>
    </Text>
  )
}
