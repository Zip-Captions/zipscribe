// CC-122.2 (L5, chromium): zoom-commit PRESERVATION at 10 000-block density
// for unit-122 — the e2e leg of FR-122.2/US-122.1: with keyboard focus on the
// timeline, 20 REAL ⌘=/⌘− key presses must commit pxPerSec on EVERY press
// (monotone toward the clamp per direction), drop and queue NOTHING after
// keyup, and leave the ruler re-graduated at the new zoom (bridge
// timeAtX/xAtTime consistency). These legs PIN the commit path — GREEN before
// AND after the builder's fix (the spec's RED-before prediction: preservation
// legs green; the fix moves work off the keydown task, never the state-move
// semantics — FR-122.1(a)).
//
// Furniture mirrors the frozen perf gate WITHOUT editing it (the file is
// byte-frozen — pinned by tests/unit/timeline/perf-gate-byte-freeze.test.ts):
// the same helper imports (perfBlocksFrom / MEDIA_ASSET / SAMPLE_SPEAKERS),
// the same bootAndSeed recipe (ziptest bridge + captions-import batches +
// blockCount wait), the same `?ziptest=1` boot and the same keyboard focus
// recipe as e2e/timeline/keyboard-only.spec.ts. The frozen spec's own
// titles/IDs (CC-103.4/CC-I2.4/CC-10.2/CC-11.3) are NOT reused here.
//
// Key spelling: `ControlOrMeta+=` / `ControlOrMeta+-` — Playwright resolves
// the smart modifier to the platform primary (Meta on darwin, Control
// elsewhere); the frozen registry carries BOTH rows per zoom id
// (`Meta+=`/`Ctrl+=`, `Meta+-`/`Ctrl+-`), so the chord resolves identically on
// either platform — the same discipline as the frozen spec's KeyboardEvents.
// All seeded content is synthetic (SECURITY-03); the bridges carry numbers
// and generated ids only.
import { expect, test } from '@playwright/test'
import { MEDIA_ASSET } from '../../tests/unit/workbench/helpers/fake-engine'
import { SAMPLE_SPEAKERS } from '../../tests/unit/editor/helpers/fixture-project'
import { perfBlocksFrom } from '../../tests/unit/timeline/helpers/timeline-fixture'

const SRC = '/fixtures/speech-2min.mp4'
const BLOCK_COUNT = 10_000
const BATCH = 500

interface EditorBridge {
  openProjectWithMedia(asset: unknown, srcUrl: string): void
  command(id: string, payload?: unknown): { code: string } | null
  getEditorState(): { playhead: number; playing: boolean; blockCount: number; videoReady: boolean }
}
interface TimelineBridge {
  getTimelineState(): { t0: number; pxPerSec: number; focusedBlockId: string | null; selectionAnchorBlockId: string | null; selectionFocusBlockId: string | null; blockCount: number; dragging: boolean; snapEnabled: boolean }
  getBlock(blockId: string): { start: number; end: number; wordCount: number } | null
  timeAtX(x: number): number
  xAtTime(t: number): number
}

/** The frozen bootAndSeed recipe (e2e/timeline/perf-10k-latency.spec.ts):
 *  ziptest boot → media open → videoReady → 20 captions-import batches (the
 *  first carrying the speakers, replace) → blockCount wait. Replicated here —
 *  the frozen file itself stays untouched. */
