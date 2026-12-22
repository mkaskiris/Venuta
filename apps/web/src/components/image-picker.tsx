import { useMutation } from '@tanstack/react-query'
import { checkImage, imageLimits, imageTypes } from '@venuta/core/rules'
import { type ChangeEvent, type ReactNode, useCallback, useId, useRef, useState } from 'react'
import Cropper, { type Area } from 'react-easy-crop'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { Label } from '#/components/ui/label'
import { businessErrors } from '#/lib/business-errors'
import { errorMessage } from '#/lib/orpc-errors'
import { m } from '#/paraglide/messages'

const ratios = { '1:1': 1, '16:9': 16 / 9 }

interface Slot {
  ratio: keyof typeof ratios
  /** The uploaded image's width in pixels; its height follows from `ratio`. */
  outputWidth: number
  /** WebP quality, from 0 to 1. */
  quality?: number
  /** Masks the crop with a circle. The whole rectangle is still uploaded. */
  round?: boolean
}

/**
 * Fills one image slot: picks a file, crops it and calls `save` with the result, or with null to
 * remove the image. `preview` shows the saved image. `disabled` holds every save while something
 * else is writing. A failed save shows `alert` when given, else the error's message.
 */
export function ImagePicker({
  label,
  preview,
  hasImage,
  disabled = false,
  alert,
  save,
  ...slot
}: Slot & {
  label: string
  preview: ReactNode
  hasImage: boolean
  disabled?: boolean
  alert?: ReactNode
  save: (file: File | null) => Promise<void>
}) {
  const labelId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [picked, setPicked] = useState<HTMLImageElement | null>(null)
  const [refusal, setRefusal] = useState<string | null>(null)
  const removal = useMutation({ mutationFn: () => save(null) })
  const error = refusal ?? (alert ? null : errorMessage(removal.error))

  async function onPick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    // Cleared, so picking the same file again is still a change.
    event.target.value = ''
    if (!file) return
    setRefusal(null)
    removal.reset()
    const checked = await checkImage(file)
    if (!checked.ok) return setRefusal(businessErrors[checked.reason].message)
    const image = new Image()
    image.src = URL.createObjectURL(file)
    try {
      await image.decode()
      setPicked(image)
    } catch {
      // The header is an image's, but the rest is damaged.
      URL.revokeObjectURL(image.src)
      setRefusal(businessErrors.IMAGE_UNSUPPORTED.message)
    }
  }

  function close() {
    if (picked) URL.revokeObjectURL(picked.src)
    setPicked(null)
  }

  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset's legend can't be laid out as a Label.
    <div role="group" aria-labelledby={labelId} className="grid justify-items-start gap-3">
      <span id={labelId} className="text-sm font-semibold">
        {label}
      </span>
      {preview}
      <input
        ref={input}
        type="file"
        accept={imageTypes.join()}
        aria-labelledby={labelId}
        className="hidden"
        onChange={onPick}
      />
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={disabled || removal.isPending}
          onClick={() => input.current?.click()}
        >
          {hasImage ? m.image_replace() : m.image_upload()}
        </Button>
        {hasImage ? (
          <Button
            type="button"
            variant="outline"
            disabled={disabled || removal.isPending}
            onClick={() => {
              setRefusal(null)
              removal.mutate()
            }}
          >
            {removal.isPending ? m.image_removing() : m.image_remove()}
          </Button>
        ) : null}
      </div>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {picked ? (
        <CropDialog
          {...slot}
          image={picked}
          disabled={disabled}
          alert={alert}
          save={save}
          close={close}
        />
      ) : (
        alert
      )}
    </div>
  )
}

/** The frame's share of the crop area's width; the dimmed rest shows what is cut off. */
const frameShare = 0.8
/** How far past "the image just fills the frame" zoom goes. */
const maxZoom = 4

