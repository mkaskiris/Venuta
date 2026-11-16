import { call, os } from '@orpc/server'
import { fail, ok } from '@venuta/db'
import { describe, expect, it } from 'vitest'
import { type BusinessErrorCatalog, errorsFor, errorsFrom, orThrow } from './business-errors'

// The production catalog starts empty, so these tests use their own codes.
// Results with these codes are written as literals: `fail` only takes real codes.
type TestCode = 'EVENT_FULL' | 'ALREADY_MEMBER'

const testCatalog = {
  EVENT_FULL: { status: 409, message: 'This Event is full.' },
  ALREADY_MEMBER: { status: 409, message: 'That person is already a Member.' },
} satisfies BusinessErrorCatalog<TestCode>

const testErrorsFor = errorsFrom(testCatalog)

type Registration = { ok: true; value: string } | { ok: false; reason: TestCode }

function register(result: Registration) {
  return os
    .errors(testErrorsFor('EVENT_FULL', 'ALREADY_MEMBER'))
    .handler(({ errors }) => orThrow(result, errors))
}

describe('orThrow', () => {
  it("returns an ok result's value", async () => {
    expect(await call(register(ok('registration-1')), undefined)).toBe('registration-1')
  })

  it("throws the declared error for a failure's reason, with its status and message", async () => {
    await expect(
      call(register({ ok: false, reason: 'EVENT_FULL' }), undefined),
    ).rejects.toMatchObject({
      code: 'EVENT_FULL',
      status: 409,
      message: 'This Event is full.',
      defined: true,
    })
  })
})

// Type-level cases, checked by `pnpm typecheck`: each line under an
// expect-error directive is a mistake the compiler must reject.

// A typo in `fail`.
// @ts-expect-error 'ALREADY_MEMBR' is not a BusinessErrorCode
fail('ALREADY_MEMBR')

// A code with no catalog entry.
// @ts-expect-error ALREADY_MEMBER is missing
;({ EVENT_FULL: { status: 409, message: 'Full.' } }) satisfies BusinessErrorCatalog<TestCode>

// A catalog entry for no code.
;({
  EVENT_FULL: { status: 409, message: 'Full.' },
  ALREADY_MEMBER: { status: 409, message: 'Already a Member.' },
  // @ts-expect-error NOT_A_CODE is not a code
  NOT_A_CODE: { status: 409, message: 'No such code.' },
}) satisfies BusinessErrorCatalog<TestCode>

// A status that isn't a client error.
;({
  // @ts-expect-error 500 is not a ClientErrorStatus
  EVENT_FULL: { status: 500, message: 'Full.' },
  ALREADY_MEMBER: { status: 409, message: 'Already a Member.' },
}) satisfies BusinessErrorCatalog<TestCode>

// errorsFor with a code that isn't in the catalog.
// @ts-expect-error NOT_A_CODE is not in the production catalog
errorsFor('NOT_A_CODE')
// @ts-expect-error NOT_A_CODE is not in the test catalog
testErrorsFor('NOT_A_CODE')

// A procedure that doesn't declare every reason its service returns.
os.errors(testErrorsFor('EVENT_FULL')).handler(({ errors }) =>
  // @ts-expect-error ALREADY_MEMBER is not declared
  orThrow({ ok: false, reason: 'ALREADY_MEMBER' } as Registration, errors),
)
