import { expect, it, vi } from 'vitest'
import { sendAfterCommit } from '#/modules/event/send-after-commit'
import { requestScopeFromEnv } from './request-scope-from-env.server'

// Hoisted, as `env` reads the environment when it is imported.
vi.hoisted(() => {
  vi.stubEnv('MAILPIT_URL', '')
  vi.stubEnv('DATABASE_URL', 'postgres://nobody@127.0.0.1:1/none')
  vi.stubEnv('BETTER_AUTH_URL', 'http://localhost:3000')
  vi.stubEnv('BETTER_AUTH_SECRET', 'x'.repeat(32))
})

it('logs that no Mailer is configured beside each id, naming the setting in the error', async () => {
  const { mailer } = requestScopeFromEnv()
  const ada = { id: 'ada', email: 'ada@example.com' }
  const message = { from: { email: 'no-reply@venuta.test' }, subject: 'Your ticket', html: '' }
  using log = vi.spyOn(console, 'error').mockImplementation(() => {})

  await sendAfterCommit('Ticket email', ada.id, async () => {
    await mailer.send({ ...message, to: [ada] })
  })
  await sendAfterCommit('Event emails', null, () => mailer.sendToEach(message, [ada]))

  expect(log.mock.calls).toEqual([
    ['Ticket email failed', [{ id: 'ada', cause: 'unconfigured' }]],
    ['Event emails failed for 1 recipients', [{ id: 'ada', cause: 'unconfigured' }]],
  ])
  await expect(mailer.send({ ...message, to: [ada] })).rejects.toThrow('MAILPIT_URL')
})
