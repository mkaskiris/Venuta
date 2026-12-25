import * as React from "react"
import { cn } from "cn"
import { ChevronDownIcon } from "lucide-react"
import { fieldStyles } from "./field-styles"

function NativeSelect({
  className,
  size = "default",
  fullWidth = false,
  ...props
}: Omit<React.ComponentProps<"select">, "size"> & {
  size?: "sm" | "default"
  /** Fills its column, as an Input does, instead of fitting its options. */
  fullWidth?: boolean
}) {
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
