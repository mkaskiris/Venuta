import { answerLimits, type TicketAnswer } from '@venuta/core/rules'
import { Field, TextField } from '#/components/text-field'
import { Label, RequiredMark } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import type { client } from '#/orpc/client'
import { m } from '#/paraglide/messages'

export type AskedQuestion = Awaited<
  ReturnType<typeof client.event.getPublished>
>['event']['questions'][number]

/** What is typed and picked so far for a question; the organizer may change which of them it takes. */
export type AnswerDraft = { text: string; choiceIds: string[] }

/** A ticket's drafts by question id. One for a question since removed stays, and is never sent. */
export type AnswerDrafts = Record<string, AnswerDraft>

const blank: AnswerDraft = { text: '', choiceIds: [] }

/** The choices of `draft` the question still takes. */
function pickedOf({ type, choices }: AskedQuestion, draft: AnswerDraft) {
  const picked = choices.filter(({ id }) => draft.choiceIds.includes(id)).map(({ id }) => id)
  return type === 'pick_one' ? picked.slice(0, 1) : picked
}

/** The answers to send for `questions`, leaving out the blank ones. */
export function toAnswers(questions: AskedQuestion[], drafts: AnswerDrafts): TicketAnswer[] {
  return questions.flatMap((question): TicketAnswer[] => {
    const draft = drafts[question.id] ?? blank
    if (question.type === 'short_text') {
      const text = draft.text.trim()
      return text ? [{ questionId: question.id, text }] : []
    }
    const choiceIds = pickedOf(question, draft)
    return choiceIds.length ? [{ questionId: question.id, choiceIds }] : []
  })
}

/** The text, or the label of each choice picked in the question's order; none when unanswered. */
export function answerTexts({ id, choices }: AskedQuestion, answers: TicketAnswer[]) {
  const answer = answers.find(({ questionId }) => questionId === id)
  if (!answer) return []
  if ('text' in answer) return [answer.text]
  return choices.filter((choice) => answer.choiceIds.includes(choice.id)).map(({ label }) => label)
}

export function toDrafts(answers: TicketAnswer[]): AnswerDrafts {
  return Object.fromEntries(
    answers.map(({ questionId, ...answer }) => [questionId, { ...blank, ...answer }]),
  )
}

/**
 * Asks one question. `id` is the control that takes the focus. `required` says this form needs an
 * answer, as not every edit does, and `missing` that it is blank.
 */
export function AnswerField({
  id,
  question,
  draft = blank,
  required,
  missing,
  pending,
  onChange,
}: {
  id: string
  question: AskedQuestion
  draft: AnswerDraft | undefined
  required: boolean
  missing: boolean
  pending: boolean
  onChange: (draft: AnswerDraft) => void
}) {
  const label = question.required
    ? question.label
    : m.registration_question_optional({ label: question.label })
  const error = missing ? m.registration_answer_missing() : null
  const picked = pickedOf(question, draft)

  if (question.type === 'short_text') {
    return (
      <TextField
        name={id}
        label={label}
        error={error}
        required={required}
        maxLength={answerLimits.text}
        autoComplete="off"
        readOnly={pending}
        value={draft.text}
        onChange={(change) => onChange({ ...draft, text: change.target.value })}
      />
    )
  }

  if (question.type === 'pick_one') {
    return (
      <Field name={id} label={label} error={error} required={required}>
        {(control) => (
          <NativeSelect
            {...control}
            fullWidth
            aria-disabled={pending}
            value={picked[0] ?? ''}
            onChange={(change) => {
              if (pending) return
              const { value } = change.target
              onChange({ ...draft, choiceIds: value ? [value] : [] })
            }}
          >
            <NativeSelectOption value="">{m.registration_answer_choose()}</NativeSelectOption>
            {question.choices.map((choice) => (
              <NativeSelectOption key={choice.id} value={choice.id}>
                {choice.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        )}
      </Field>
    )
  }

  const errorId = `${id}-error`
  return (
    <fieldset className="min-w-0 sm:col-span-2" aria-describedby={error ? errorId : undefined}>
      <legend className="mb-2 text-sm leading-tight font-semibold">
        {label}
        {required ? <RequiredMark spoken /> : null}
      </legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2.5">
        {question.choices.map((choice, index) => (
          <Label key={choice.id}>
            <input
              id={index === 0 ? id : undefined}
              type="checkbox"
              aria-invalid={error ? true : undefined}
              aria-disabled={pending}
              checked={picked.includes(choice.id)}
              onChange={(change) => {
                if (pending) return
                const others = picked.filter((each) => each !== choice.id)
                onChange({
                  ...draft,
                  choiceIds: change.target.checked ? [...others, choice.id] : others,
                })
              }}
            />
            <span className="min-w-0 wrap-anywhere">{choice.label}</span>
          </Label>
        ))}
      </div>
      {error ? (
        <p id={errorId} className="mt-1.5 text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}
