// WCAG relative-luminance contrast math (unit-121, FR-121.3 pins it and
// FR-121.2 measures with it). Shared so the L2 contract-pin suite
// (tests/unit/workbench/disabled-contrast-token.test.ts) and the L5
// computed-contrast legs (e2e/workbench/accessibility.spec.ts) provably use
// the SAME formula — the spec requires the math to match between the two.
//
// Formula (WCAG 2.x relative luminance, sRGB linearization; design.md §
// Focus/a11y mandates 4.5:1 for all text):
//   for c in 0..255: s = c / 255
//   linear = s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ^ 2.4
//   L = 0.2126 R + 0.7152 G + 0.0722 B
//   contrast = (L_lighter + 0.05) / (L_darker + 0.05)
//
// Spec-verified reference values (unit-121, 2026-12-08): #9aa2ad on #1c2027
// = 6.34:1 (PASS); #5c6470 on #1c2027 = 2.73:1 (FAIL — issue #102).
//
// Adversary F-2 hardening (unit-121, 2026-12-08): parseRgb REJECTS
// non-opaque colors instead of silently dropping their alpha — an
// alpha-suffixed token (#9aa2ad4d) measured 6.34:1 at every gate while the
// live label rendered 1.75:1 (blended over #1c2027). A silent opacity is a
// false green by construction; alpha < 1 fails loudly here.

/** One sRGB 0..255 channel → linear light. */
export function linearize(channel: number): number {
  const s = channel / 255
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

/** Parse `#rrggbb` or the computed-style `rgb(r, g, b)` / `rgba(r, g, b, a)`
 *  form. NON-OPAQUE input is REJECTED (adversary F-2, unit-121): the contrast
 *  math only measures OPAQUE surfaces — the effective-background walk stops
 *  at the first opaque ancestor and every header text color is opaque — so an
 *  alpha < 1 foreground/background must fail loudly here, never measure as
 *  the opaque token it silently decays to. An alpha-suffixed hex
 *  (#rrggbbaa) never parses at all: the 6-digit form is the only hex shape. */
export function parseRgb(color: string): { r: number; g: number; b: number } {
  const hex = /^#([0-9a-f]{6})$/iu.exec(color)
  if (hex?.[1] !== undefined) {
    const digits = hex[1]
    return { r: Number.parseInt(digits.slice(0, 2), 16), g: Number.parseInt(digits.slice(2, 4), 16), b: Number.parseInt(digits.slice(4, 6), 16) }
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(color)
  if (rgb !== null && rgb[1] !== undefined && rgb[2] !== undefined && rgb[3] !== undefined) {
    const alpha = rgb[4] === undefined ? 1 : Number(rgb[4])
    if (alpha !== 1) {
      throw new Error(`non-opaque color: "${color}" — the unit-121 contrast math measures OPAQUE surfaces only; an alpha'd color must never be silently treated as opaque (adversary F-2: the alpha-drop read 6.34:1 while the label rendered 1.75:1)`)
    }
    return { r: Number(rgb[1]), g: Number(rgb[2]), b: Number(rgb[3]) }
  }
  throw new Error(`unrecognized color: "${color}"`)
}

/** WCAG relative luminance of an OPAQUE `#rrggbb` / `rgb(...)` /
 *  `rgba(..., 1)` color (non-opaque input throws — see parseRgb). */
export function relativeLuminance(color: string): number {
  const { r, g, b } = parseRgb(color)
  return 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b)
}

/** WCAG contrast ratio between two colors (1..21; symmetric). */
export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground)
  const second = relativeLuminance(background)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}