import { authed } from '#/orpc/procedures'

/** The signed-in Person. */
export const me = authed.handler(({ context }) => context.person)
