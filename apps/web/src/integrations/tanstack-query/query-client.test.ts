import { ORPCError } from '@orpc/client'
import { environmentManager, isServer, QueryObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getContext } from './query-client'

beforeEach(() => {
  vi.useFakeTimers()
  environmentManager.setIsServer(() => false)
})

afterEach(() => {
  vi.useRealTimers()
  environmentManager.setIsServer(() => isServer)
})

const refusals = [
  ['signed out', new ORPCError('UNAUTHORIZED')],
  ['not allowed', new ORPCError('FORBIDDEN')],
  ['not found', new ORPCError('NOT_FOUND')],
  ['a business error', new ORPCError('EVENT_FULL', { status: 409 })],
] as const

const failures = [
  ['a lost connection', new TypeError('Failed to fetch')],
  ['a 500', new ORPCError('INTERNAL_SERVER_ERROR')],
  ['a 503', new ORPCError('SERVICE_UNAVAILABLE')],
] as const

function failingRead(error: Error) {
  return { queryKey: ['read'], queryFn: vi.fn(() => Promise.reject(error)) }
}

/** Shows a read on a page until it settles, and says how often the server was asked. */
async function timesAsked(error: Error) {
  const { queryClient } = getContext()
  const read = failingRead(error)
  const observer = new QueryObserver(queryClient, read)
  const stop = observer.subscribe(() => {})
  await vi.runAllTimersAsync()
  expect(observer.getCurrentResult().error).toBe(error)
  stop()
  return read.queryFn.mock.calls.length
}

describe('a read a page shows', () => {
  it.each(refusals)('is asked for once when refused: %s', async (_, error) => {
    expect(await timesAsked(error)).toBe(1)
  })

  it.each(failures)('is tried three more times after %s', async (_, error) => {
    expect(await timesAsked(error)).toBe(4)
  })

  it('is asked for once while rendering on the server', async () => {
    environmentManager.setIsServer(() => true)
    expect(await timesAsked(new ORPCError('INTERNAL_SERVER_ERROR'))).toBe(1)
  })
})

it("a loader's failed read is asked for once, so its error page shows right away", async () => {
  const { queryClient } = getContext()
  const read = failingRead(new ORPCError('SERVICE_UNAVAILABLE'))
  const loaded = expect(queryClient.fetchQuery(read)).rejects.toThrow('Service Unavailable')
  await vi.runAllTimersAsync()
  await loaded
  expect(read.queryFn).toHaveBeenCalledTimes(1)
})
