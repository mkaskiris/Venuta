import { Link } from '@tanstack/react-router'
import type { AnswerCounts, Question } from '@venuta/core'
import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { Button } from '#/components/ui/button'
import { sections } from '#/modules/event/event-sections'
import { m } from '#/paraglide/messages'

const shownAtFirst = 5

/**
 * How many active tickets answered `question`, which opens to the count per choice of a pick, with
 * the way to the attendees who haven't. Nothing until the Event has an active ticket.
 */
export function AnswerCount({
  orgSlug,
  slug,
  question: { id, label },
  counts,
}: {
  orgSlug: string
  slug: string
  question: Question
  counts: AnswerCounts | undefined
}) {
  const [open, setOpen] = useState(false)
  const choicesId = useId()
  const counted = counts?.questions.find((each) => each.id === id)
  if (!counts?.active || !counted) return null
  const { active } = counts
  const { answered, choices } = counted
  const missing = active - answered
  const summary = m.questions_answered({ answered, active })
  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {choices.length ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? choicesId : undefined}
            aria-label={m.questions_answered_label({ answered, active, label })}
            onClick={() => setOpen(!open)}
            className="flex min-h-8 items-center gap-1 font-semibold"
          >
            {summary}
            <ChevronDown aria-hidden className={`size-4 ${open ? 'rotate-180' : ''}`} />
          </button>
        ) : (
          <p className="flex min-h-8 items-center font-semibold">{summary}</p>
        )}
        {missing > 0 ? (
          <Link
            to={sections.attendees.to}
            params={{ orgSlug, slug }}
            search={{ unanswered: id }}
            aria-label={m.questions_unanswered_label({ count: missing, label })}
            className="underline"
          >
            {m.questions_unanswered({ count: missing })}
          </Link>
        ) : null}
      </div>
      {open ? (
        <div id={choicesId}>
          <ChoiceCounts choices={choices} />
        </div>
      ) : null}
    </div>
  )
}

function ChoiceCounts({ choices }: Pick<AnswerCounts['questions'][number], 'choices'>) {
  const [all, setAll] = useState(false)
  const more = choices.length - shownAtFirst
  return (
    <>
      <dl className="max-w-sm divide-y">
        {(all ? choices : choices.slice(0, shownAtFirst)).map(({ id, label, count }) => (
          <div key={id} className="flex justify-between gap-4 py-1.5">
            <dt className="min-w-0">{label}</dt>
            <dd className="font-semibold tabular-nums">{count}</dd>
          </div>
        ))}
      </dl>
      {more > 0 ? (
        <div className="mt-1.5">
          <Button variant="outline" size="sm" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? m.questions_choices_fewer() : m.questions_choices_more({ count: more })}
          </Button>
        </div>
      ) : null}
    </>
  )
}
