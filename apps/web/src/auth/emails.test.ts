import { describe, expect, it } from 'vitest'
import { invitationEmail, passwordResetEmail } from './emails.server'

const to = 'ada@example.com'
const url = 'https://venuta.test/link?token=abc&next=%2Fhome'

describe('auth emails', () => {
  it.each([
    ['password reset', () => passwordResetEmail({ to, url }), 'Reset your Venuta password'],
    [
      'invitation',
      () => invitationEmail({ to, role: 'admin', url }),
      "You're invited to join an organization on Venuta",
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

  it('the invitation email names the role', async () => {
    const email = await invitationEmail({ to, role: 'staff', url })
    expect(email.text).toContain('as staff.')
  })
})
