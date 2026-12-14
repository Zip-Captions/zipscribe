// Real-browser evidence for issue #126 (ruler time labels vanish). The PROOF of
// the fix lives in the deterministic L2 suite (tests/unit/timeline/ruler-repaint.test.ts),
// which owns the CC-126.1/CC-126.2 credit; this spec is deliberately PROSE-titled so it
// does NOT lead-cite and the criteria stay vitest-creditable rather than gated on the heavy
// chromium sweep (the unit-127 credit-traceability lesson).
//
// Mechanism: `renderer.resize()` assigns canvas.width/height, which RESETS the canvas
// bitmap. The Timeline.tsx blocks-change path dirties blocks+handles and THEN calls
// syncCanvasSize (the reset); before the fix the ruler/waveform/snap/playhead were left
// cleared and unpainted. The fix makes resize() dirty ALL layers so the next frame repaints
// them. The blocks-change reset runs SYNCHRONOUSLY inside the store flush, so the pixel
// readback below is race-free (the async ResizeObserver host-resize path shares the same
// resize() choke point — its mechanism is proven by the L2 legs, its user-visible form by
// the CC-126.3 owner check).
//
// Signal: the ruler paints a full-width opaque background and ONLY the ruler layer paints
// the top LANES.ruler (24) band (the playhead starts at y = lanes.ruler), so the band's
// non-transparent pixel count is a clean "did the ruler repaint" signal. RED before the fix:
// after the blocks change the band reads 0 and the poll times out.
//
// All seeded content is synthetic (SECURITY-03); assertions are counts only.
import { expect, test, type Page } from '@playwright/test'
import { MEDIA_ASSET } from '../../tests/unit/workbench/helpers/fake-engine'
import { SAMPLE_SPEAKERS } from '../../tests/unit/editor/helpers/fixture-project'
import { constraintBlocks, timelineBlocks } from '../../tests/unit/timeline/helpers/timeline-fixture'

const SRC = '/fixtures/speech-2min.mp4'

interface EditorBridge {
  openProjectWithMedia(asset: unknown, srcUrl: string): void
  command(id: string, payload?: unknown): { code: string } | null
  getEditorState(): { playhead: number; playing: boolean; blockCount: number; videoReady: boolean }
}
interface TimelineBridge {
  getTimelineState(): { blockCount: number }
}

async function importBlocks(page: Page, blocks: unknown[]): Promise<void> {
  await page.evaluate(
    ([b, speakers]) => {
      const bridge = (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge
      if (!bridge) throw new Error('editor bridge gone')
      const reject = bridge.command('captions-import', { blocks: b, speakers, replace: true })
      if (reject !== null) throw new Error(`import rejected: ${reject.code}`)
    },
    [blocks, SAMPLE_SPEAKERS] as const,
  )
}

async function boot(page: Page, blocks: unknown[]): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => Boolean(window.__zipEditorBridge), undefined, { timeout: 20_000 })
  await page.evaluate(([asset, src]) => (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge?.openProjectWithMedia(asset, src), [MEDIA_ASSET, SRC] as const)
  await page.waitForFunction(() => (window as unknown as { __zipEditorBridge?: EditorBridge }).__zipEditorBridge?.getEditorState().videoReady === true, undefined, { timeout: 20_000 })
  await importBlocks(page, blocks)
  await page.waitForFunction(() => Boolean(window.__zipTimelineBridge), undefined, { timeout: 20_000 })
}

/** Non-transparent pixel count in the ruler band (top LANES.ruler=24 CSS px). Only the
 *  ruler layer paints this band, so it is a clean "did the ruler repaint" signal. */
async function rulerInk(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector('[data-testid="timeline-canvas"]')
    if (!(canvas instanceof HTMLCanvasElement)) return -1
    const ctx = canvas.getContext('2d')
    if (ctx === null) return -1
    const dpr = window.devicePixelRatio || 1
    const bandH = Math.max(1, Math.ceil(24 * dpr))
    const w = Math.min(canvas.width, 2000)
    if (w <= 0 || canvas.height < bandH) return -1
    const data = ctx.getImageData(0, 0, w, bandH).data
    let ink = 0
    for (let i = 3; i < data.length; i += 4) if ((data[i] ?? 0) > 0) ink += 1
    return ink
  })
}

async function blockCount(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __zipTimelineBridge?: TimelineBridge }).__zipTimelineBridge?.getTimelineState().blockCount ?? -1)
}

test.describe('ruler labels survive a bitmap-resetting size sync (issue #126) — real-browser evidence', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('a blocks-set change resets the canvas but the ruler is repainted, not left blank', async ({ page }) => {
    test.setTimeout(120_000)
    await boot(page, timelineBlocks())
    await expect(page.getByTestId('timeline-canvas')).toBeVisible({ timeout: 10_000 })
    // Baseline: the always-on ruler is painted on the populated project.
    await expect.poll(async () => rulerInk(page), { timeout: 10_000, message: 'ruler painted before the blocks change' }).toBeGreaterThan(0)
    // The blocks-change path: dirty blocks+handles THEN syncCanvasSize (the bitmap reset,
    // synchronous in the store flush). Non-vacuity: the import lands (block set changed).
    await importBlocks(page, constraintBlocks())
    await expect.poll(async () => blockCount(page), { timeout: 5_000, message: 'the blocks change landed' }).toBe(3)
    // The fix: resize()'s dirty-all repaints the ruler — RED before the fix, where the
    // cleared band stays blank (only blocks+handles repaint).
    await expect.poll(async () => rulerInk(page), { timeout: 10_000, message: 'ruler repainted after the blocks change' }).toBeGreaterThan(0)
  })
})