// CC-208.1/.2/.3 (L5, chromium, the PRODUCTION preview build): issue #56's own
// methodology on the built bundle — the issue's repro drivers
// (.night/ux-J-05.mjs + ux-J-12c.mjs, evidence docs/ux-review-evidence/
// 2026-11-27/J-05 + J-12c) re-expressed as suite legs. Root cause (spec
// § Description, code-verified): (1) the overlay layer renders ONLY from the
// arbitrator's playhead samples — a style/preset dispatch emits NO sample, so
// the canvas keeps stale pixels (the preset defect); (2) `view.captions-toggle`
// has frozen registry rows but NO registered handler (useEditorCommands.ts
// no-op) — ⌘\ is unobservable; (3) aria-pressed already landed with unit-117
// (pin, not rebuild).
//
// Furniture provenance: openAudioProject/TONES/STAGE_BLOCKS from the
// audio-preview bridge (audio project — no video decode; STAGE_BLOCKS cue 2 =
// 5.0–9.6, so PARKED = 6.0 is "parked inside cue 2"; CLEAN = 0.05 precedes
// cue 1 at 0.2 — the no-visible-cues frame). seekAndSettle mirrors the
// intent spec's unit-201 identity recipe (editor-bridge transport-seek double
// nudge + fonts.ready + rAF settle). The canvas hash is the issue's formula
// VERBATIM (data-URL sampled hash + backing dims + length). The caption
// canvas carries caption ink only (audio project — no frame composite), so
// the clean frame is 0-ink and the drawn frame > 100-ink (overlay-identity's
// sanity threshold).
//
// RED-before predictions (re-verified 2026-12-08, .night/unit208-root-cause
// .mjs): CC-208.1 — all 4 preset hashes equal the base hash (1/4 distinct);
// CC-208.2 — hash unchanged both presses (A/B/A degenerates to A/A/A);
// CC-208.3 — GREEN today (unit-117 live; honest-finding clause per spec).
import { expect, test, type Page } from '@playwright/test'
import { openAudioProject, STAGE_BLOCKS, TONES } from '../audio-preview/helpers/bridge'

/** Inside cue 2 (5.0–9.6) — the issue's "playhead parked inside cue 2". */
const PARKED = 6.0
/** Before cue 1 (starts 0.2) — no visible blocks: the no-visible-cues frame. */
const CLEAN = 0.05

/** Two rAFs + 150 ms — the overlay-identity paint-settle recipe. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(r, 150)))))
}

/** seek + fonts.settled + paint settle — the intent spec's unit-201 identity
 *  recipe (two-step seek nudge guarantees a fresh sample flushed AFTER
 *  fonts.ready; the nudge stays inside the active cue). */
async function seekAndSettle(page: Page, t: number): Promise<void> {
  const seek = (time: number): Promise<void> =>
    page.evaluate((x) => {
      const b = (window as unknown as { __zipEditorBridge?: { command(id: string, payload?: unknown): { code: string } | null } }).__zipEditorBridge
      const rejection = b?.command('transport-seek', { time: x })
      if (rejection !== null && rejection !== undefined) throw new Error(`transport-seek rejected: ${rejection.code}`)
    }, time)
  await seek(t + 0.03)
  await seek(t)
  await page.waitForFunction((time) => Math.abs(((window as unknown as { __zipEditorBridge?: { getEditorState(): { playhead: number } } }).__zipEditorBridge?.getEditorState().playhead ?? -1) - time) < 0.04, t, { timeout: 10_000 })
  await page.evaluate(() => document.fonts.ready)
  await seek(t)
  await settle(page)
}

/** The issue's canvas-hash methodology, VERBATIM (J-05 driver `.night/ux-
 *  J-05.mjs`): sampled data-URL hash + backing dims + data-URL length. */
async function canvasHash(page: Page): Promise<string> {
  return page.evaluate(() => {
    const c = document.querySelector<HTMLCanvasElement>('[data-testid=caption-canvas]')
    if (c === null) return 'MISSING'
    const d = c.toDataURL()
    let h = 0
    for (let i = 0; i < d.length; i += 7) h = (h * 31 + d.charCodeAt(i)) | 0
    return `${c.width}x${c.height}:${h}:${d.length}`
  })
}

/** Non-transparent pixel count (alpha > 16) via the proven data-URL decode
 *  path — drawn frames carry caption ink, the clean frame is 0-ink. */
async function inkCount(page: Page): Promise<number> {
  return page.evaluate(async () => {
    const el = document.querySelector<HTMLCanvasElement>('[data-testid=caption-canvas]')
    if (el === null) return -1
    const img = new Image()
    img.src = el.toDataURL('image/png')
    await img.decode()
    const c = document.createElement('canvas')
    c.width = img.width
    c.height = img.height
    const cx = c.getContext('2d')
    if (cx === null) return -1
    cx.drawImage(img, 0, 0)
    const d = cx.getImageData(0, 0, c.width, c.height).data
    let ink = 0
    for (let i = 3; i < d.length; i += 4) if (d[i]! > 16) ink += 1
    return ink
  })
}

/** The ⌘\ chord (J-12c spelling — platform-independent: Meta on macOS,
 *  Control elsewhere; both frozen rows resolve to the same command id) with
 *  the issue's measurement window (J-12c slept 500 ms per press). */
async function pressToggle(page: Page): Promise<void> {
  await page.keyboard.press('ControlOrMeta+\\')
  await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(r, 400)))))
}

