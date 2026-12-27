import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import type { ShownPromoCode } from '@venuta/core'
import { promoCodeText } from '@venuta/core/rules'
import { useId, useState } from 'react'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { errorMessage } from '#/lib/orpc-errors'
import { publishedEventQuery } from '#/modules/event/event.queries'
import { discountText } from '#/modules/event/price'
import { promoCodeProblem, workingCodeOf } from '#/modules/event/shown-promo-code'
import type { PublishedEventPage, TicketOrder } from '#/modules/event/ticket-order'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'

type PublicEvent = PublishedEventPage['event']

type PromoCodeChange = ReturnType<typeof usePromoCode>

/**
 * Applies a typed promo code and removes it again, through the page's URL. `onRepriced` runs once
 * the control that was pressed is gone.
 */
export function usePromoCode(
  event: PublicEvent,
  { onChange, onRepriced }: { onChange: () => void; onRepriced: () => void },
) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const formId = useId()
  const [announcement, setAnnouncement] = useState('')

  function show(code: string | undefined) {
    onChange()
    return navigate({
      to: '/events/$slug',
      params: { slug: event.slug },
      search: { code },
      replace: true,
      resetScroll: false,
    })
  }

  const apply = useMutation({
    mutationFn: async (typed: string) => {
      const refused = { problem: m.registration_promo_code_invalid(), added: null }
      const code = promoCodeText.safeParse(typed)
      if (!code.success) return refused
      const { event: after } = await queryClient.fetchQuery({
        ...publishedEventQuery(event.shortCode, code.data),
        staleTime: 0,
      })
      const found = after.promoCode
      if (!found) return refused
      if (!workingCodeOf(found)) {
        return { ...refused, problem: promoCodeProblem(found, event.timeZone) ?? refused.problem }
      }
      await show(code.data)
      return { problem: null, added: found }
    },
    onSuccess: ({ added }) => {
      if (added?.state === 'working') {
        setAnnouncement(m.registration_promo_code_applied(added))
        onRepriced()
      } else if (added?.state === 'without_discount') {
        setAnnouncement(m.registration_promo_code_added(added))
      }
    },
  })
  const remove = useMutation({
    mutationFn: (_code: string) => show(undefined),
    onSuccess: (_, code) => {
      apply.reset()
      setAnnouncement(m.registration_promo_code_removed({ code }))
      onRepriced()
    },
  })

  return {
    formId,
    /** For screen readers. */
    announcement,
    pending: apply.isPending || remove.isPending,
    apply: (typed: string) => {
      setAnnouncement('')
      apply.mutate(typed)
    },
    applying: apply.isPending,
    problem: errorMessage(apply.error) ?? apply.data?.problem ?? null,
    /** The code just typed that lowers no price. */
    addedCode: apply.data?.added?.state === 'without_discount' ? apply.data.added.code : null,
    typeAgain: apply.reset,
    remove: remove.mutate,
    removing: remove.isPending,
  }
}

/** What the page's promo code gives, with a way to remove it, or why it gives nothing. */
export function PromoCodeLine({
  event: { promoCode, currency, timeZone },
  order: { canChoose, error },
  change,
  pending,
}: {
  event: PublicEvent
  order: Pick<TicketOrder, 'canChoose' | 'error'>
  change: PromoCodeChange
  pending: boolean
}) {
  if (!promoCode) return null
  if (promoCode.state !== 'working') {
    const problem = promoCodeProblem(promoCode, timeZone)
    // An unpaid Checkout keeps its code, and can itself be what used it up. A refused Order says it below.
    if (problem === null || !canChoose || problem === error) return null
    return (
      <p className="mx-6 mb-4 rounded-md bg-warning/14 px-3.5 py-2.5 text-sm wrap-anywhere">
        {problem}
      </p>
    )
  }
  const { code } = promoCode
  return (
    <div className="mx-6 mb-4 flex items-center gap-2 rounded-md bg-success/14 py-1 pl-3.5 text-sm">
      <p className="min-w-0 flex-1 py-1.5 wrap-anywhere">
        <span className="font-bold tracking-wide">{code}</span> · {given(promoCode, currency)}
      </p>
      <Button
        type="button"
        variant="link"
        size="sm"
        aria-label={m.registration_promo_code_remove_label({ code })}
        pending={pending}
        working={change.removing}
        onClick={() => change.remove(code)}
      >
        {m.registration_promo_code_remove()}
      </Button>
    </div>
  )
}

function given(
  { discount: off, ticketTypes: names }: Extract<ShownPromoCode, { state: 'working' }>,
  currency: PublicEvent['currency'],
) {
  const discount = discountText(off, currency)
  const ticketTypes = names.length ? new Intl.ListFormat(getLocale()).format(names) : null
  if (discount === null) {
    return ticketTypes === null
      ? m.registration_promo_code_free()
      : m.registration_promo_code_free_only({ ticketTypes })
  }
  return ticketTypes === null
    ? m.promo_codes_off_each({ discount })
    : m.registration_promo_code_off_only({ discount, ticketTypes })
}

/**
 * The form that `PromoCodeBox`'s field and button belong to. Rendered outside the Order's form,
 * where the box is, so Enter in the field applies the code and never sends the Order.
 */
export function PromoCodeForm({
  change: { formId, apply },
  pending,
}: {
  change: PromoCodeChange
  pending: boolean
}) {
  return (
    <form
      id={formId}
      noValidate
      onSubmit={(submit) => {
        submit.preventDefault()
        if (!pending) apply(String(new FormData(submit.currentTarget).get('promoCode') ?? ''))
      }}
    />
  )
}

export function PromoCodeBox({ change, pending }: { change: PromoCodeChange; pending: boolean }) {
  const { formId, problem, addedCode, applying, typeAgain } = change
  const fieldId = useId()
  const problemId = useId()
  const [open, setOpen] = useState(false)
  if (!open) {
    return (
      <div className="border-b px-2 py-2">
        <Button type="button" variant="link" pending={pending} onClick={() => setOpen(true)}>
          {m.registration_promo_code_ask()}
        </Button>
      </div>
    )
  }
  return (
    <div className="space-y-2 border-b px-6 py-4 text-sm">
      <label htmlFor={fieldId} className="sr-only">
        {m.registration_promo_code_field()}
      </label>
      <div className="flex items-center gap-3">
        <Input
          id={fieldId}
          form={formId}
          name="promoCode"
          // The button that opened it is gone, and its focus with it.
          ref={focusOnMount}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="go"
          readOnly={applying}
          aria-invalid={problem !== null || undefined}
          aria-describedby={problem === null ? undefined : problemId}
          onChange={typeAgain}
        />
        <div className="shrink-0">
          <Button
            type="submit"
            form={formId}
            variant="outline"
            pending={pending}
            working={applying}
          >
            {m.registration_promo_code_apply()}
          </Button>
        </div>
      </div>
      {problem === null ? null : (
        <p id={problemId} role="alert" className="text-destructive wrap-anywhere">
          {problem}
        </p>
      )}
      {addedCode === null ? null : (
        <p className="wrap-anywhere">{m.registration_promo_code_added({ code: addedCode })}</p>
      )}
    </div>
  )
}

const focusOnMount = (field: HTMLInputElement | null) => field?.focus()
