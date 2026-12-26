import { ArrowDown, ArrowUp } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { m } from '#/paraglide/messages'

/** Move up and Move down for the row `index` of `ids`, called `name`. */
export function MoveButtons({
  ids,
  index,
  name,
  pending,
  onMove,
}: {
  ids: string[]
  index: number
  name: string
  pending: boolean
  /** Gets every id in the new order. */
  onMove: (ids: string[]) => void
}) {
  const swapWith = (to: number) => {
    const [moved, other] = [ids[index], ids[to]]
    return {
      variant: 'outline',
      size: 'icon-sm',
      pending,
      // `disabled` would drop the focus the moved row keeps.
      'aria-disabled': !moved || !other,
      onClick: () => {
        if (!moved || !other) return
        onMove(ids.map((id, at) => (at === index ? other : at === to ? moved : id)))
      },
    } as const
  }
  return (
    <>
      <Button {...swapWith(index - 1)} aria-label={m.move_up({ name })}>
        <ArrowUp />
      </Button>
      <Button {...swapWith(index + 1)} aria-label={m.move_down({ name })}>
        <ArrowDown />
      </Button>
    </>
  )
}
