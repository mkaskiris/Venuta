import { describe, expect, it } from 'vitest'
import {
  existingAccountEmail,
  invitationEmail,
  passwordResetEmail,
  verificationEmail,
} from './emails.server'

const to = 'ada@example.com'
const url = 'https://venuta.test/link?token=abc&next=%2Fhome'
const otherUrl = 'https://venuta.test/forgot-password'

describe('auth emails', () => {
  it.each([
    ['verification', () => verificationEmail({ to, url }), 'Verify your email for Venuta'],
    ['password reset', () => passwordResetEmail({ to, url }), 'Reset your Venuta password'],
    [
      'invitation',
      () => invitationEmail({ to, role: 'admin', url }),
      "You're invited to join an organization on Venuta",
    ],
    [
      'existing account',
      () => existingAccountEmail({ to, signInUrl: url, forgotPasswordUrl: otherUrl }),
      'You already have a Venuta account',
    ],
  ])('the %s email renders from React Email with its link in both parts', async (_, build, subject) => {
    const email = await build()
    expect(email.to).toEqual([{ email: to }])
    expect(email.subject).toBe(subject)
    expect(email.html).toMatch(/^<!DOCTYPE html/)
    expect(email.html).toContain('href="https://venuta.test/link?token=abc&amp;next=%2Fhome"')
    expect(email.text).toContain(url)
    expect(email.text).not.toContain('<')
  })

  it('the existing account email links to both signing in and resetting the password', async () => {
    const email = await existingAccountEmail({ to, signInUrl: url, forgotPasswordUrl: otherUrl })
    expect(email.text?.indexOf(url)).toBeLessThan(email.text?.indexOf(otherUrl) ?? -1)
    expect(email.html).toContain(`href="${otherUrl}"`)
  })

  it('the invitation email names the role', async () => {
    const email = await invitationEmail({ to, role: 'staff', url })
    expect(email.text).toContain('as staff.')
  })
})
