import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import type { Question } from '@venuta/core'
import {
  maxTicketsPerOrder,
  type QuestionInput,
  type QuestionPreset,
  questionInput,
  questionLimits,
  questionPresets,
} from '@venuta/core/rules'
import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { flushSync } from 'react-dom'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { Field, TextField } from '#/components/text-field'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardRow,
  CardRows,
  CardTitle,
} from '#/components/ui/card'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { fieldProps, textFieldProps } from '#/lib/form-field'
import { issuesByField } from '#/lib/form-issues'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { cacheQuestions, type Event, questionsQuery } from '#/modules/event/event.queries'
import { orpc } from '#/orpc/client'
import { m } from '#/paraglide/messages'

interface QuestionsProps {
  orgSlug: string
  event: Event
}

type QuestionType = Question['type']

const typeNames: Record<QuestionType, () => string> = {
  short_text: m.questions_type_short_text,
  pick_one: m.questions_type_pick_one,
  pick_several: m.questions_type_pick_several,
}

const presetNames: Record<QuestionPreset, () => string> = {
  company: m.questions_preset_company,
  job_title: m.questions_preset_job_title,
  dietary: m.questions_preset_dietary,
  accessibility: m.questions_preset_accessibility,
}

/**
 * What an Event asks about each ticket. Every Member sees it; owners and admins add and remove
 * questions unless `readOnly` says why not.
 */
