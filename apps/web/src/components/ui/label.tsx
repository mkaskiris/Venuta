"use client"

import * as React from "react"
import { cn } from "cn"
import { Label as LabelPrimitive } from "radix-ui"

import { m } from "#/paraglide/messages"

function Label({
  className,
  ...props
}: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn(
        "flex items-center gap-2 text-sm leading-tight font-semibold select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

/**
 * The red * after a required field's label. It is for sight only: a control says `required` itself.
 * `spoken` says it in words instead, for a group, which has no such attribute.
 */
function RequiredMark({ spoken = false }: { spoken?: boolean }) {
  return (
    <>
      <span
        aria-hidden="true"
        data-slot="required-mark"
        className="ml-0.5 text-destructive after:content-['*']"
      />
      {spoken ? <span className="sr-only"> {m.field_required()}</span> : null}
    </>
  )
}

export { Label, RequiredMark }
