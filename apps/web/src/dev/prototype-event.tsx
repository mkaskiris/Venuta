import { currencies } from '@venuta/core/rules'
import { cn } from 'cn'
import { ArrowLeft, ArrowRight, Eye, ImagePlus } from 'lucide-react'
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from 'react'
import Cropper, { type Area } from 'react-easy-crop'
import { Button } from '#/components/ui/button'
import { Card, CardContent, CardHeader, StubPanel } from '#/components/ui/card'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import { NativeSelect, NativeSelectOption } from '#/components/ui/native-select'
import { PosterHeadline } from '#/components/ui/poster-headline'
import { Textarea } from '#/components/ui/textarea'
import { formatInZone, toInstant, wallClockPattern } from '#/modules/event/wall-clock'
import { m } from '#/paraglide/messages'
import { getLocale } from '#/paraglide/runtime'
import { FullImageCrop } from './full-image-crop'

const layouts = [
  { id: 'guided', label: m.prototype_guided },
  { id: 'single', label: m.prototype_single },
  { id: 'draft', label: m.prototype_draft_first },
] as const

const styles = [
  { id: 'fixed', label: m.prototype_fixed },
  { id: 'photo', label: m.prototype_photo },
  { id: 'move', label: m.prototype_move },
  { id: 'resize', label: m.prototype_resize },
] as const

function Choices<T extends string>({
  title,
  options,
  value,
  select,
}: {
  title: string
  options: readonly { id: T; label: () => string }[]
  value: T
  select: (id: T) => void
}) {
  return (
    <fieldset
      className={cn(
        'grid min-w-0 gap-1 rounded-lg border bg-card p-1',
        options.length === 4 ? 'grid-cols-2' : 'grid-cols-3',
      )}
    >
      <legend className="sr-only">{title}</legend>
      {options.map(({ id, label }) => (
        <Button
          key={id}
          size="sm"
          variant={value === id ? 'default' : 'ghost'}
          aria-pressed={value === id}
          onClick={() => select(id)}
        >
          {label()}
        </Button>
      ))}
    </fieldset>
  )
}

