import { readFileSync } from 'node:fs'
import { ticketLooks } from '@venuta/core/rules'
import { describe, expect, it } from 'vitest'
import { gradientOf, ticketLookColors } from '#/modules/event/ticket-look-colors'

const statuses = ['success', 'warning', 'destructive']
/** Surfaces, stacked bottom to top where a translucent one sits on another, and the text on each. */
const textOn = {
  /** Straight on the page. */
  '': ['foreground', 'muted-foreground', 'accent-foreground', ...statuses],
  card: ['card-foreground', 'muted-foreground', ...statuses],
  popover: ['popover-foreground', 'foreground', 'muted-foreground', 'destructive'],
  muted: ['foreground', 'muted-foreground', ...statuses],
  'card muted': ['foreground', 'muted-foreground', ...statuses],
  'popover muted': ['foreground', 'muted-foreground', 'destructive'],
  accent: ['accent-foreground', 'muted-foreground'],
  'card accent': ['accent-foreground', 'muted-foreground'],
  'popover accent': ['accent-foreground', 'muted-foreground'],
  secondary: ['secondary-foreground'],
  'card secondary': ['secondary-foreground'],
  primary: ['primary-foreground'],
  'primary-end': ['primary-foreground'],
  destructive: ['destructive-foreground'],
}
/** What can be behind a surface: the page, plain or where one of its glows is strongest. */
const pages = [
  'background',
  'background glow-green',
  'background glow-blue',
  'background glow-cyan',
]

function tokens(css: string | undefined) {
  const block = css?.match(/:root\s*\{([^}]+)\}/)?.[1]
  if (!block) throw new Error('Missing theme in styles.css')
  const values: Record<string, string> = {}
  for (const [, name, value] of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    if (name && value) values[name] = value.trim()
  }
  return values
}

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8').replace(
  /\/\*.*?\*\//gs,
  '',
)
const [base, overrides] = css.split(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/)
const light = tokens(base)
const dark = { ...light, ...tokens(overrides) }

type Color = { rgb: number[]; alpha: number }

function color(theme: Record<string, string>, name: string): Color {
  const value = theme[name]
  const alias = value?.match(/^var\(--([\w-]+)\)$/)?.[1]
  if (alias) return color(theme, alias)
  const [r, g, b, a = 255] = value?.match(/^#(?:[\da-f]{2}){3,4}$/i)
    ? (value.match(/[\da-f]{2}/gi) ?? []).map((channel) => Number.parseInt(channel, 16))
    : []
  if (r === undefined || g === undefined || b === undefined) {
    throw new Error(`Invalid --${name}: ${value}`)
  }
  return { rgb: [r, g, b], alpha: a / 255 }
}

function over(top: Color, bottom: Color): Color {
  const rgb = top.rgb.map((c, i) => top.alpha * c + (1 - top.alpha) * (bottom.rgb[i] ?? 0))
  return { rgb, alpha: 1 }
}

function stack(theme: Record<string, string>, layers: string) {
  return layers
    .split(' ')
    .map((name) => color(theme, name))
    .reduce((bottom, top) => over(top, bottom))
}

function luminance({ rgb }: Color) {
  const [r = 0, g = 0, b = 0] = rgb.map((channel) => {
    const c = channel / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function contrast(a: Color, b: Color) {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

for (const [mode, theme] of Object.entries({ light, dark })) {
  describe(`Northern Lights in ${mode} mode`, () => {
    for (const [surface, texts] of Object.entries(textOn)) {
      it.each(texts)(`%s on ${surface || 'the page'} meets WCAG AA for normal text`, (text) => {
        for (const page of pages) {
          const paper = stack(theme, `${page} ${surface}`.trim())
          expect(contrast(color(theme, text), paper), page).toBeGreaterThanOrEqual(4.5)
        }
      })
    }

    it.each([
      ...statuses,
      'muted-foreground',
    ])('%s meets WCAG AA on the status badge tinted with it', (text) => {
      const ink = color(theme, text)
      const badge = over(
        { ...ink, alpha: Number.parseFloat(theme['status-tint'] ?? '') / 100 },
        color(theme, 'background'),
      )
      expect(contrast(ink, badge)).toBeGreaterThanOrEqual(4.5)
    })

    it('the focus ring stands out from every surface a control sits on', () => {
      for (const page of pages) {
        for (const surface of ['', 'card', 'popover']) {
          const paper = stack(theme, `${page} ${surface}`.trim())
          expect(contrast(color(theme, 'ring'), paper)).toBeGreaterThanOrEqual(3)
        }
      }
    })
  })
}

it.each(
  ticketLooks,
)('the text on a ticket meets WCAG AA on every colour of the %s look', (look) => {
  const colors = css
    .match(new RegExp(`\\[data-look='${look}'\\][^}]*--look:([^;]+);`))?.[1]
    ?.match(/#[\da-f]{6}\b/gi)
  expect(colors).toHaveLength(4)
  for (const value of colors ?? []) {
    expect(
      contrast(color(light, 'look-foreground'), color({ value }, 'value')),
    ).toBeGreaterThanOrEqual(4.5)
  }
})

it.each(ticketLooks)('a ticket in an email has the colours of the %s look', (look) => {
  const value = css.match(new RegExp(`\\[data-look='${look}'\\][^}]*--look:([^;]+);`))?.[1]
  expect(`${gradientOf(look)}, ${ticketLookColors[look].flat}`).toBe(
    value?.trim().replace(/\s+/g, ' '),
  )
})
