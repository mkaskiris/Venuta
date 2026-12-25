/** A map search for the venue, in Google Maps' documented URL format, which needs no API key. */
export function directionsUrl(venueName: string, address: string) {
  const query = [venueName, ...address.split(/\s*\n\s*/)].filter(Boolean).join(', ')
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query })}`
}