function CropDialog({
  image,
  ratio,
  outputWidth,
  quality = 0.9,
  round = false,
  disabled,
  alert,
  save,
  close,
}: Slot & {
  image: HTMLImageElement
  disabled: boolean
  alert: ReactNode
  save: (file: File) => Promise<void>
  close: () => void
}) {
  const aspect = ratios[ratio]
  const zoomId = useId()
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [area, setArea] = useState<Area | null>(null)
  const [areaWidth, setAreaWidth] = useState(0)
  const measure = useCallback((element: HTMLDivElement) => {
    const observer = new ResizeObserver(() => setAreaWidth(element.clientWidth))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const upload = useMutation({
    mutationFn: async (from: Area) =>
      save(await encode(image, from, outputWidth, Math.round(outputWidth / aspect), quality)),
    onSuccess: close,
  })
  const error = errorMessage(upload.error)
  const frameWidth = areaWidth * frameShare

  return (
    <Dialog open onOpenChange={() => upload.isPending || close()}>
      {/* No opening animation: the cropper measures itself on load and would read the scaled-down size. */}
      <DialogContent style={{ animation: 'none' }}>
        <DialogHeader>
          <DialogTitle>{m.image_crop_title()}</DialogTitle>
          <DialogDescription>{m.image_crop_hint()}</DialogDescription>
        </DialogHeader>
        <div
          ref={measure}
          className="relative mx-auto overflow-hidden bg-black"
          style={{ aspectRatio: aspect, width: `min(100%, ${45 * aspect}dvh)` }}
        >
          {areaWidth ? (
            // The cropper's zoom 1 fills this area; ours fills the smaller frame.
            <Cropper
              image={image.src}
              objectFit="cover"
              cropSize={{ width: frameWidth, height: frameWidth / aspect }}
              cropShape={round ? 'round' : 'rect'}
              showGrid={false}
              crop={crop}
              onCropChange={setCrop}
              zoom={zoom * frameShare}
              minZoom={frameShare}
              maxZoom={maxZoom * frameShare}
              onZoomChange={(next) => setZoom(next / frameShare)}
              onCropAreaChange={(_, pixels) => setArea(pixels)}
              cropperProps={{ role: 'application', 'aria-label': m.image_crop_area() }}
            />
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <Label htmlFor={zoomId}>{m.image_zoom()}</Label>
          <input
            id={zoomId}
            type="range"
            min={1}
            max={maxZoom}
            step={0.01}
            value={zoom}
            aria-valuetext={percent(zoom)}
            onChange={(event) => setZoom(event.target.valueAsNumber)}
            className="min-w-0 flex-1 accent-primary"
          />
          <output htmlFor={zoomId} className="w-12 text-right text-sm tabular-nums">
            {percent(zoom)}
          </output>
        </div>
        {alert ??
          (error ? (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null)}
        <DialogFooter>
          <Button type="button" variant="outline" disabled={upload.isPending} onClick={close}>
            {m.image_crop_cancel()}
          </Button>
          <Button
            type="button"
            disabled={!area || disabled || upload.isPending}
            onClick={() => area && upload.mutate(area)}
          >
            {upload.isPending ? m.image_crop_applying() : m.image_crop_apply()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const percent = (zoom: number) => `${Math.round(zoom * 100)}%`

/**
 * The `from` area of `image` as a `width` × `height` WebP. A browser that can't encode WebP (Safari)
 * gives a PNG instead, or a JPEG when that PNG is over the size limit.
 */
async function encode(
  image: HTMLImageElement,
  from: Area,
  width: number,
  height: number,
  quality: number,
) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No 2D canvas')
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, from.x, from.y, from.width, from.height, 0, 0, width, height)
  const encodeAs = async (type: (typeof imageTypes)[number]) => {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
    if (!blob) throw new Error('The browser could not encode the image')
    return blob
  }
  let blob = await encodeAs('image/webp')
  if (blob.size > imageLimits.bytes) blob = await encodeAs('image/jpeg')
  return new File([blob], 'image', { type: blob.type })
}