export default function PrototypeEvent() {
  const [layout, setLayout] = useState<(typeof layouts)[number]['id']>('draft')
  const [draftCreated, setDraftCreated] = useState(false)
  const [live, setLive] = useState(false)
  const [onCover, setOnCover] = useState(false)
  const [fields, setFields] = useState(() => new FormData())
  const cover = usePicker()
  const logo = usePicker()
  const profile = usePicker()
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const draftStatus = useRef<HTMLOutputElement>(null)
  const single = layout !== 'guided'
  const draftFirst = layout === 'draft'
  const needsDraft = draftFirst && !draftCreated
  const preview = { fields, cover, logo }
  const openPreview = (
    <Button variant="outline" onClick={() => dialog.current?.showModal()}>
      <Eye />
      {m.prototype_preview()}
    </Button>
  )
  function switchStep(next: boolean) {
    setOnCover(next)
    heading.current?.focus()
    window.scrollTo(0, 0)
  }
  return (
    <main
      className={cn(
        'mx-auto space-y-6 px-4 py-6 sm:px-8',
        !single && !live ? 'max-w-4xl' : 'max-w-7xl',
      )}
    >
      <header className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-2">
            <PosterHeadline size="compact" tabIndex={-1} ref={heading}>
              {m.events_new_title()}
            </PosterHeadline>
            <p className="text-sm text-muted-foreground">{m.prototype_note()}</p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <Label>
              <input
                type="checkbox"
                checked={live}
                onChange={(event) => setLive(event.target.checked)}
              />
              {m.prototype_live_preview()}
            </Label>
            {openPreview}
          </div>
        </div>
        <Choices title={m.prototype_layout()} options={layouts} value={layout} select={setLayout} />
      </header>
      <div className={cn('grid items-start gap-6', live && 'lg:grid-cols-2 lg:gap-10')}>
        <div
          className={cn(
            'grid min-w-0 items-start gap-6',
            single && !live && 'lg:gap-x-10',
            single && !live && (draftFirst ? 'lg:grid-cols-[3fr_2fr]' : 'lg:grid-cols-[2fr_3fr]'),
          )}
        >
          {!single && (
            <h2 className="grid grid-cols-2 text-sm font-bold uppercase tracking-wider">
              {[m.prototype_details(), m.prototype_cover()].map((step, index) => (
                <span
                  key={step}
                  aria-current={index === (onCover ? 1 : 0) ? 'step' : undefined}
                  className="border-b-2 py-2 text-muted-foreground aria-current:border-primary aria-current:text-foreground"
                >
                  {step}
                </span>
              ))}
            </h2>
          )}
          {(single || onCover) && (
            <div className="min-w-0 space-y-4">
              {draftFirst && (
                <output
                  ref={draftStatus}
                  tabIndex={-1}
                  className={cn(
                    'block scroll-mt-4 rounded-lg bg-muted p-3 text-sm font-semibold',
                    live && 'max-lg:scroll-mt-[37svh]',
                  )}
                >
                  {needsDraft ? m.prototype_draft_hint() : m.prototype_draft_created()}
                </output>
              )}
              <fieldset
                disabled={needsDraft}
                inert={needsDraft && (!!cover.file || !!logo.file)}
                className={cn(
                  'grid min-w-0 items-start gap-6 disabled:opacity-50',
                  !single && !live && 'md:grid-cols-[2fr_1fr]',
                )}
              >
                <Picker title={m.prototype_event_cover()} slot="cover" picker={cover} />
                <div className={cn('min-w-0', (single || live) && 'max-w-xs border-t pt-5')}>
                  <Picker title={m.prototype_square()} slot="square" picker={logo} />
                </div>
              </fieldset>
            </div>
          )}
          <div hidden={!single && onCover} className={cn('min-w-0', draftFirst && 'order-first')}>
            {single && <h2 className="mb-4 text-2xl">{m.events_edit_title()}</h2>}
            <Details single={single} update={setFields} next={() => switchStep(true)} />
            {needsDraft && (
              <div className="mt-4 flex justify-end">
                <Button
                  onClick={() => {
                    setDraftCreated(true)
                    draftStatus.current?.focus({ preventScroll: true })
                    draftStatus.current?.scrollIntoView()
                  }}
                >
                  {m.prototype_create_draft()}
                </Button>
              </div>
            )}
          </div>
          {!needsDraft && (single || onCover) && (
            <div className="col-span-full flex flex-wrap items-center justify-end gap-2 border-t pt-4">
              {!single && (
                <div className="mr-auto">
                  <Button variant="outline" onClick={() => switchStep(false)}>
                    <ArrowLeft />
                    {m.prototype_back_details()}
                  </Button>
                </div>
              )}
              {!single && openPreview}
              {!single && !cover.file && !cover.result && !logo.file && !logo.result && (
                <Button variant="ghost" onClick={() => switchStep(false)}>
                  {m.prototype_skip()}
                </Button>
              )}
              <Button
                disabled={!!cover.file || !!logo.file}
                onClick={() => (single ? dialog.current?.showModal() : switchStep(false))}
              >
                {m.prototype_done()}
              </Button>
            </div>
          )}
        </div>
        {live && (
          <aside className="sticky top-0 z-10 order-first min-w-0 overflow-auto overscroll-contain rounded-lg border bg-card p-3 max-lg:max-h-[35svh] lg:top-4 lg:order-last lg:max-h-[calc(100svh-2rem)] lg:p-5">
            <h2 className="mb-3 text-sm font-bold tracking-wider text-muted-foreground uppercase">
              {m.prototype_live_preview()}
            </h2>
            <EventPreview {...preview} live />
          </aside>
        )}
      </div>
      <details className="border-t pt-4">
        <summary className="w-fit cursor-pointer font-semibold">
          {m.prototype_profile_demo()}
        </summary>
        <div className="mt-4 max-w-sm">
          <Picker title={m.prototype_profile_photo()} slot="profile" picker={profile} />
        </div>
      </details>
      <dialog
        ref={dialog}
        aria-label={m.prototype_preview()}
        className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-auto overscroll-contain bg-background text-foreground"
      >
        <div className="mx-auto max-w-6xl px-4 pb-8 sm:px-8">
          <div className="sticky top-0 z-10 mb-6 flex items-center justify-between gap-2 border-b bg-background py-4">
            <Button variant="outline" onClick={() => dialog.current?.close()}>
              <ArrowLeft />
              {m.prototype_back()}
            </Button>
            <p className="text-sm text-muted-foreground">{m.prototype_note()}</p>
          </div>
          <EventPreview {...preview} />
        </div>
      </dialog>
    </main>
  )
}

