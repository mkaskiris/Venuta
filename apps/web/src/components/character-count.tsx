import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

/**
 * How much of a text's limit is used, shown while the focus is inside the parent marked
 * `group/counted`. Only reaching the limit is announced, not every key.
 */
export function CharacterCount({ used, limit }: { used: number; limit: number }) {
  const number = new Intl.NumberFormat(getLocale())
  const full = used >= limit
  const color = full
    ? 'font-semibold text-destructive'
    : used >= limit * 0.9
      ? 'font-semibold text-warning'
      : 'text-muted-foreground'
  return (
    <>
      {used ? (
        <span
          data-slot="character-count"
          className={`hidden shrink-0 text-xs leading-none tabular-nums group-focus-within/counted:inline ${color}`}
        >
          {m.field_count({ used: number.format(used), limit: number.format(limit) })}
        </span>
      ) : null}
      <span aria-live="polite" className="sr-only">
        {full ? m.field_limit_reached({ limit: number.format(limit) }) : null}
      </span>
    </>
  )
}
