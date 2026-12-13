import type { ReactNode } from 'react'

/** A page's title over a heavy rule, as on a printed programme. */
export function PageHeader({ title, description }: { title: string; description: ReactNode }) {
  return (
    <header className="space-y-2 border-b-2 border-foreground pb-6">
      <h1 className="text-4xl leading-none wrap-anywhere sm:text-5xl">{title}</h1>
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
        <h2 className="text-2xl">{title}</h2>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </header>
      {children}
    </section>
  )
}