function Field({ id, label, children }: { id: string; label: string; children?: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children ?? <Input id={id} name={id} />}
    </div>
  )
}

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
const zoneOptions = [...new Set([zone, ...Intl.supportedValuesOf('timeZone')])].map((value) => (
  <NativeSelectOption key={value}>{value}</NativeSelectOption>
))

function Details({
  single,
  update,
  next,
}: {
  single: boolean
  update: (data: FormData) => void
  next: () => void
}) {
  const [online, setOnline] = useState(false)
  return (
    <form
      noValidate
      className="@container space-y-4"
      onChange={(event) => update(new FormData(event.currentTarget))}
      onSubmit={(event) => {
        event.preventDefault()
        if (!single) next()
      }}
    >
      <Field id="title" label={m.events_field_title()}>
        <Input id="title" name="title" />
      </Field>
      <Field id="category" label={m.events_field_category()} />
      <Field id="description" label={m.events_field_description()}>
        <Textarea id="description" name="description" />
      </Field>
      <div className="grid gap-4 border-t pt-4 @2xl:grid-cols-3">
        <Field id="start" label={m.events_field_starts_at()}>
          <Input id="start" name="start" type="datetime-local" />
          <p className="text-sm text-muted-foreground">{m.events_field_times_hint()}</p>
        </Field>
        <Field id="end" label={m.events_field_ends_at()}>
          <Input id="end" name="end" type="datetime-local" />
        </Field>
        <Field id="zone" label={m.events_field_time_zone()}>
          <NativeSelect id="zone" name="zone" defaultValue={zone}>
            {zoneOptions}
          </NativeSelect>
        </Field>
      </div>
      <div className="grid gap-4 border-t pt-4 @lg:grid-cols-[auto_1fr]">
        <Field id="location" label={m.events_field_location()}>
          <NativeSelect
            id="location"
            name="location"
            onChange={(event) => setOnline(event.target.value === 'online')}
          >
            <NativeSelectOption value="in_person">
              {m.events_location_in_person()}
            </NativeSelectOption>
            <NativeSelectOption value="online">{m.events_location_online()}</NativeSelectOption>
          </NativeSelect>
        </Field>
        {online ? (
          <Field id="url" label={m.events_field_url()}>
            <Input id="url" type="url" />
          </Field>
        ) : (
          <div className="space-y-4">
            <Field id="venue" label={m.events_field_venue_name()} />
            <Field id="address" label={m.events_field_address()}>
              <Textarea id="address" name="address" />
            </Field>
          </div>
        )}
      </div>
      <div className="border-t pt-4">
        <Field id="currency" label={m.events_field_currency()}>
          <NativeSelect id="currency" defaultValue="EUR">
            {currencies.map((code) => (
              <NativeSelectOption key={code}>{code}</NativeSelectOption>
            ))}
          </NativeSelect>
        </Field>
      </div>
      <Label>
        <input type="checkbox" />
        {m.events_named_tickets()}
      </Label>
      {!single && (
        <div className="flex justify-end">
          <Button type="submit">
            {m.prototype_next()}
            <ArrowRight />
          </Button>
        </div>
      )}
    </form>
  )
}

