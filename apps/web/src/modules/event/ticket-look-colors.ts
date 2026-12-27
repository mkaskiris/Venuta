import type { TicketLook } from '@venuta/core/rules'

/** The looks of a ticket as in `styles.css`, for emails, which can't use its variables. */
export const ticketLookColors: Record<TicketLook, { flat: string; gradient: string }> = {
  aurora: {
    flat: '#3bcabb',
    gradient:
      'radial-gradient(ellipse at 12% 18%, #50da79, transparent 60%), radial-gradient(ellipse at 95% 22%, #77a4f6, transparent 58%), radial-gradient(ellipse at 55% 100%, #6ce7ed, transparent 62%)',
  },
  gold: {
    flat: '#f1b638',
    gradient:
      'radial-gradient(ellipse at 15% 12%, #fff0a1, transparent 55%), radial-gradient(ellipse at 95% 35%, #e09036, transparent 60%), radial-gradient(ellipse at 40% 100%, #ffdf75, transparent 60%)',
  },
  frost: {
    flat: '#b9d2e2',
    gradient:
      'radial-gradient(ellipse at 15% 15%, #ebf8fc, transparent 58%), radial-gradient(ellipse at 95% 30%, #9fadd5, transparent 60%), radial-gradient(ellipse at 50% 100%, #c7edf1, transparent 60%)',
  },
  ember: {
    flat: '#ff7676',
    gradient:
      'radial-gradient(ellipse at 12% 15%, #ffb063, transparent 58%), radial-gradient(ellipse at 95% 30%, #e96cad, transparent 60%), radial-gradient(ellipse at 45% 100%, #ffa988, transparent 60%)',
  },
  violet: {
    flat: '#ae94f6',
    gradient:
      'radial-gradient(ellipse at 12% 15%, #e0a4ee, transparent 58%), radial-gradient(ellipse at 95% 30%, #7d98f5, transparent 60%), radial-gradient(ellipse at 50% 100%, #81d5f0, transparent 60%)',
  },
}
