import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const statuses = ['success', 'warning', 'destructive']
const textOn = {
  background: ['foreground', 'muted-foreground', 'primary', ...statuses],
  card: ['card-foreground', 'muted-foreground', ...statuses],
  popover: ['popover-foreground', 'foreground', 'muted-foreground', 'destructive'],
  muted: ['foreground', 'muted-foreground', ...statuses],
  accent: ['accent-foreground', 'muted-foreground'],
  primary: ['primary-foreground'],
  secondary: ['secondary-foreground'],
  destructive: ['destructive-foreground'],
  black: ['gold', 'secondary-foreground', 'secondary-foreground/75'],
  gold: ['black'],
}

function tokens(css: string | undefined) {
  const block = css?.match(/:root\s*\{([^}]+)\}/)?.[1]
  if (!block) throw new Error('Missing theme in styles.css')
  const values: Record<string, string> = {}
  for (const [, name, value] of block.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    if (name && value) values[name] = value.trim()
  }
  return values
}

const [base, overrides] = readFileSync(new URL('./styles.css', import.meta.url), 'utf8')
  .replace(/\/\*.*?\*\//gs, '')
  .split(/@media\s*\(prefers-color-scheme:\s*dark\)\s*\{/)
const light = tokens(base)
const dark = { ...light, ...tokens(overrides) }

function rgb(theme: Record<string, string>, name: string): number {
  const value = theme[name]
  const alias = value?.match(/^var\(--([\w-]+)\)$/)?.[1]
  if (alias) return rgb(theme, alias)
  if (!value || !/^#[\da-f]{6}$/i.test(value)) throw new Error(`Invalid --${name}: ${value}`)
  return Number.parseInt(value.slice(1), 16)
}

function luminance(color: number, background = color, alpha = 1) {
  function linear(shift: number) {
    const foreground = (color >> shift) & 255
    const base = (background >> shift) & 255
    const c = (alpha * foreground + (1 - alpha) * base) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * linear(16) + 0.7152 * linear(8) + 0.0722 * linear(0)
}

for (const [mode, theme] of Object.entries({ light, dark })) {
  describe(`Black & Gold in ${mode} mode`, () => {
    for (const [background, texts] of Object.entries(textOn)) {
      it.each(texts)(`%s on ${background} meets WCAG AA for normal text`, (text) => {
        const [name = '', percent = '100'] = text.split('/')
        const alpha = Number(percent) / 100
        const surface = rgb(theme, background)
        const ink = luminance(rgb(theme, name), surface, alpha)
        const paper = luminance(surface)
        const ratio = (Math.max(ink, paper) + 0.05) / (Math.min(ink, paper) + 0.05)
        expect(ratio).toBeGreaterThanOrEqual(4.5)
      })
    }
  })
}
