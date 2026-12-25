import { useMutation } from '@tanstack/react-query'
import { checkImage, imageLimits, imageTypes } from '@venuta/core/rules'
import { type ChangeEvent, type ReactNode, useCallback, useId, useRef, useState } from 'react'
import Cropper, { type Area, type Point, type Size } from 'react-easy-crop'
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
  /** Lets the image zoom out until all of it fits, a blurred copy filling the gaps. One with transparent parts stays transparent instead. */
  blurredEdges?: boolean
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
/** Shows black and white logos alike, behind a transparent image. Saved only in a JPEG, which has no transparency. */
export const lightGrey = '#d4d4d4'

/** What fills the frame around an image that doesn't cover it; a `cropped` one always does. */
type Edges = 'cropped' | 'blurred' | 'transparent'

const fitHints = {
  blurred: m.image_crop_fit_hint,
  transparent: m.image_crop_fit_transparent_hint,
}

function CropDialog({
  image,
  ratio,
  outputWidth,
  quality = 0.9,
  round = false,
  blurredEdges = false,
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
  const imageAspect = image.naturalWidth / image.naturalHeight
  const minZoom = blurredEdges ? Math.min(imageAspect / aspect, aspect / imageAspect) : 1
  const height = Math.round(outputWidth / aspect)
  const [edges] = useState<Edges>(() => {
    if (!blurredEdges) return 'cropped'
    return hasTransparency(image, outputWidth, height) ? 'transparent' : 'blurred'
  })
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
  const drawBackdrop = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      const context = canvas?.getContext('2d')
      if (context) drawBlurred(context, image)
    },
    [image],
  )
  const upload = useMutation({
    mutationFn: async (from: Area) =>
      save(await encode(image, from, outputWidth, height, quality, edges)),
    onSuccess: close,
  })
  const error = errorMessage(upload.error)
  const frame = { width: areaWidth * frameShare, height: (areaWidth * frameShare) / aspect }

  return (
    <Dialog open onOpenChange={() => upload.isPending || close()}>
      {/* No opening animation: the cropper measures itself on load and would read the scaled-down size. */}
      <DialogContent style={{ animation: 'none' }}>
        <DialogHeader>
          <DialogTitle>{m.image_crop_title()}</DialogTitle>
          <DialogDescription>
            {m.image_crop_hint()} {edges === 'cropped' ? null : fitHints[edges]()}
          </DialogDescription>
        </DialogHeader>
        <div
          ref={measure}
          className="relative mx-auto overflow-hidden"
          style={{
            aspectRatio: aspect,
            width: `min(100%, ${45 * aspect}dvh)`,
            background: edges === 'transparent' ? lightGrey : 'black',
          }}
        >
          {edges === 'blurred' ? (
            <canvas
              className="absolute top-1/2 left-1/2 -translate-1/2"
              style={{ width: `${frameShare * 100}%` }}
              width={outputWidth}
              height={height}
              ref={drawBackdrop}
            />
          ) : null}
          {areaWidth ? (
            // The cropper's zoom 1 fills this area; ours fills the smaller frame.
            <Cropper
              image={image.src}
              objectFit="cover"
              cropSize={frame}
              cropShape={round ? 'round' : 'rect'}
              showGrid={false}
              crop={crop}
              onCropChange={setCrop}
              zoom={zoom * frameShare}
              minZoom={minZoom * frameShare}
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
            min={minZoom}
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
            onClick={() =>
              area && upload.mutate(blurredEdges ? framedArea(image, frame, crop, zoom) : area)
            }
          >
            {upload.isPending ? m.image_crop_applying() : m.image_crop_apply()}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const percent = (zoom: number) => `${Math.round(zoom * 100)}%`

/** What `frame` shows of `image`, in its own pixels, past its edges too: the cropper's area stops there. */
function framedArea(image: HTMLImageElement, frame: Size, crop: Point, zoom: number): Area {
  const { naturalWidth, naturalHeight } = image
  const scale = zoom * Math.max(frame.width / naturalWidth, frame.height / naturalHeight)
  const width = frame.width / scale
  const height = frame.height / scale
  return {
    x: (naturalWidth - width) / 2 - crop.x / scale,
    y: (naturalHeight - height) / 2 - crop.y / scale,
    width,
    height,
  }
}

function canvasOf(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('No 2D canvas')
  return { canvas, context }
}

/** Whether any of `image` can be seen through, looked at in `width` × `height` pixels. */
function hasTransparency(image: HTMLImageElement, width: number, height: number) {
  const { context } = canvasOf(width, height)
  context.drawImage(image, 0, 0, width, height)
  const { data } = context.getImageData(0, 0, width, height)
  return data.some((value, i) => i % 4 === 3 && value < 255)
}

/** Covers the canvas with a blurred, darker copy of `image`. Shrunk and enlarged, as Safari has no canvas blur. */
function drawBlurred(context: CanvasRenderingContext2D, image: HTMLImageElement) {
  const { width, height } = context.canvas
  let copy = canvasOf(20, Math.round((20 * height) / width))
  const { width: copyWidth, height: copyHeight } = copy.canvas
  const from = framedArea(image, copy.canvas, { x: 0, y: 0 }, 1)
  copy.context.imageSmoothingQuality = 'high'
  copy.context.fillStyle = '#fff'
  copy.context.fillRect(0, 0, copyWidth, copyHeight)
  copy.context.drawImage(
    image,
    from.x,
    from.y,
    from.width,
    from.height,
    0,
    0,
    copyWidth,
    copyHeight,
  )
  while (copy.canvas.width < width) {
    const next = canvasOf(copy.canvas.width * 2, copy.canvas.height * 2)
    next.context.drawImage(copy.canvas, 0, 0, next.canvas.width, next.canvas.height)
    copy = next
  }
  context.drawImage(copy.canvas, 0, 0, width, height)
  context.fillStyle = '#0003'
  context.fillRect(0, 0, width, height)
}

/**
 * The `from` area of `image` as a `width` × `height` WebP, over a blurred copy with `blurred` edges.
 * A browser that can't encode WebP (Safari) gives a PNG instead, or a JPEG when that PNG is over the
 * size limit.
 */
async function encode(
  image: HTMLImageElement,
  from: Area,
  width: number,
  height: number,
  quality: number,
  edges: Edges,
) {
  const { canvas, context } = canvasOf(width, height)
  if (edges === 'blurred') drawBlurred(context, image)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, from.x, from.y, from.width, from.height, 0, 0, width, height)
  const encodeAs = async (type: (typeof imageTypes)[number]) => {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality))
    if (!blob) throw new Error('The browser could not encode the image')
    return blob
  }
  let blob = await encodeAs('image/webp')
  if (blob.size > imageLimits.bytes) {
    if (edges === 'transparent') {
      context.globalCompositeOperation = 'destination-over'
      context.fillStyle = lightGrey
      context.fillRect(0, 0, width, height)
    }
    blob = await encodeAs('image/jpeg')
  }
  return new File([blob], 'image', { type: blob.type })
}
