import { isDefinedError } from '@orpc/client'
import { useForm } from '@tanstack/react-form'
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query'
import type { Question } from '@venuta/core'
import {
  maxTicketsPerOrder,
  type QuestionEdit,
  type QuestionInput,
  type QuestionPreset,
  questionEdit,
  questionLimits,
  questionPresets,
} from '@venuta/core/rules'
import { Plus, X } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { flushSync } from 'react-dom'
import { ConfirmCancel } from '#/components/confirm-cancel'
import { MoveButtons } from '#/components/move-buttons'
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
import { inOrderOf } from '#/lib/in-order-of'
import { errorMessage, isCode } from '#/lib/orpc-errors'
import { DetailsClose } from '#/modules/event/details-close'
import { cacheQuestions, type Event, questionsQuery } from '#/modules/event/event.queries'
import type { EventWriter } from '#/modules/event/event-writer'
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
 * What an Event asks about each ticket. Every Member sees it; owners and admins add, edit, move
 * and remove questions unless `readOnly` says why not.
 */
export function Questions({
  writer,
  reloads,
  readOnly,
}: {
  writer: EventWriter
  reloads: number
  readOnly: string | null
}) {
  const { orgSlug, event } = writer
  const { data: latest } = useSuspenseQuery(questionsQuery(orgSlug, event.shortCode))
  // Keeps the row of the question being edited when a refetch finds it removed: its dialog
  // holds what was typed.
  const [editing, setEditing] = useState<Question | null>(null)
  const removed = editing && !latest.some(({ id }) => id === editing.id)
  const questions = removed ? [...latest, editing] : latest
  const full = latest.length >= questionLimits.perEvent
  const queryClient = useQueryClient()
  const code = event.shortCode
  const reorder = useMutation(
    orpc.event.reorderQuestions.mutationOptions({
      onSuccess: (_, { questionIds }) =>
        cacheQuestions(queryClient, orgSlug, code, (cached) => inOrderOf(questionIds, cached)),
      // Awaited, so the refusal shows together with the current list.
      onError: () =>
        queryClient.invalidateQueries({ queryKey: questionsQuery(orgSlug, code).queryKey }),
    }),
  )
  const reorderError = errorMessage(reorder.error)

  // One already set shows alone too, or nobody could clear it.
  const showsClose =
    event.namedTickets || latest.length > 0 || event.detailsCloseDaysBefore !== null

  return (
    <div className="space-y-6">
      <Card size="compact">
        <CardHeader>
          <CardTitle as="h2">{m.questions_title()}</CardTitle>
          <CardDescription>{readOnly ?? m.questions_description()}</CardDescription>
          {readOnly || full ? null : (
            <CardAction>
              <QuestionDialog
                orgSlug={orgSlug}
                event={event}
                trigger={
                  <Button>
                    <Plus aria-hidden />
                    {m.questions_add()}
                  </Button>
                }
              />
            </CardAction>
          )}
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {readOnly ? null : full ? (
            <p>{m.questions_limit()}</p>
          ) : (
            <ReadyMade orgSlug={orgSlug} event={event} questions={latest} />
          )}
          <p className="text-muted-foreground">
            {latest.length ? requiredCost(latest) : m.questions_none()}
          </p>
          {reorderError ? (
            <Alert variant="destructive">
              <AlertDescription>{reorderError}</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
        {questions.length ? (
          <CardRows>
            {questions.map((question, index) => (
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
                    <div className="flex gap-2">
                      <MoveButtons
                        ids={questions.map(({ id }) => id)}
                        index={index}
                        name={question.label}
                        pending={reorder.isPending}
                        onMove={(questionIds) => reorder.mutate({ orgSlug, code, questionIds })}
                      />
                      <QuestionDialog
                        orgSlug={orgSlug}
                        event={event}
                        question={question}
                        onOpenChange={(open) => setEditing(open ? question : null)}
                        trigger={
                          <Button
                            variant="outline"
                            size="sm"
                            aria-label={m.questions_edit_named({ label: question.label })}
                          >
                            {m.questions_edit()}
                          </Button>
                        }
                      />
                      <RemoveQuestion orgSlug={orgSlug} event={event} question={question} />
                    </div>
                  )}
                </CardRow>
              </li>
            ))}
          </CardRows>
        ) : null}
      </Card>
      {showsClose ? (
        <DetailsClose key={reloads} writer={writer} readOnly={readOnly !== null} />
      ) : null}
    </div>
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

/** Whether a write was refused because the question changed, or was removed, since the page loaded it. */
function isOutdated(error: unknown) {
  return isCode(error, 'QUESTION_CONFLICT') || isCode(error, 'NOT_FOUND')
}

/** Offers the latest question after an outdated write; `onReloaded` gets none when it was removed. */
function OutdatedAlert({
  orgSlug,
  event,
  questionId,
  onReloaded,
}: QuestionsProps & { questionId: string; onReloaded: (latest: Question | undefined) => void }) {
  const queryClient = useQueryClient()
  const reload = useMutation({
    mutationFn: () =>
      queryClient.fetchQuery({ ...questionsQuery(orgSlug, event.shortCode), staleTime: 0 }),
    onSuccess: (questions) => onReloaded(questions.find(({ id }) => id === questionId)),
  })
  return (
    <Alert variant="destructive">
      <AlertDescription>
        <p>{reload.isError ? m.auth_something_wrong() : m.questions_conflict()}</p>
        <Button variant="outline" pending={reload.isPending} onClick={() => reload.mutate()}>
          {m.events_reload()}
        </Button>
      </AlertDescription>
    </Alert>
  )
}

/** Adds a question of the organizer's own, or edits `question`, in a dialog. */
function QuestionDialog({
  orgSlug,
  event,
  question,
  trigger,
  onOpenChange,
}: QuestionsProps & {
  question?: Question
  trigger: ReactNode
  onOpenChange?: (open: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const show = (next: boolean) => {
    setOpen(next)
    onOpenChange?.(next)
  }
  // The copy the form edits. A background refetch mustn't replace what is being typed.
  const [loaded, setLoaded] = useState(question)
  const queryClient = useQueryClient()
  const code = event.shortCode
  const refetch = () =>
    queryClient.invalidateQueries({ queryKey: questionsQuery(orgSlug, code).queryKey })
  const add = useMutation(
    orpc.event.addQuestion.mutationOptions({
      onSuccess: (added) => {
        cacheQuestions(queryClient, orgSlug, code, (cached) => withAdded(cached, added))
        show(false)
      },
    }),
  )
  const update = useMutation(
    orpc.event.updateQuestion.mutationOptions({
      onSuccess: (saved) => {
        cacheQuestions(queryClient, orgSlug, code, (cached) =>
          cached.map((each) => (each.id === saved.id ? saved : each)),
        )
        show(false)
      },
    }),
  )
  const save = loaded ? update : add
  const outdated = loaded && isOutdated(update.error)

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (save.isPending) return
        save.reset()
        setLoaded(question)
        show(next)
        // More tickets may have answered since the list was read, which fixes the type.
        if (next && question) void refetch()
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        className="max-h-[95dvh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">
            {loaded ? m.questions_edit_named({ label: loaded.label }) : m.questions_add_title()}
          </DialogTitle>
        </DialogHeader>
        <QuestionForm
          key={loaded?.version}
          question={loaded}
          answered={Boolean(question?.answeredCount)}
          pending={save.isPending}
          error={outdated ? null : errorMessage(save.error)}
          onSave={(edit, putBack) => {
            if (!loaded) return add.mutate({ orgSlug, code, question: withoutIds(edit) })
            const { id: questionId, version } = loaded
            update.mutate(
              { orgSlug, code, questionId, version, question: edit },
              {
                onError: (error) => {
                  if (!isDefinedError(error)) return
                  if (error.code === 'QUESTION_CHOICE_PICKED') putBack(error.data.choiceId)
                  if (error.code === 'QUESTION_ANSWERED') void refetch()
                },
              },
            )
          }}
        />
        {outdated ? (
          <OutdatedAlert
            orgSlug={orgSlug}
            event={event}
            questionId={loaded.id}
            onReloaded={(latest) => {
              update.reset()
              if (!latest) return show(false)
              setLoaded(latest)
            }}
          />
        ) : null}
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="ghost" pending={save.isPending}>
              {m.dialog_close()}
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** A choice as typed; without an `id` it is new. */
type TypedChoice = { id?: string; label: string }

interface QuestionValues {
  label: string
  type: QuestionType
  required: boolean
  choices: TypedChoice[]
}

/** The server's input; a choice left blank isn't one. */
function toEdit({ choices, type, ...asked }: QuestionValues): QuestionEdit {
  if (type === 'short_text') return { ...asked, type }
  return { ...asked, type, choices: choices.filter(({ label }) => label.trim()) }
}

/** `question` as a new one's input. */
function withoutIds(question: QuestionEdit): QuestionInput {
  if (question.type === 'short_text') return question
  return { ...question, choices: question.choices.map(({ label }) => label) }
}

/** `typed` with the stored choice `id` as it was, at its place unless it is there, blank. */
function withStored(typed: TypedChoice[], stored: Question['choices'], id: string) {
  const at = stored.findIndex((choice) => choice.id === id)
  const choice = stored[at]
  if (!choice) return typed
  if (typed.some((each) => each.id === id))
    return typed.map((each) => (each.id === id ? choice : each))
  return [...typed.slice(0, at), choice, ...typed.slice(at)]
}

const fieldAtPath = { label: 'label', choices: 'choices' } as const

const invalidMessage = {
  label: m.questions_label_invalid,
  choices: m.questions_choices_invalid,
}

function QuestionForm({
  question,
  answered,
  pending,
  error,
  onSave,
}: {
  /** The question to edit; undefined adds one. */
  question: Question | undefined
  /** A ticket has answered it, so its type is fixed, even when another was picked before that. */
  answered: boolean
  pending: boolean
  error: string | null
  /** `putBack` restores a stored choice that can't be removed. */
  onSave: (edit: QuestionEdit, putBack: (choiceId: string) => void) => void
}) {
  const stored = question?.choices ?? []
  const defaultValues: QuestionValues = {
    label: question?.label ?? '',
    type: question?.type ?? 'short_text',
    required: Boolean(question?.requiredSince),
    choices: stored.length ? stored : [{ label: '' }, { label: '' }],
  }
  const fixedType = answered ? question?.type : undefined
  const editOf = (value: QuestionValues) => toEdit({ ...value, type: fixedType ?? value.type })
  const form = useForm({
    defaultValues,
    validators: {
      onSubmit: ({ value }) => {
        const result = questionEdit.safeParse(editOf(value))
        if (result.success) return undefined
        return { fields: issuesByField(result.error.issues, fieldAtPath, invalidMessage).fields }
      },
    },
    onSubmit: ({ value, formApi }) =>
      onSave(editOf(value), (choiceId) =>
        formApi.setFieldValue('choices', (typed) => withStored(typed, stored, choiceId)),
      ),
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
          <Field
            {...fieldProps(field)}
            label={m.questions_field_type()}
            hint={fixedType ? m.questions_type_fixed() : undefined}
          >
            {(control) => (
              <NativeSelect
                {...control}
                onBlur={field.handleBlur}
                value={fixedType ?? field.state.value}
                // `disabled` would drop the focus when an answer arrives.
                aria-disabled={Boolean(fixedType)}
                onChange={(e) => {
                  if (!fixedType) field.handleChange(e.target.value as QuestionType)
                }}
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
      <form.Subscribe selector={(state) => fixedType ?? state.values.type}>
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
  choices: TypedChoice[]
  onChange: (choices: TypedChoice[]) => void
}) {
  const inputId = (index: number) => `${name}-${index}`
  const errorId = `${name}-error`
  return (
    <fieldset className="min-w-0 space-y-2" aria-describedby={error ? errorId : undefined}>
      <legend className="mb-1.5 text-sm leading-tight font-semibold">
        {m.questions_field_choices()}
      </legend>
      {choices.map((choice, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a new choice has no id, and the form holds its text.
        <div key={index} className="flex items-center gap-2">
          <Input
            id={inputId(index)}
            aria-label={m.questions_field_choice({ number: index + 1 })}
            aria-invalid={error ? true : undefined}
            maxLength={questionLimits.choice}
            value={choice.label}
            onChange={(e) =>
              onChange(
                choices.map((each, at) =>
                  at === index ? { ...each, label: e.target.value } : each,
                ),
              )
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
            flushSync(() => onChange([...choices, { label: '' }]))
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
        isOutdated(remove.error) ? (
          <OutdatedAlert
            orgSlug={orgSlug}
            event={event}
            questionId={question.id}
            onReloaded={(latest) => {
              if (latest) setLoaded(latest)
              remove.reset()
            }}
          />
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