test.describe('CC-208: overlay preview style-sync (issue #56)', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e`')

  test('CC-208.1: preset clicks redraw the stage canvas distinctly — 4/4 pairwise-distinct AND distinct from base', async ({ browser }) => {
    test.setTimeout(90_000)
    const context = await browser.newContext()
    const page = await context.newPage()
    try {
      await openAudioProject(page, TONES, STAGE_BLOCKS as never[])
      await seekAndSettle(page, PARKED)
      // J-05 order: open the Style tab FIRST (panel layout may resize the
      // stage), then measure the base hash.
      await page.getByRole('tab', { name: 'Style' }).click()
      await page.waitForTimeout(300)
      const base = await canvasHash(page)
      expect(await inkCount(page), 'sanity: the parked cue IS drawn at base — refutes the issue\'s alternative hypothesis ("overlay does not draw the active cue"); the cue draws, it just never redraws on style change').toBeGreaterThan(100)

      const hashes: string[] = []
      for (const id of ['karaoke', 'broadcast-box', 'bold-lower', 'minimal']) {
        await page.getByTestId(`preset-${id}`).click()
        await settle(page)
        hashes.push(await canvasHash(page))
      }

      // RED-before: identical hash base + 4/4 (the issue's measurement —
      // no redraw trigger exists, so the canvas keeps the base pixels).
      expect(new Set(hashes).size, 'the 4 preset renders must be pairwise-distinct (today: no style-change redraw trigger — every hash equals the base)').toBe(4)
      for (const h of hashes) {
        expect(h, 'each preset render is distinct from the base-state hash').not.toBe(base)
      }
    } finally {
      await context.close()
    }
  })

  test('CC-208.2: ⌘\\ toggles drawn ↔ clean ↔ drawn (A/B/A); the clean frame equals the no-visible-cues frame', async ({ browser }) => {
    test.setTimeout(90_000)
    const context = await browser.newContext()
    const page = await context.newPage()
    try {
      await openAudioProject(page, TONES, STAGE_BLOCKS as never[])
      await seekAndSettle(page, PARKED)
      const a = await canvasHash(page)
      expect(await inkCount(page), 'sanity: A is the drawn cue').toBeGreaterThan(100)

      await pressToggle(page)
      const b = await canvasHash(page)
      expect(b, '⌘\\ must reach a registered handler — the hidden frame differs from the drawn cue (today: the dispatch is the documented no-op, hash unchanged)').not.toBe(a)
      expect(await inkCount(page), 'the clean frame is a CLEARED canvas — not a half-drawn one (spec Risks: clean-frame hash definition)').toBe(0)

      await pressToggle(page)
      const a2 = await canvasHash(page)
      expect(a2, '⌘\\ twice returns to the drawn cue — same playhead, same style ⇒ identical pixels (A/B/A)').toBe(a)

      // Clean-frame hash definition: the hidden frame must equal exactly the
      // no-visible-cues frame (the renderer's visible.length === 0 early-
      // return clears), not a bespoke hidden-state render.
      await seekAndSettle(page, CLEAN)
      const c = await canvasHash(page)
      expect(b, 'the hidden frame equals the no-visible-cues frame').toBe(c)
    } finally {
      await context.close()
    }
  })

  test('CC-208.2: visibility is orthogonal to style — hidden survives a preset click; showing after the preset draws the NEW style', async ({ browser }) => {
    test.setTimeout(90_000)
    const context = await browser.newContext()
    const page = await context.newPage()
    try {
      await openAudioProject(page, TONES, STAGE_BLOCKS as never[])
      await seekAndSettle(page, PARKED)
      await page.getByRole('tab', { name: 'Style' }).click()
      await page.waitForTimeout(300)
      const a = await canvasHash(page)

      await pressToggle(page)
      const b = await canvasHash(page)
      expect(b, 'sanity: hidden from the drawn cue').not.toBe(a)

      // The preset click while hidden fires the (FR-208.1) redraw trigger —
      // the redraw must NOT undo the hidden state (FR-208.2: orthogonal).
      await page.getByTestId('preset-karaoke').click()
      await settle(page)
      const b2 = await canvasHash(page)
      expect(b2, 'a preset click while hidden keeps the clean frame (visibility survives style changes)').toBe(b)

      await pressToggle(page)
      const k = await canvasHash(page)
      expect(await inkCount(page), 'showing after the preset draws the caption again').toBeGreaterThan(100)
      expect(k, 'the resumed draw carries the NEW style — distinct from the base-style draw').not.toBe(a)
      expect(k, 'the resumed draw is not the clean frame').not.toBe(b)
    } finally {
      await context.close()
    }
  })

  test('CC-208.3: preset click sets aria-pressed on the clicked card only (L5 pin — unit-117 live; GREEN today)', async ({ browser }) => {
    test.setTimeout(90_000)
    const context = await browser.newContext()
    const page = await context.newPage()
    try {
      await openAudioProject(page, TONES, STAGE_BLOCKS as never[])
      await seekAndSettle(page, PARKED)
      await page.getByRole('tab', { name: 'Style' }).click()
      await page.waitForTimeout(300)

      const ids = ['karaoke', 'broadcast-box', 'bold-lower', 'minimal'] as const
      for (const id of ids) {
        await page.getByTestId(`preset-${id}`).click()
        expect(await page.getByTestId(`preset-${id}`).getAttribute('aria-pressed'), `the clicked preset ${id} is pressed`).toBe('true')
        for (const other of ids.filter((o) => o !== id)) {
          expect(await page.getByTestId(`preset-${other}`).getAttribute('aria-pressed'), `only ${id} is pressed — ${other} is not`).toBe('false')
        }
      }
    } finally {
      await context.close()
    }
  })
})