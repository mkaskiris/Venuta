import { call, ORPCError } from '@orpc/server'
import { RPCHandler } from '@orpc/server/fetch'
import { InMemoryImageStore, InMemoryMailer, InMemoryPayments } from '@venuta/core/testing'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { base, type ORPCContext } from './procedures'

const bug = new Error('a bug')

// Failing procedures exist only here, never in the production router.
const broken = {
  bug: base.handler(() => {
    throw bug
  }),
  badOutput: base.output(z.number().positive()).handler(() => -1),
  expected: base.handler(() => {
    throw new ORPCError('NOT_FOUND')
  }),
}

const context: ORPCContext = {
  headers: new Headers(),
  getDb: () => {
    throw new Error('no database in this test')
  },
  getAuth: () => {
    throw new Error('no auth in this test')
  },
  mailer: new InMemoryMailer(),
  imageStore: new InMemoryImageStore(),
  imageUrl: (key) => key,
  payments: new InMemoryPayments(),
  baseUrl: 'http://localhost:3000',
}

describe('every procedure', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('logs a thrown bug once, with its stack and the procedure path', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(call(broken.bug, undefined, { context, path: ['broken', 'bug'] })).rejects.toBe(
      bug,
    )

    expect(log).toHaveBeenCalledTimes(1)
    // console.error prints an Error with its stack.
    expect(log).toHaveBeenCalledWith(expect.stringContaining('broken.bug'), bug)
  })

  it('logs output that fails its schema', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      call(broken.badOutput, undefined, { context, path: ['broken', 'badOutput'] }),
    ).rejects.toMatchObject({ code: 'INTERNAL_SERVER_ERROR' })

    expect(log).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('broken.badOutput'),
      expect.objectContaining({ message: 'Output validation failed' }),
    )
  })

  it('does not log an expected oRPC error', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(
      call(broken.expected, undefined, { context, path: ['broken', 'expected'] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' })

    expect(log).not.toHaveBeenCalled()
  })

  it('logs a bug once when served over HTTP', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const handler = new RPCHandler({ broken })

    const { response } = await handler.handle(
      new Request('http://localhost/api/rpc/broken/bug', { method: 'POST' }),
      { prefix: '/api/rpc', context },
    )

    expect(response?.status).toBe(500)
    expect(log).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledWith(expect.stringContaining('broken.bug'), bug)
  })
})
