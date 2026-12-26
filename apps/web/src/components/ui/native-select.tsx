import * as React from "react"
import { cn } from "cn"
import { ChevronDownIcon } from "lucide-react"
import { fieldStyles } from "./field-styles"

// Safari reports a pick only when it differs from the last one, or from the value at the last focus,
// so when the app changes the value under the focus, the select needs the focus again.
function useReportedPicks({
  onChange,
  onFocus,
}: Pick<React.ComponentProps<"select">, "onChange" | "onFocus">) {
  const ref = React.useRef<HTMLSelectElement>(null)
  const lastPick = React.useRef<string>(undefined)

  function refocusIfChanged() {
    const select = ref.current
    if (!select || document.activeElement !== select || select.value === lastPick.current) return
    const focusVisible = select.matches(":focus-visible")
    select.blur()
    select.focus({ preventScroll: true, focusVisible })
  }
  React.useEffect(refocusIfChanged)

  return {
    ref,
    onFocus(event: React.FocusEvent<HTMLSelectElement>) {
      lastPick.current = event.currentTarget.value
      onFocus?.(event)
    },
    onChange(event: React.ChangeEvent<HTMLSelectElement>) {
      lastPick.current = event.currentTarget.value
      onChange?.(event)
      // React puts a refused pick back after this handler, without a render.
      queueMicrotask(refocusIfChanged)
    },
  }
}

function NativeSelect({
  className,
  size = "default",
  fullWidth = false,
  onChange,
  onFocus,
  ...props
}: Omit<React.ComponentProps<"select">, "size" | "ref"> & {
  size?: "sm" | "default"
  /** Fills its column, as an Input does, instead of fitting its options. */
  fullWidth?: boolean
}) {
  const reportedPicks = useReportedPicks({ onChange, onFocus })
  return (
    <div
      className={cn("group/native-select relative max-w-full", !fullWidth && "w-fit")}
      data-slot="native-select-wrapper"
    >
      <select
        data-slot="native-select"
        data-size={size}
        className={cn(fieldStyles, "h-10 appearance-none py-2 pr-9 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[size=sm]:h-8 data-[size=sm]:py-1", className)}
        {...props}
        {...reportedPicks}
      />
      <ChevronDownIcon
        className="pointer-events-none absolute top-1/2 right-3.5 size-4 -translate-y-1/2 text-muted-foreground select-none"
        aria-hidden="true"
        data-slot="native-select-icon"
      />
    </div>
  )
}

function NativeSelectOption({
  className,
  ...props
}: React.ComponentProps<"option">) {
  return (
    <option
      data-slot="native-select-option"
      className={cn("bg-popover text-popover-foreground", className)}
      {...props}
    />
  )
}

function NativeSelectOptGroup({
  className,
  ...props
}: React.ComponentProps<"optgroup">) {
  return (
    <optgroup
      data-slot="native-select-optgroup"
      className={cn("bg-popover text-popover-foreground", className)}
      {...props}
    />
  )
}

export { NativeSelect, NativeSelectOptGroup, NativeSelectOption }
