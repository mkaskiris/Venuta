import { type PointerEvent, type RefObject, useRef, useState } from 'react'
import type { Area } from 'react-easy-crop'
import { Label } from '#/components/ui/label'
import { m } from '#/paraglide/messages'

const clamp = (n: number, max: number) => Math.max(0, Math.min(n, max))

function place(width: number, height: number, cx: number, cy: number) {
  return {
    width,
    height,
    x: clamp(cx - width / 2, 100 - width),
    y: clamp(cy - height / 2, 100 - height),
  }
}

function point(e: PointerEvent<HTMLButtonElement>) {
  const box = e.currentTarget.getBoundingClientRect()
  return {
    x: (100 * (e.clientX - box.left)) / box.width,
    y: (100 * (e.clientY - box.top)) / box.height,
  }
}

type Drag = { x: number; y: number; area: Area; corner?: string | undefined }

export function FullImageCrop({
  source,
  aspect,
  mode,
  round = false,
  selection,
  onChange,
  image,
  onError,
}: {
  source: string
  aspect: number
  mode: 'move' | 'resize'
  round?: boolean
  selection: Area | undefined
  onChange: (selection: Area) => void
  image: RefObject<HTMLImageElement | null>
  onError: () => void
}) {
  const [ratio, setRatio] = useState(1)
  const drag = useRef<Drag | null>(null)
  const maxWidth = Math.min(100, 100 * ratio)
  const area = selection ?? place(maxWidth, maxWidth / ratio, 50, 50)
  const { x, y, width, height } = area
  const zoom = maxWidth / width
  // The selection uses source percentages. In Move mode, magnify the photo under a fixed-size frame.
  const scale = mode === 'move' ? zoom : 1
  const frame = place(width * scale, height * scale, x + width / 2, y + height / 2)
  const tx = frame.x - x * scale
  const ty = frame.y - y * scale
  const transform = `translate(${tx}%, ${ty}%) scale(${scale})`
  function start(e: PointerEvent<HTMLButtonElement>) {
    if (!e.isPrimary || e.button !== 0) return
    const p = point(e)
    const corner = e.target instanceof HTMLElement ? e.target.dataset.corner : undefined
    const px = (p.x - tx) / scale
    const py = (p.y - ty) / scale
    const inside = px >= x && px <= x + width && py >= y && py <= y + height
    if (!inside && !corner && mode === 'resize') return
    const initial = inside || corner ? area : place(width, height, px, py)
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { ...p, area: initial, corner }
    onChange(initial)
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const p = point(e)
    const dx = (p.x - d.x) / scale
    const dy = (p.y - d.y) / scale
    const a = d.area
    if (!d.corner) {
      onChange(place(a.width, a.height, a.x + a.width / 2 + dx, a.y + a.height / 2 + dy))
      return
    }
    // Keep the opposite corner anchored and project the drag onto the frame diagonal.
    const sx = d.corner.includes('e') ? 1 : -1
    const sy = d.corner.includes('s') ? 1 : -1
    const ax = sx === 1 ? a.x : a.x + a.width
    const ay = sy === 1 ? a.y : a.y + a.height
    const limit = Math.min(sx === 1 ? 100 - ax : ax, (sy === 1 ? 100 - ay : ay) * ratio)
    const w = Math.min(
      limit,
      Math.max(
        maxWidth / 3,
        a.width + (sx * dx * aspect ** 2 + sy * dy * ratio) / (aspect ** 2 + 1),
      ),
    )
    onChange(place(w, w / ratio, ax + (sx * w) / 2, ay + (sy * w) / (2 * ratio)))
  }
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-black py-3">
        <div className="relative mx-auto w-fit max-w-full overflow-clip">
          <img
            ref={image}
            alt=""
            draggable={false}
            src={source}
            onError={onError}
            className="block max-h-[52svh] max-w-full origin-top-left select-none brightness-50 grayscale"
            style={{ transform }}
            onLoad={({ currentTarget: img }) => {
              const r = (aspect * img.naturalHeight) / img.naturalWidth
              setRatio(r)
              if (!selection)
                onChange(place(Math.min(100, 100 * r), Math.min(100, 100 / r), 50, 50))
            }}
          />
          <img
            src={source}
            alt=""
            draggable={false}
            className="absolute inset-0 size-full origin-top-left"
            style={{
              transform,
              clipPath: round
                ? `ellipse(${width / 2}% ${height / 2}% at ${x + width / 2}% ${y + height / 2}%)`
                : `inset(${y}% ${100 - x - width}% ${100 - y - height}% ${x}%)`,
            }}
          />
          <button
            type="button"
            className="absolute inset-0 touch-none cursor-crosshair overflow-hidden focus-visible:outline-2 focus-visible:outline-primary"
            aria-label={m.prototype_frame_label()}
            onPointerDown={start}
            onPointerMove={move}
            onLostPointerCapture={() => {
              drag.current = null
            }}
            onKeyDown={(e) => {
              const step = e.shiftKey ? 5 : 1
              const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
              const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0
              if (dx || dy) {
                e.preventDefault()
                onChange(place(width, height, x + width / 2 + dx, y + height / 2 + dy))
              }
            }}
          >
            <span
              className="absolute cursor-move border-2 border-white"
              style={{
                left: `${frame.x}%`,
                top: `${frame.y}%`,
                width: `${frame.width}%`,
                height: `${frame.height}%`,
                borderRadius: round ? '50%' : undefined,
              }}
            >
              {mode === 'resize' && (
                <>
                  <span className="absolute inset-x-1/3 inset-y-0 border-x border-white/60" />
                  <span className="absolute inset-y-1/3 inset-x-0 border-y border-white/60" />
                  {['nw', 'ne', 'sw', 'se'].map((corner) => (
                    <span
                      key={corner}
                      data-corner={corner}
                      className="absolute grid size-8 place-items-center after:size-3 after:rounded-sm after:border after:border-black after:bg-gold"
                      style={{
                        cursor: `${corner}-resize`,
                        left: corner.includes('w') ? 0 : '100%',
                        top: corner.includes('n') ? 0 : '100%',
                        transform: `translate(${corner.includes('w') ? 0 : -100}%,${corner.includes('n') ? 0 : -100}%)`,
                      }}
                    />
                  ))}
                </>
              )}
            </span>
          </button>
        </div>
      </div>
      <Label>
        {m.prototype_zoom()}
        <input
          type="range"
          min="1"
          max="3"
          step="0.01"
          className="min-w-0 flex-1 accent-primary"
          value={zoom}
          onChange={(e) => {
            const w = maxWidth / e.target.valueAsNumber
            onChange(place(w, w / ratio, x + width / 2, y + height / 2))
          }}
        />
        {zoom.toFixed(2)}×
      </Label>
      <p className="text-sm text-muted-foreground">
        {mode === 'move' ? m.prototype_frame_move() : m.prototype_frame_resize()}
      </p>
    </div>
  )
}
