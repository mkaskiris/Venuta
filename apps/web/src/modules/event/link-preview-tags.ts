import type { client } from '#/orpc/client'

type LinkPreview = Awaited<ReturnType<typeof client.event.getPublished>>['linkPreview']

/** The width and height of an Event's picture, which apps read from the tags before they fetch it. */
export const pictureSize = { width: 1200, height: 630 }

/** The page's own `title`, and the tags other apps preview a link to it by. */
export function linkPreviewHead({ title, preview }: { title: string; preview: LinkPreview }) {
  const { description, url, pictureUrl, pictureAlt } = preview
  return {
    meta: [
      { title: `${title} · Venuta` },
      { name: 'description', content: description },
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: 'Venuta' },
      { property: 'og:title', content: preview.title },
      { property: 'og:description', content: description },
      { property: 'og:url', content: url },
      { property: 'og:image', content: pictureUrl },
      { property: 'og:image:type', content: 'image/png' },
      { property: 'og:image:width', content: String(pictureSize.width) },
      { property: 'og:image:height', content: String(pictureSize.height) },
      { property: 'og:image:alt', content: pictureAlt },
      { name: 'twitter:card', content: 'summary_large_image' },
      { name: 'twitter:title', content: preview.title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: pictureUrl },
      { name: 'twitter:image:alt', content: pictureAlt },
    ],
    links: [{ rel: 'canonical', href: url }],
  }
}
