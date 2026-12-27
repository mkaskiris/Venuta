import type { Event } from '#/modules/event/event.queries'

/** The Event's public address carrying the promo code `code`. For the browser only: it takes the origin from the page. */
export function promoCodeLink({ slug }: Pick<Event, 'slug'>, code: string) {
  return `${window.location.origin}/events/${slug}?code=${code}`
}

/** `?code=` of a public page: the promo code it was opened with, as typed. */
export function promoCodeSearch({ code }: Record<string, unknown>): { code?: string | undefined } {
  return { code: typeof code === 'string' && code ? code : undefined }
}
