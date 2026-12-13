import * as React from "react"
import { cn } from "cn"
import { fieldStyles } from "./field-styles"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(fieldStyles, "field-sizing-content min-h-16 py-2", className)}
      {...props}
    />
  )
}

export { Textarea }
