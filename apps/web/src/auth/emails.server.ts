import type { EmailAddress, EmailMessage } from '@venuta/core'

/** Who every email comes from. */
export const sender: EmailAddress = { email: 'no-reply@venuta.app', name: 'Venuta' }

type Paragraph = string | { link: string; label: string }

// Emails never include what a visitor typed (like their name): anyone can sign
// up with someone else's address.
// Emails are English-only until a Person has a stored locale.

/** The email a new Person receives to verify their address. */
export function verificationEmail({ to, url }: { to: string; url: string }): EmailMessage {
  return message(to, 'Verify your email for Venuta', [
    'Hi,',
    'Confirm your email address to finish signing up:',
    { link: url, label: 'Verify email' },
    "If you didn't sign up for Venuta, ignore this email.",
  ])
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
}): EmailMessage {
  return message(to, 'You already have a Venuta account', [
    'Hi,',
    'Someone tried to sign up for Venuta with this email address. You already have an account, so sign in instead:',
    { link: signInUrl, label: 'Sign in' },
    'Forgot your password?',
    { link: forgotPasswordUrl, label: 'Reset password' },
    "If this wasn't you, you can ignore this email. Your account hasn't changed.",
  ])
}

/** The link a Person asked for to set a new password. */
export function passwordResetEmail({ to, url }: { to: string; url: string }): EmailMessage {
  return message(to, 'Reset your Venuta password', [
    'Hi,',
    'Someone asked to reset the password for your Venuta account. Set a new one here:',
    { link: url, label: 'Reset password' },
    'The link works once and expires in 1 hour.',
    "If you didn't ask for this, ignore this email. Your password hasn't changed.",
  ])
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
  role: string
  url: string
}): EmailMessage {
  return message(to, "You're invited to join an organization on Venuta", [
    'Hi,',
    `You're invited to join an organization on Venuta as ${role}. Sign in or sign up with this email address, then accept the invitation:`,
    { link: url, label: 'View invitation' },
    'The invitation expires in 48 hours.',
    "If you weren't expecting this, ignore this email.",
  ])
}

function message(to: string, subject: string, paragraphs: Paragraph[]): EmailMessage {
  return { from: sender, to: [{ email: to }], subject, ...render(paragraphs) }
}

/** Renders the same paragraphs as plain text and HTML. */
function render(paragraphs: Paragraph[]): { text: string; html: string } {
  return {
    text: paragraphs.map((p) => (typeof p === 'string' ? p : p.link)).join('\n\n'),
    html: paragraphs
      .map((p) =>
        typeof p === 'string'
          ? `<p>${escapeHtml(p)}</p>`
          : `<p><a href="${escapeHtml(p.link)}">${escapeHtml(p.label)}</a></p>`,
      )
      .join(''),
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