export function Questions({
  orgSlug,
  event,
  readOnly,
}: QuestionsProps & { readOnly: string | null }) {
  const { data: questions } = useSuspenseQuery(questionsQuery(orgSlug, event.shortCode))
  const full = questions.length >= questionLimits.perEvent

  return (
    <Card size="compact">
      <CardHeader>
        <CardTitle as="h2">{m.questions_title()}</CardTitle>
        <CardDescription>{readOnly ?? m.questions_description()}</CardDescription>
        {readOnly || full ? null : (
          <CardAction>
            <AddQuestion orgSlug={orgSlug} event={event} />
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {readOnly ? null : full ? (
          <p>{m.questions_limit()}</p>
        ) : (
          <ReadyMade orgSlug={orgSlug} event={event} questions={questions} />
        )}
        <p className="text-muted-foreground">
          {questions.length ? requiredCost(questions) : m.questions_none()}
        </p>
      </CardContent>
      {questions.length ? (
        <CardRows>
          {questions.map((question) => (
            <li key={question.id}>
              <CardRow className="flex-wrap">
                <div className="min-w-0 flex-1 basis-60 text-sm wrap-anywhere">
                  <p className="font-semibold">{question.label}</p>
                  <p className="text-muted-foreground">
                    {typeNames[question.type]()} ·{' '}
                    {question.requiredSince ? m.questions_required() : m.questions_optional()}
                  </p>
                  {question.choices.length ? (
                    <p className="mt-1 max-w-[60ch]">
                      {question.choices.map(({ label }) => label).join(' · ')}
                    </p>
                  ) : null}
                </div>
                {readOnly ? null : (
                  <RemoveQuestion orgSlug={orgSlug} event={event} question={question} />
                )}
              </CardRow>
            </li>
          ))}
        </CardRows>
      ) : null}
    </Card>
  )
}

function requiredCost(questions: Question[]) {
  const count = questions.filter(({ requiredSince }) => requiredSince).length
  if (!count) return m.questions_required_none()
  return m.questions_required_cost({
    count,
    tickets: maxTicketsPerOrder,
    fields: count * maxTicketsPerOrder,
  })
}

/** `added` last, once: a refetch may have brought it already. */
function withAdded(questions: Question[], added: Question) {
  return [...questions.filter(({ id }) => id !== added.id), added]
}

/** Adds a ready-made question in one click; offers those the Event doesn't have. */
function ReadyMade({ orgSlug, event, questions }: QuestionsProps & { questions: Question[] }) {
  const queryClient = useQueryClient()
  const code = event.shortCode
  const add = useMutation(
    orpc.event.addPresetQuestion.mutationOptions({
      onSuccess: (added) =>
        cacheQuestions(queryClient, orgSlug, code, (cached) => withAdded(cached, added)),
      // Awaited, so the refusal shows together with the current list.
      onError: () =>
        queryClient.invalidateQueries({ queryKey: questionsQuery(orgSlug, code).queryKey }),
    }),
  )
  const offered = questionPresets.filter((preset) => questions.every((q) => q.preset !== preset))
  const error = errorMessage(add.error)
  return (
    <>
      {offered.length ? (
        <fieldset className="min-w-0">
          <legend className="mb-2 font-semibold">{m.questions_ready_made()}</legend>
          <div className="flex flex-wrap gap-2">
            {offered.map((preset) => (
              <Button
                key={preset}
                variant="outline"
                pending={add.isPending}
                onClick={() => add.mutate({ orgSlug, code, preset })}
              >
                <Plus aria-hidden />
                {presetNames[preset]()}
              </Button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
    </>
  )
}

/** Adds a question of the organizer's own, in a dialog. */
function AddQuestion({ orgSlug, event }: QuestionsProps) {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()
  const code = event.shortCode
  const add = useMutation(
    orpc.event.addQuestion.mutationOptions({
      onSuccess: (added) => {
        cacheQuestions(queryClient, orgSlug, code, (cached) => withAdded(cached, added))
        setOpen(false)
      },
    }),
  )

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (add.isPending) return
        add.reset()
        setOpen(next)
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus aria-hidden />
          {m.questions_add()}
        </Button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="max-h-[95dvh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>{m.questions_add_title()}</DialogTitle>
        </DialogHeader>
        <QuestionForm
          pending={add.isPending}
          error={errorMessage(add.error)}
          onSave={(question) => add.mutate({ orgSlug, code, question })}
        />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" pending={add.isPending}>
              {m.dialog_close()}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

interface QuestionValues {
  label: string
  type: QuestionType
  required: boolean
  choices: string[]
}

const newQuestion: QuestionValues = {
  label: '',
  type: 'short_text',
  required: false,
  choices: ['', ''],
}

/** The server's input; a choice left blank isn't one. */
function toInput({ choices, type, ...asked }: QuestionValues): QuestionInput {
  if (type === 'short_text') return { ...asked, type }
  return { ...asked, type, choices: choices.filter((choice) => choice.trim()) }
}

const fieldAtPath = { label: 'label', choices: 'choices' } as const

const invalidMessage = {
  label: m.questions_label_invalid,
  choices: m.questions_choices_invalid,
}

function QuestionForm({
  pending,
  error,
  onSave,
}: {
  pending: boolean
  error: string | null
  onSave: (input: QuestionInput) => void
}) {
  const form = useForm({
    defaultValues: newQuestion,
    validators: {
      onSubmit: ({ value }) => {
        const result = questionInput.safeParse(toInput(value))
        if (result.success) return undefined
        return { fields: issuesByField(result.error.issues, fieldAtPath, invalidMessage).fields }
      },
    },
    onSubmit: ({ value }) => onSave(toInput(value)),
  })

  return (
    <form
      method="post"
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        void form.handleSubmit()
      }}
    >
      <form.Field name="label">
        {(field) => (
          <TextField
            {...textFieldProps(field)}
            label={m.questions_field_label()}
            maxLength={questionLimits.label}
            required
          />
        )}
      </form.Field>
      <form.Field name="type">
        {(field) => (
          <Field {...fieldProps(field)} label={m.questions_field_type()}>
            {(control) => (
              <NativeSelect
                {...control}
                onBlur={field.handleBlur}
                value={field.state.value}
                onChange={(e) => field.handleChange(e.target.value as QuestionType)}
              >
                {Object.entries(typeNames).map(([type, name]) => (
                  <NativeSelectOption key={type} value={type}>
                    {name()}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
            )}
          </Field>
        )}
      </form.Field>
      <form.Subscribe selector={(state) => state.values.type}>
        {(type) =>
          type === 'short_text' ? null : (
            <form.Field name="choices">
              {(field) => (
                <Choices
                  {...fieldProps(field)}
                  choices={field.state.value}
                  onChange={field.handleChange}
                />
              )}
            </form.Field>
          )
        }
      </form.Subscribe>
      <form.Field name="required">
        {(field) => (
          <Label>
            <input
              type="checkbox"
              checked={field.state.value}
              onChange={(e) => field.handleChange(e.target.checked)}
            />
            {m.questions_field_required()}
          </Label>
        )}
      </form.Field>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      <Button type="submit" pending={pending}>
        {pending ? m.events_saving() : m.questions_save()}
      </Button>
    </form>
  )
}

function Choices({
  name,
  error,
  choices,
  onChange,
}: {
  name: string
  error: string | null
  choices: string[]
  onChange: (choices: string[]) => void
}) {
  const inputId = (index: number) => `${name}-${index}`
  const errorId = `${name}-error`
  return (
    <fieldset className="min-w-0 space-y-2" aria-describedby={error ? errorId : undefined}>
      <legend className="mb-1.5 text-sm leading-tight font-semibold">
        {m.questions_field_choices()}
      </legend>
      {choices.map((choice, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a choice is only its text, held by the form.
        <div key={index} className="flex items-center gap-2">
          <Input
            id={inputId(index)}
            aria-label={m.questions_field_choice({ number: index + 1 })}
            aria-invalid={error ? true : undefined}
            maxLength={questionLimits.choice}
            value={choice}
            onChange={(e) =>
              onChange(choices.map((each, at) => (at === index ? e.target.value : each)))
            }
          />
          {choices.length > questionLimits.minChoices ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={m.questions_choice_remove({ number: index + 1 })}
              onClick={() => onChange(choices.filter((_, at) => at !== index))}
            >
              <X aria-hidden />
            </Button>
          ) : null}
        </div>
      ))}
      {choices.length < questionLimits.maxChoices ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            // The new input exists only once the form has it.
            flushSync(() => onChange([...choices, '']))
            document.getElementById(inputId(choices.length))?.focus()
          }}
        >
          <Plus aria-hidden />
          {m.questions_choice_add()}
        </Button>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  )
}

/** Removes a question and its answers once the organizer confirms. */
function RemoveQuestion({ orgSlug, event, question }: QuestionsProps & { question: Question }) {
  const queryClient = useQueryClient()
  const code = event.shortCode
  // The copy the person confirms. A background refetch mustn't have them remove a newer one unseen.
  const [loaded, setLoaded] = useState(question)
  const query = questionsQuery(orgSlug, code)
  const remove = useMutation(orpc.event.removeQuestion.mutationOptions())
  const outdated = isCode(remove.error, 'QUESTION_CONFLICT') || isCode(remove.error, 'NOT_FOUND')
  const reload = useMutation({
    mutationFn: () => queryClient.fetchQuery({ ...query, staleTime: 0 }),
    onSuccess: (questions) => {
      const latest = questions.find(({ id }) => id === question.id)
      if (latest) setLoaded(latest)
      remove.reset()
    },
  })

  return (
    <ConfirmCancel
      trigger={
        <Button
          variant="outline"
          size="sm"
          aria-label={m.questions_remove_named({ label: question.label })}
          onClick={() => {
            setLoaded(question)
            // More tickets may have answered since the list was read.
            void queryClient.invalidateQueries({ queryKey: query.queryKey })
          }}
        >
          {m.questions_remove()}
        </Button>
      }
      title={m.questions_remove_title({ label: loaded.label })}
      description={[
        question.answeredCount
          ? m.questions_remove_answered({ count: question.answeredCount })
          : m.questions_remove_unanswered(),
        m.questions_remove_final(),
      ]}
      keepLabel={m.questions_remove_keep()}
      confirmLabel={m.questions_remove()}
      pendingLabel={m.questions_removing()}
      mutation={remove}
      alert={
        outdated ? (
          <Alert variant="destructive">
            <AlertDescription>
              <p>{reload.isError ? m.auth_something_wrong() : m.questions_conflict()}</p>
              <Button variant="outline" pending={reload.isPending} onClick={() => reload.mutate()}>
                {m.events_reload()}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null
      }
      onConfirm={(close) =>
        remove.mutate(
          { orgSlug, code, questionId: question.id, version: loaded.version },
          {
            onSuccess: () => {
              cacheQuestions(queryClient, orgSlug, code, (cached) =>
                cached.filter((each) => each.id !== question.id),
              )
              close()
            },
          },
        )
      }
    />
  )
}