const formats = {
  cover: { width: 1920, height: 1080, quality: 0.85 },
  square: { width: 1024, height: 1024, quality: 0.9 },
}

function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) {
      setUrl('')
      return
    }
    const value = URL.createObjectURL(blob)
    setUrl(value)
    return () => URL.revokeObjectURL(value)
  }, [blob])
  return url
}

function usePicker() {
  const [file, setFile] = useState<File | null>(null)
  const [result, setResult] = useState<Blob | null>(null)
  const [selection, setSelection] = useState<Area>()
  const [mode, setMode] = useState<(typeof styles)[number]['id']>('fixed')
  const source = useObjectUrl(file)
  const preview = useObjectUrl(result)
  return {
    file,
    setFile,
    result,
    setResult,
    selection,
    setSelection,
    mode,
    setMode,
    source,
    preview,
  }
}

type PickerState = ReturnType<typeof usePicker>

function PreviewImage({ picker, children }: { picker: PickerState; children: ReactNode }) {
  const crop = picker.file ? picker.selection : undefined
  const src = crop ? picker.source : picker.preview
  return src ? (
    <img
      src={src}
      alt=""
      className="absolute w-full max-w-none"
      style={
        crop && {
          width: `${10000 / crop.width}%`,
          left: `${(-100 * crop.x) / crop.width}%`,
          top: `${(-100 * crop.y) / crop.height}%`,
        }
      }
    />
  ) : (
    children
  )
}

function EventPreview({
  fields,
  cover,
  logo,
  live = false,
}: {
  fields: FormData
  cover: PickerState
  logo: PickerState
  live?: boolean
}) {
  const value = (name: string) => String(fields.get(name) ?? '').trim()
  const timeZone = value('zone') || zone
  const start = value('start')
  const end = value('end')
  const startsAt = toInstant(wallClockPattern.test(start) ? start : '2027-06-18T18:30', timeZone)
  const online = value('location') === 'online'
  const format = online ? m.events_location_online() : m.events_location_in_person()
  const host = m.prototype_sample_org()
  return (
    <article className="@container space-y-6 wrap-anywhere">
      <section
        className={cn(
          'grid items-center gap-5 border-b-2 border-foreground pb-6 @3xl:grid-cols-[3fr_2fr] @3xl:gap-8',
          live && 'max-lg:grid-cols-[2fr_3fr] max-lg:gap-3',
        )}
      >
        <div className="@container relative grid aspect-video w-full min-w-0 overflow-hidden rounded-lg">
          <PreviewImage picker={cover}>
            <StubPanel barcode>
              <p className="my-auto text-center font-display text-[13cqw] uppercase">
                {startsAt.toLocaleDateString(getLocale(), {
                  timeZone,
                  day: 'numeric',
                  month: 'short',
                })}
              </p>
            </StubPanel>
          </PreviewImage>
        </div>
        <div className="min-w-0 space-y-3">
          <p className="flex items-center gap-2 text-xs font-bold tracking-wider uppercase before:h-2 before:w-5 before:shrink-0 before:bg-gold">
            {[value('category'), format].filter(Boolean).join(' · ')}
          </p>
          <h2 className={cn('text-4xl leading-tight @3xl:text-6xl', live && 'max-lg:text-xl')}>
            {value('title') || m.prototype_sample_title()}
          </h2>
          <div className="flex items-center gap-3">
            <div
              className={cn(
                'relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-lg border',
                live && 'max-lg:size-10',
              )}
            >
              <PreviewImage picker={logo}>
                <span className="grid size-full place-items-center bg-black font-display text-xl text-gold">
                  {host
                    .split(' ')
                    .map((word) => word[0])
                    .join('')}
                </span>
              </PreviewImage>
            </div>
            <p className="text-sm font-semibold">
              <span className="block font-normal text-muted-foreground">
                {m.events_public_hosted_by()}
              </span>
              {host}
            </p>
          </div>
        </div>
      </section>
      <div className="grid items-start gap-6 @3xl:grid-cols-[3fr_2fr] @3xl:gap-8">
        <div className="space-y-5">
          <dl className="grid gap-4 border-b pb-5 @xl:grid-cols-2 [&_dt]:text-xs [&_dt]:font-bold [&_dt]:tracking-wider [&_dt]:text-muted-foreground [&_dt]:uppercase">
            <div>
              <dt>{m.events_field_starts_at()}</dt>
              <dd>{formatInZone(startsAt, timeZone)}</dd>
            </div>
            {wallClockPattern.test(end) && (
              <div>
                <dt>{m.events_field_ends_at()}</dt>
                <dd>{formatInZone(toInstant(end, timeZone), timeZone)}</dd>
              </div>
            )}
            <div>
              <dt>{m.events_field_location()}</dt>
              <dd className="whitespace-pre-line">
                {online
                  ? format
                  : [value('venue'), value('address')].filter(Boolean).join('\n') ||
                    m.prototype_sample_venue()}
              </dd>
            </div>
          </dl>
          <section className="space-y-2">
            <h3 className="text-2xl">{m.events_public_about()}</h3>
            <p className="whitespace-pre-line">
              {value('description') || m.prototype_sample_description()}
            </p>
          </section>
        </div>
        <Card>
          <CardHeader>
            <h3 className="text-2xl">{m.events_public_tickets()}</h3>
          </CardHeader>
          <CardContent>
            <div className="grid gap-4">
              <p className="flex justify-between gap-3 border-y py-4 font-semibold">
                <span>{m.prototype_ticket()}</span>
                {m.ticket_types_free()}
              </p>
              <Button disabled>{m.registration_register()}</Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </article>
  )
}

