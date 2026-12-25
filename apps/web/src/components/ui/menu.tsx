import * as React from "react"
import { cn } from "cn"
import { Ellipsis } from "lucide-react"
import { DropdownMenu as MenuPrimitive } from "radix-ui"

import { Button } from "#/components/ui/button"

type Action = () => void
const ChooseContext = React.createContext<(action: Action) => void>(() => {})

/** The rare and destructive actions on one thing, behind a "⋯" button. Don't render it empty. */
function Menu({
  label,
  pendingLabel,
  children,
}: {
  /** Names what the actions act on, for screen readers. */
  label: string
  /** Takes the place of the "⋯" while an action from the menu runs. */
  pendingLabel?: string | false
  children: React.ReactNode
}) {
  const chosen = React.useRef<Action | null>(null)
  return (
    <MenuPrimitive.Root>
      <MenuPrimitive.Trigger asChild>
        <Button
          variant="ghost"
          size={pendingLabel ? "default" : "icon"}
          aria-label={pendingLabel || label}
        >
          {pendingLabel || <Ellipsis aria-hidden />}
        </Button>
      </MenuPrimitive.Trigger>
      <MenuPrimitive.Portal>
        <MenuPrimitive.Content
          data-slot="menu"
          align="end"
          sideOffset={6}
          collisionPadding={16}
          className="z-50 min-w-45 rounded-lg border bg-popover p-1.5 text-popover-foreground shadow-lg outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 motion-reduce:animate-none!"
          // The action runs once the focus is on its way back to the button, so that a dialog it
          // opens returns the focus there too.
          onCloseAutoFocus={() => {
            chosen.current?.()
            chosen.current = null
          }}
        >
          <ChooseContext value={(action) => (chosen.current = action)}>{children}</ChooseContext>
        </MenuPrimitive.Content>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  )
}

const itemVariants = {
  default: "data-highlighted:bg-accent data-highlighted:text-accent-foreground",
  destructive: "text-destructive data-highlighted:bg-muted",
}

function MenuItem({
  variant = "default",
  onSelect,
  ...props
}: Pick<React.ComponentProps<typeof MenuPrimitive.Item>, "children" | "disabled"> & {
  variant?: keyof typeof itemVariants
  /** Runs after the menu has closed. */
  onSelect: Action
}) {
  const choose = React.use(ChooseContext)
  return (
    <MenuPrimitive.Item
      data-slot="menu-item"
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-md px-3 text-sm font-semibold whitespace-nowrap select-none focus-visible:-outline-offset-2 data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0",
        itemVariants[variant]
      )}
      onSelect={() => choose(onSelect)}
      {...props}
    />
  )
}

export { Menu, MenuItem }
