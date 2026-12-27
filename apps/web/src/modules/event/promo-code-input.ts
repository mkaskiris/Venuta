import { eventInput, promoCodeInput } from '@venuta/core/rules'
import { z } from 'zod'
import { wallClock } from '#/modules/event/event-input'
import { toInstant } from '#/modules/event/wall-clock'

/**
 * A promo code as the form sends it: start and end as wall-clock times in `timeZone`, the one the
 * form named, so that they mean what the person saw even if the Event's has changed since.
 */
export const promoCodeFormInput = z
  .object({
    ...promoCodeInput.shape,
    startsAt: wallClock.nullable(),
    endsAt: wallClock.nullable(),
    timeZone: eventInput.shape.timeZone,
  })
  .transform(
    // Annotated because pipe needs the output to fit promoCodeInput's input.
    ({ timeZone, startsAt, endsAt, ...code }): z.input<typeof promoCodeInput> => ({
      ...code,
      startsAt: startsAt === null ? null : toInstant(startsAt, timeZone),
      endsAt: endsAt === null ? null : toInstant(endsAt, timeZone),
    }),
  )
  .pipe(promoCodeInput)

export type PromoCodeFormInput = z.input<typeof promoCodeFormInput>