function Picker({
  title,
  slot,
  picker,
}: {
  title: string
  slot: keyof typeof formats | 'profile'
  picker: PickerState
}) {
  const {
    file,
    setFile,
    result,
    setResult,
    selection,
    setSelection,
    mode,
    setMode,
    source,
    preview,
  } = picker
  const round = slot === 'profile'
  const { width, height, quality } = formats[round ? 'square' : slot]
  const input = useRef<HTMLInputElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  function apply() {
    const photo = image.current
    if (!photo || !selection) return
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) {
      setError(true)
      return
    }
    const x = photo.naturalWidth / 100
    const y = photo.naturalHeight / 100
    context.drawImage(
      photo,
      selection.x * x,
      selection.y * y,
      selection.width * x,
      selection.height * y,
      0,
      0,
      width,
      height,
    )
    setBusy(true)
    canvas.toBlob(
      (blob) => {
        setBusy(false)
        if (!blob) {
          setError(true)
          return
        }
        setResult(blob)
        setFile(null)
      },
      'image/webp',
      quality,
    )
  }
  const cropProps = {
    image,
    source,
    round,
    aspect: width / height,
    selection,
    onChange: setSelection,
    onError: () => setError(true),
  }
  return (
    <div className="@container/picker min-w-0 space-y-3">
      <div>
        <h3 className="text-xl">{title}</h3>
        <p className="text-sm text-muted-foreground">
          {slot === 'cover' ? '16:9' : '1:1'} · {width} × {height}
          {slot === 'square' && <> · {m.prototype_demo()}</>}
        </p>
      </div>
      <input
        hidden
        type="file"
        ref={input}
        accept="image/jpeg,image/png,image/webp"
        aria-label={title}
        onChange={(event) => {
          const selected = event.target.files?.[0]
          event.target.value = ''
          if (!selected) return
          setSelection(undefined)
          setError(false)
          setFile(selected)
        }}
      />
      {file ? (
        <>
          <Choices title={m.prototype_style()} options={styles} value={mode} select={setMode} />
          {source &&
            (mode === 'photo' || mode === 'fixed' ? (
              <DragPhoto key={mode} {...cropProps} fixed={mode === 'fixed'} />
            ) : (
              <FullImageCrop {...cropProps} mode={mode} />
            ))}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {m.prototype_error()}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button size="sm" disabled={busy} variant="ghost" onClick={() => setFile(null)}>
              {m.prototype_cancel()}
            </Button>
            <Button size="sm" disabled={busy || !selection} onClick={apply}>
              {m.prototype_apply()}
            </Button>
          </div>
        </>
      ) : result ? (
        <>
          {preview && (
            <img
              src={preview}
              alt={title}
              className={cn('w-full', round ? 'rounded-full' : 'rounded-lg')}
            />
          )}
          <output className="block text-sm tabular-nums">
            {result.type} · {m.prototype_bytes({ bytes: result.size.toLocaleString() })}
          </output>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
              {m.prototype_replace()}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setResult(null)}>
              {m.prototype_remove()}
            </Button>
          </div>
        </>
      ) : (
        <div
          className={cn(
            'grid place-content-center gap-2 border-2 border-dashed bg-muted text-center',
            round ? 'rounded-full' : 'rounded-lg',
          )}
          style={{ aspectRatio: width / height }}
        >
          <Button variant="outline" onClick={() => input.current?.click()}>
            <ImagePlus />
            {m.prototype_choose()}
          </Button>
          <p className="text-xs text-muted-foreground">{m.prototype_choose_hint()}</p>
        </div>
      )}
    </div>
  )
}

