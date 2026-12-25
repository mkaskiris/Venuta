import * as React from "react"
import { cn } from "cn"
import { SearchIcon } from "lucide-react"
import { Input } from "#/components/ui/input"

/** A search box that its icon and placeholder explain, so `aria-label` names it for screen readers. */
function SearchInput({
  className,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "type"> & { "aria-label": string }) {
  return (
    <div className="relative w-full" data-slot="search-input-wrapper">
      <SearchIcon
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input type="search" className={cn("pl-9", className)} {...props} />
    </div>
  )
}

export { SearchInput }
