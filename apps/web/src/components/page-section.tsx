import type { ReactNode } from 'react'

/** Every organizer page's content, at the width they share with the app's header. */
export function OrganizerPage({ children }: { children: ReactNode }) {
  return <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8">{children}</main>
}

/** A page's title, ruled off from the page by a hairline. */
export function PageHeader({ title, description }: { title: string; description: ReactNode }) {
  return (
    <header className="space-y-2 border-b pb-6">
      <h1 className="text-[2.125rem] leading-[1.06] wrap-anywhere sm:text-[2.5rem]">{title}</h1>
      <p className="text-muted-foreground">{description}</p>
    </header>
  )
}

/** One titled part of a page, ruled off from the next by a hairline instead of a card. */
export function PageSection({
  title,
  description,
  children,
}: {
  title: string
  description?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="space-y-5 border-b py-8">
      <header className="space-y-1">
        <h2 className="text-xl">{title}</h2>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </header>
      {children}
    </section>
  )
}
