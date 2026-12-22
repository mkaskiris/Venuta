/** The public URL of the image stored under `key`, for showing it `width` pixels wide. */
export type ImageUrl = (key: string, width: number) => string

/**
 * Builds image URLs on `baseUrl`, the bucket's public address. With `transformations`, Cloudflare
 * resizes and re-encodes each image on delivery; without, the URL serves the original.
 */
export function imageUrls({
  baseUrl,
  transformations,
}: {
  baseUrl: string
  transformations: boolean
}): ImageUrl {
  const { origin, pathname } = new URL(baseUrl)
  const folder = pathname.replace(/\/$/, '')
  return (key, width) =>
    transformations
      ? `${origin}/cdn-cgi/image/width=${width},format=auto${folder}/${key}`
      : `${origin}${folder}/${key}`
}
