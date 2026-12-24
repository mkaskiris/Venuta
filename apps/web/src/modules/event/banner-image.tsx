import { m } from '#/paraglide/messages'

/** The square banner of the Event called `title`, or a plain block in its place. */
export function BannerImage({ src, title }: { src: string | null; title: string }) {
  const frame = 'aspect-square w-full rounded-md bg-muted'
  return src ? (
    <img src={src} alt={m.events_banner_alt({ title })} className={`${frame} object-cover`} />
  ) : (
    <div aria-hidden className={frame} />
  )
}