function DragPhoto({
  fixed,
  image,
  source,
  round,
  aspect,
  selection,
  onChange,
  onError,
}: Omit<ComponentProps<typeof FullImageCrop>, 'mode'> & { fixed: boolean }) {
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const frameHeight = aspect === 1 ? 80 : 60
  return (
    <>
      <div
        className="relative overflow-hidden rounded-lg bg-muted"
        style={{ aspectRatio: fixed ? (aspect * frameHeight) / 80 : aspect }}
      >
        <Cropper
          style={
            fixed
              ? {
                  containerStyle: { inset: `${(100 - frameHeight) / 2}% 10%`, overflow: 'visible' },
                  cropAreaStyle: { borderColor: 'white' },
                }
              : {}
          }
          image={source}
          cropShape={round ? 'round' : 'rect'}
          aspect={aspect}
          objectFit="cover"
          crop={crop}
          onCropChange={setCrop}
          zoom={zoom}
          onZoomChange={setZoom}
          {...(selection && { initialCroppedAreaPercentages: selection })}
          onCropAreaChange={(area) => onChange(area)}
          setImageRef={(ref) => {
            image.current = ref.current
          }}
          mediaProps={{ onError, alt: '' }}
        />
        {fixed && (
          <div
            className="pointer-events-none absolute inset-0 backdrop-grayscale"
            style={
              round
                ? {
                    maskImage: 'radial-gradient(circle closest-side, transparent 80%, black 80%)',
                  }
                : {
                    maskImage: 'linear-gradient(black, black), linear-gradient(black, black)',
                    maskSize: `100% 100%, 80% ${frameHeight}%`,
                    maskPosition: 'center',
                    maskRepeat: 'no-repeat',
                    maskComposite: 'exclude',
                  }
            }
          />
        )}
      </div>
      <Label>
        {m.prototype_zoom()}
        <input
          className="min-w-0 flex-1 accent-primary"
          type="range"
          min="1"
          max="3"
          step="0.01"
          value={zoom}
          onChange={(event) => setZoom(event.target.valueAsNumber)}
        />
        {zoom.toFixed(2)}×
      </Label>
      <p className="text-sm text-muted-foreground">{m.prototype_crop_hint()}</p>
    </>
  )
}
