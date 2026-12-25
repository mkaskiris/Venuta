import type { ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '#/components/ui/card'

/** One titled group of an Event's details, in its form and read-only. */
export function EventCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{title}</CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  )
}
