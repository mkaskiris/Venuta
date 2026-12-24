/** An Event's 16:9 cover, or a plain block in its place. Decorative, so show the title beside it. */
export function CoverImage({ src }: { src: string | null }) {
  const frame = 'aspect-video w-full rounded-md bg-muted'
  return src ? (
    <img src={src} alt="" data-slot="event-cover" className={`${frame} object-cover`} />
  ) : (
    <div aria-hidden className={frame} />
  )
}
