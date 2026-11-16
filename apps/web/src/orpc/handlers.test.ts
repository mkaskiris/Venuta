import { ORPCError, os } from '@orpc/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createOpenAPIHandler, createRPCHandler } from './handlers'
import type { ORPCContext } from './procedures'

type Procedure = 'bug' | 'expected'

const bug = new Error('a bug')

// Throwing procedures exist only here, never in the production router.
const base = os.$context<ORPCContext>()
const testRouter = {
  broken: {
    bug: base.route({ method: 'GET', path: '/broken/bug' }).handler(() => {
      throw bug
    }),
    expected: base.route({ method: 'GET', path: '/broken/expected' }).handler(() => {
      throw new ORPCError('NOT_FOUND')
    }),
  },
}

const context: ORPCContext = {
  headers: new Headers(),
  getDb: () => {
    throw new Error('no database in this test')
  },
  getAuth: () => {
    throw new Error('no auth in this test')
  },
}

const endpoints = [
  {
    name: 'RPC',
    handler: createRPCHandler(testRouter),
    prefix: '/api/rpc',
    url: (procedure: Procedure) => `http://localhost/api/rpc/broken/${procedure}`,
    method: 'POST',
  },
  {
    name: 'REST',
    handler: createOpenAPIHandler(testRouter),
    prefix: '/api',
    url: (procedure: Procedure) => `http://localhost/api/broken/${procedure}`,
    method: 'GET',
  },
] as const

describe.each(endpoints)('the $name endpoint', ({ handler, prefix, url, method }) => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function request(procedure: Procedure): Promise<number | undefined> {
    const { response } = await handler.handle(new Request(url(procedure), { method }), {
      prefix,
      context,
    })
    return response?.status
  }

  it('logs a bug once, with its stack and the procedure path', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(await request('bug')).toBe(500)

    expect(log).toHaveBeenCalledTimes(1)
    // console.error prints an Error with its stack.
    expect(log).toHaveBeenCalledWith(expect.stringContaining('broken.bug'), bug)
  })

  it('does not log an expected oRPC error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(await request('expected')).toBe(404)

    expect(log).not.toHaveBeenCalled()
  })
})
