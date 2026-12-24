/** The images an Event has a place for. A new one needs a column (docs/adr/0009). */
export const eventImageSlots = ['cover', 'banner'] as const

export type EventImageSlot = (typeof eventImageSlots)[number]
