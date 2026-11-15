import type { EmailAddress, EmailMessage } from '@venuta/core'

const from: EmailAddress = { email: 'no-reply@venuta.app', name: 'Venuta' }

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
}: {
  to: string
  signInUrl: string
}): EmailMessage {
  return message(to, 'You already have a Venuta account', [
    'Hi,',
    'Someone tried to sign up for Venuta with this email address. You already have an account, so sign in instead:',
    { link: signInUrl, label: 'Sign in' },
    // TODO(VEN-10): link "forgot password" here once password reset exists.
    "If this wasn't you, you can ignore this email. Your account hasn't changed.",
  ])
}

function message(to: string, subject: string, paragraphs: Paragraph[]): EmailMessage {
  return { from, to: [{ email: to }], subject, ...render(paragraphs) }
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
