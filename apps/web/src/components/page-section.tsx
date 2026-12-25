import type { ReactNode } from 'react'
import { Headline } from '#/components/ui/headline'

/** Every organizer page's content, at the width they share with the app's header. */
export function OrganizerPage({ children }: { children: ReactNode }) {
  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8">{children}</main>
}

/** An organizer page's title, with its main `action` beside it. */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: string
  description?: ReactNode
  action?: ReactNode
}) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="min-w-0 space-y-1 wrap-anywhere">
        <Headline size="compact">{title}</Headline>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  )
}

/** Cards in a wide column with a narrow one beside it, or below it on a phone. */
export function SideColumn({ children, side }: { children: ReactNode; side: ReactNode }) {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="min-w-0 space-y-5">{children}</div>
      <div className="min-w-0 space-y-5">{side}</div>
    </div>
  )
}
