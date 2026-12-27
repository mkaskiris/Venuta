import type { TicketLook } from '@venuta/core/rules'

/**
 * The looks of a ticket as in `styles.css`, for emails and PDFs, which can't use its variables.
 * Over the flat colour lie elliptical glows, the first on top: each has its centre at `x`% `y`% and
 * is gone `fade`% of the way to the farthest corner.
 */
export const ticketLookColors: Record<
  TicketLook,
  { flat: string; glows: { x: number; y: number; color: string; fade: number }[] }
> = {
  aurora: {
    flat: '#3bcabb',
    glows: [
      { x: 12, y: 18, color: '#50da79', fade: 60 },
      { x: 95, y: 22, color: '#77a4f6', fade: 58 },
      { x: 55, y: 100, color: '#6ce7ed', fade: 62 },
    ],
  },
  gold: {
    flat: '#f1b638',
    glows: [
      { x: 15, y: 12, color: '#fff0a1', fade: 55 },
      { x: 95, y: 35, color: '#e09036', fade: 60 },
      { x: 40, y: 100, color: '#ffdf75', fade: 60 },
    ],
  },
  frost: {
    flat: '#b9d2e2',
    glows: [
      { x: 15, y: 15, color: '#ebf8fc', fade: 58 },
      { x: 95, y: 30, color: '#9fadd5', fade: 60 },
      { x: 50, y: 100, color: '#c7edf1', fade: 60 },
    ],
  },
  ember: {
    flat: '#ff7676',
    glows: [
      { x: 12, y: 15, color: '#ffb063', fade: 58 },
      { x: 95, y: 30, color: '#e96cad', fade: 60 },
      { x: 45, y: 100, color: '#ffa988', fade: 60 },
    ],
  },
  violet: {
    flat: '#ae94f6',
    glows: [
      { x: 12, y: 15, color: '#e0a4ee', fade: 58 },
      { x: 95, y: 30, color: '#7d98f5', fade: 60 },
      { x: 50, y: 100, color: '#81d5f0', fade: 60 },
    ],
  },
}

export function gradientOf(look: TicketLook) {
  return ticketLookColors[look].glows
    .map(
      ({ x, y, color, fade }) =>
        `radial-gradient(ellipse at ${x}% ${y}%, ${color}, transparent ${fade}%)`,
    )
    .join(', ')
}