async function bootAndSeed(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => Boolean(window.__zipEditorBridge), undefined, { timeout: 20_000 })
  await page.evaluate(([asset, src]) => (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge?.openProjectWithMedia(asset, src), [MEDIA_ASSET, SRC] as const)
  await page.waitForFunction(() => (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge?.getEditorState().videoReady === true, undefined, { timeout: 20_000 })
  const batches = Array.from({ length: BLOCK_COUNT / BATCH }, (_, i) => perfBlocksFrom(i * BATCH, BATCH))
  await page.evaluate(
    ([all, speakers]) => {
      const bridge = (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge
      if (!bridge) throw new Error('editor bridge gone')
      for (let i = 0; i < all.length; i++) {
        const reject = bridge.command('captions-import', { blocks: all[i], speakers: i === 0 ? speakers : undefined, replace: i === 0 })
        if (reject !== null) throw new Error(`seed batch ${i} rejected: ${reject.code}`)
      }
    },
    [batches, SAMPLE_SPEAKERS] as const,
  )
  await page.waitForFunction(() => (window as unknown as { __zipTimelineBridge?: TimelineBridge }).__zipTimelineBridge?.getTimelineState().blockCount === 10_000, undefined, { timeout: 60_000 })
}

/** 20 presses: [in, in, out, out] × 4 (net-neutral cycles at the app's
 *  default 200 px/s) + [in, in, in, out] landing on a NEW zoom (450 px/s =
 *  2.25×). Every press commits (values stay well inside [2, 1000]: max 675),
 *  every direction run is strictly monotone toward its clamp, and the end
 *  state differs from the start — the ruler re-gradation is observable at a
 *  genuinely new pxPerSec. */
const ZOOM_SEQUENCE: ReadonlyArray<'in' | 'out'> = ['in', 'in', 'out', 'out', 'in', 'in', 'out', 'out', 'in', 'in', 'out', 'out', 'in', 'in', 'out', 'out', 'in', 'in', 'in', 'out']

test.describe('CC-122.2: zoom-commit preservation at 10k blocks — every press commits, monotone, nothing dropped or queued, ruler re-graduates', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('CC-122.2: 20 real ⌘=/⌘− presses commit pxPerSec on every press — monotone per direction, no dropped/queued input after keyup, ruler re-graded at the new zoom', async ({ page }) => {
    test.setTimeout(240_000)
    await bootAndSeed(page)
    // The non-vacuity floor: 10k blocks really loaded before any input.
    const loaded = await page.evaluate(() => (window as unknown as { __zipTimelineBridge?: TimelineBridge }).__zipTimelineBridge?.getTimelineState().blockCount)
    expect(loaded).toBe(BLOCK_COUNT)

    // The frozen keyboard-only spec's focus recipe: Alt+3 puts DOM focus on
    // the timeline region (US-122.1: "keyboard focus on the timeline").
    await page.keyboard.press('Alt+3')
    await page.waitForFunction(() => document.activeElement?.getAttribute('data-region') === 'timeline', undefined, { timeout: 10_000 })

    const initial = await page.evaluate(() => (window as unknown as { __zipTimelineBridge?: TimelineBridge }).__zipTimelineBridge?.getTimelineState())
    if (initial === undefined) throw new Error('timeline bridge gone')

    let prev = initial.pxPerSec
    const values: number[] = []
    for (let i = 0; i < ZOOM_SEQUENCE.length; i++) {
      const dir = ZOOM_SEQUENCE[i]
      if (dir === undefined) throw new Error('sequence shape')
      const expected = dir === 'in' ? prev * 1.5 : prev / 1.5
      await page.keyboard.press(dir === 'in' ? 'ControlOrMeta+=' : 'ControlOrMeta+-')
      // The press must commit: the predicate waits for the EXACT single-step
      // value — a dropped press stalls here (and the leg reddens), a queued
      // double-commit overshoots it.
      await page.waitForFunction((want) => Math.abs(((window as unknown as { __zipTimelineBridge?: TimelineBridge }).__zipTimelineBridge?.getTimelineState().pxPerSec ?? Number.NaN) - want) < 1e-6, expected, { timeout: 5_000 })
      const now = await page.evaluate(() => (window as unknown as { __zipTimelineBridge?: TimelineBridge }).__zipTimelineBridge?.getTimelineState())
      if (now === undefined) throw new Error('timeline bridge gone')
      expect(now.pxPerSec, `press ${i}: pxPerSec commits exactly the one zoom step`).toBeCloseTo(expected, 6)
      values.push(now.pxPerSec)
      prev = now.pxPerSec
    }

    // Monotone toward the clamp per direction (within each consecutive run).
    let runStart = 0
    for (let i = 1; i <= values.length; i++) {
      const dirChanged = i === values.length || ZOOM_SEQUENCE[i] !== ZOOM_SEQUENCE[i - 1]
      if (!dirChanged) continue
      const run = values.slice(runStart, i)
      const dir = ZOOM_SEQUENCE[runStart]
      for (let j = 1; j < run.length; j++) {
        const previous = run[j - 1] as number
        const current = run[j] as number
        if (dir === 'in') expect(current, `in-run step ${j}: pxPerSec climbs toward the ceiling`).toBeGreaterThan(previous)
        else expect(current, `out-run step ${j}: pxPerSec falls toward the floor`).toBeLessThan(previous)
      }
      runStart = i
    }

    // No dropped/queued input after keyup: let the page settle, then two
    // consecutive reads must AGREE — a queued commit would still land
    // between them.
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 250)))
    const settled = await page.evaluate(() => (window as unknown as { __zipTimelineBridge?: TimelineBridge }).__zipTimelineBridge?.getTimelineState())
    if (settled === undefined) throw new Error('timeline bridge gone')
    expect(settled.pxPerSec, 'nothing queued lands after the last keyup').toBe(prev)
    await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)))
    const quiescent = await page.evaluate(() => (window as unknown as { __zipTimelineBridge?: TimelineBridge }).__zipTimelineBridge?.getTimelineState())
    if (quiescent === undefined) throw new Error('timeline bridge gone')
    expect(quiescent.pxPerSec, 'the committed pxPerSec is stable across the quiescence window').toBe(settled.pxPerSec)
    expect(quiescent.t0, 'the scroll offset is equally quiescent').toBe(settled.t0)
    expect(quiescent.blockCount, 'the 10k set survived the whole press run').toBe(BLOCK_COUNT)

    // Ruler re-gradation via the bridge at the NEW zoom: the mapping the
    // ruler derives from is the committed viewport (timeAtX/xAtTime are the
    // bridge's xToTime/timeToX reads of the live viewport).
    const mapping = await page.evaluate(() => {
      const tl = (): TimelineBridge => (window as unknown as { __zipTimelineBridge?: TimelineBridge }).__zipTimelineBridge as TimelineBridge
      const state = tl().getTimelineState()
      const tAt400 = tl().timeAtX(400)
      return { t0: state.t0, pxPerSec: state.pxPerSec, tAt400, roundTrip: tl().xAtTime(tAt400) }
    })
    expect(settled.pxPerSec, 'the viewport ended at a genuinely NEW zoom (re-gradation target)').toBeGreaterThan(initial.pxPerSec)
    expect(Math.abs(mapping.roundTrip - 400), 'timeAtX/xAtTime round-trip at the new zoom').toBeLessThan(1e-6)
    expect(Math.abs(mapping.tAt400 - mapping.t0 - 400 / mapping.pxPerSec), 'the bridge mapping reflects the committed pxPerSec (the ruler re-graduated)').toBeLessThan(1e-9)
  })
})