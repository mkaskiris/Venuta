import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Avatar as AvatarPrimitive } from "radix-ui"

const avatarVariants = cva(
  "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-foreground font-semibold text-background select-none",
  {
    variants: {
      size: {
        sm: "size-8 text-xs",
        lg: "size-16 text-2xl",
        xl: "size-32 text-5xl",
      },
    },
    defaultVariants: {
      size: "sm",
    },
  }
)

/** Shows `children` until the image at `src` has loaded, and when there is none. */
function Avatar({
  className,
  size = "sm",
  src,
  children,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root> &
  VariantProps<typeof avatarVariants> & {
    src: string | null
  }) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(avatarVariants({ size, className }))}
      {...props}
    >
      {src ? (
        <AvatarPrimitive.Image src={src} alt="" className="size-full object-cover" />
      ) : null}
      <AvatarPrimitive.Fallback>{children}</AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  )
}

export { Avatar, avatarVariants }
