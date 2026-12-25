import { expect, it } from 'vitest'
import { directionsUrl } from './directions'

it('searches the map for the venue’s name and address, on one line', () => {
  const url = new URL(directionsUrl('Café & Bar #1', 'Rue de l’Église 5\r\n1000 Brussels'))

  expect(url.origin + url.pathname).toBe('https://www.google.com/maps/search/')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    api: '1',
    query: 'Café & Bar #1, Rue de l’Église 5, 1000 Brussels',
  })
})
