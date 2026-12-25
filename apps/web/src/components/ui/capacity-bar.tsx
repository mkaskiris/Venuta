/** How full something with a capacity is. Decorative: the numbers stand beside it as text. */
export function CapacityBar({ taken, capacity }: { taken: number; capacity: number }) {
  return (
    <div
      data-slot="capacity-bar"
      aria-hidden="true"
      className="h-1.5 overflow-hidden rounded-full bg-foreground/10"
    >
      <div
        className="h-full rounded-full bg-linear-90 from-primary to-primary-end"
        style={{ width: `${Math.min(100, (100 * taken) / capacity)}%` }}
      />
    </div>
  )
}
