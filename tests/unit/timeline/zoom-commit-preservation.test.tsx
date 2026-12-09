// CC-122.2 (L2, jsdom): zoom-commit PRESERVATION pins for unit-122 — the
// commit path (command dispatch → controller.zoomIn/Out → viewport.set →
// onViewport) must keep every frozen behavior while the builder moves the
// backing-store re-derivation and the panel React bump OFF the keydown task
// (FR-122.1). These legs PIN, they do not fix: every one of them is GREEN
// before the builder (RED-before prediction: all green — the spec's
// preservation legs) and must stay green after it.
//
// What each leg pins:
//  1. a 20-press ⌘=/⌘− sequence through the registry command seam commits
//     pxPerSec on EVERY press (exactly one committed value change per
//     dispatch — no dropped/queued input), monotone toward the clamp per
//     direction, net-neutral end state (frozen warmup discipline: half in,
//     half out), and stays outside history (FR-122.4);
//  2. ruler re-gradation: after the zoom + coalesced paint the ruler tick
//     derivation (renderer.ts drawRuler: step from TICK_STEPS at the
//     committed pxPerSec, tick x = timeToX(t, viewport)) reflects the new
//     pxPerSec — read through the recorder seam the frozen suites use;
//  3. canvas truth: after the zoom + frame flush the content-sized host's
//     backing width reflects the new pxPerSec (the realloc is "the canvas
//     truth-reset the next coalesced paint renders into" — FR-122.1(b));
//  4. parity: the identical 20-press sequence on a fresh mount commits the
//     identical {t0, pxPerSec} sequence (FR-122.2 — the golden table pins the
//     pure math; this pins the COMMIT path end-to-end at L2).
//
// Furniture mirrors the frozen timeline suites: createTestApp + the injected
// `createTarget` recorder seam + dispatchCommand through the registry (the
// command seam the frozen keyboard legs use). The mount omits `initialSize`
// DELIBERATELY: that activates the content-sized canvas host path
// (syncCanvasSize), which is the surface the builder's fix re-places. All
// block text synthetic (SECURITY-03) — timelineBlocks(), no canary.
// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { dispatchCommand } from '@ui/commands/registry'
import { getTimelinePanel } from '@ui/timeline/bridge-seam'
import { createTestApp } from '../editor/helpers/editor-app'
import { SAMPLE_ASSET, sampleProject } from '../editor/helpers/fixture-project'
import { createCanvasRecorder, type CanvasRecorder } from './helpers/canvas-recorder'
import { timelineBlocks } from './helpers/timeline-fixture'
import type { TimelineViewport } from '@ui/timeline/viewport'

// Variable specifier: the frozen-suite mount style (vite:import-analysis must
// not resolve the panel module at transform time; vitest resolves the alias
// at runtime).
const SPEC_TIMELINE = '@ui/timeline/Timeline'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

/** Multiplicative keyboard zoom step — viewport.ts ZOOM_KEY_FACTOR (the
 *  golden table pins the math; the factor itself is frozen there too). */
const ZOOM_KEY_FACTOR = 1.5
/** The frozen suites' default viewport (1 s = 100 px). */
const INITIAL_VIEWPORT: TimelineViewport = { t0: 0, pxPerSec: 100 }
/** 20 presses: [in, in, out, out] × 5 — every press commits (values stay
 *  inside [ZOOM_MIN, ZOOM_MAX] = [2, 1000] with room: 100 → 150 → 225 →
 *  back), each direction run is strictly monotone TOWARD its clamp, and the
 *  sequence is net-neutral (exact {t0: 0, pxPerSec: 100} at the end — the
 *  frozen warmup's "half in, half out, baseline restored" discipline). */
const ZOOM_SEQUENCE: ReadonlyArray<'in' | 'out'> = ['in', 'in', 'out', 'out', 'in', 'in', 'out', 'out', 'in', 'in', 'out', 'out', 'in', 'in', 'out', 'out', 'in', 'in', 'out', 'out']
/** renderer.ts TICK_STEPS — the ruler gradation table (drawRuler picks the
 *  first candidate with candidate·pxPerSec ≥ 60 px). */
const TICK_STEPS: readonly number[] = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600]

interface Mounted {
  app: ReturnType<typeof createTestApp>['app']
  rafs: ReturnType<typeof createTestApp>['rafs']
  recorder: CanvasRecorder
  panel: NonNullable<ReturnType<typeof getTimelinePanel>>
}

async function mount(): Promise<Mounted> {
  const t = createTestApp({ project: sampleProject({ blocks: timelineBlocks() }) })
  const { Timeline } = (await import(/* @vite-ignore */ SPEC_TIMELINE)) as typeof import('@ui/timeline/Timeline')
  const recorder = createCanvasRecorder()
  act(() => {
    render(<Timeline app={t.app} rafs={t.rafs} dpr={1} initialViewport={INITIAL_VIEWPORT} createTarget={() => recorder} />)
  })
  const panel = getTimelinePanel()
  if (panel === null) throw new Error('the mounted panel did not register through the bridge seam')
  return { app: t.app, rafs: t.rafs, recorder, panel }
}

/** Drain every scheduled frame (the frozen CC-103.4 coalescing pattern). */
function flushFrames(rafs: Mounted['rafs']): void {
  while (rafs.pending() > 0) {
    act(() => {
      rafs.frame(16)
    })
  }
}

function press(panel: Mounted['panel'], dir: 'in' | 'out'): void {
  act(() => {
    dispatchCommand(dir === 'in' ? 'timeline.zoom-in' : 'timeline.zoom-out')
  })
}

/** Ruler tick marks: drawRuler's fillRect(x, ruler − 6, 1, 6) ops. */
function tickXs(recorder: CanvasRecorder): number[] {
  return recorder
    .drawsFor('ruler')
    .filter((op) => op.op === 'fillRect' && op.args[1] === 18 && op.args[2] === 1 && op.args[3] === 6)
    .map((op) => op.args[0] as number)
}

/** drawRuler's step derivation: the first TICK_STEPS candidate whose span at
 *  the given pxPerSec reaches ≥ 60 px. */
function tickStepAt(pxPerSec: number): number {
  for (const candidate of TICK_STEPS) {
    if (candidate * pxPerSec >= 60) return candidate
  }
  return TICK_STEPS[TICK_STEPS.length - 1] as number
}

/** Content width syncCanvasSize derives: max(hostPx, ceil(duration · pps)),
 *  clamped below BACKING_STORE_MAX_PX (32000 at dpr 1 — never reached here). */
function contentWidthAt(pxPerSec: number): number {
  return Math.max(1, Math.ceil(SAMPLE_ASSET.duration * pxPerSec))
}

afterEach(() => {
  cleanup()
})

describe('CC-122.2: zoom-commit preservation (unit-122 pins — GREEN before AND after the fix)', () => {
  test('CC-122.2: a 20-press ⌘=/⌘− sequence commits pxPerSec on EVERY press — monotone toward the clamp per direction, exactly one committed value per dispatch, no dropped/queued input', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, panel } = await mount()
    flushFrames(rafs)
    const commits: TimelineViewport[] = []
    const unsubscribe = panel.viewport.subscribe((v) => {
      commits.push(v)
    })
    const values: number[] = []
    try {
      const initial = panel.viewport.get()
      let prev = initial
      for (let i = 0; i < ZOOM_SEQUENCE.length; i++) {
        const dir = ZOOM_SEQUENCE[i]
        if (dir === undefined) throw new Error('sequence shape')
        press(panel, dir)
        const now = panel.viewport.get()
        expect(now, `press ${i}: the dispatch committed a NEW viewport (nothing dropped or queued)`).not.toBe(prev)
        const expected = prev.pxPerSec * (dir === 'in' ? ZOOM_KEY_FACTOR : 1 / ZOOM_KEY_FACTOR)
        expect(now.pxPerSec, `press ${i}: pxPerSec commits exactly the one zoom step`).toBeCloseTo(expected, 9)
        expect(commits.length, `press ${i}: exactly ONE committed value change per dispatch`).toBe(i + 1)
        values.push(now.pxPerSec)
        prev = now
      }
      // Monotone toward the clamp per direction: every maximal run of same-
      // direction presses moves strictly toward that direction's clamp
      // (in-runs climb toward ZOOM_MAX, out-runs fall toward ZOOM_MIN).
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
      expect(panel.viewport.get(), 'net-neutral: half in, half out restores the baseline (frozen warmup discipline)').toEqual(initial)
    } finally {
      unsubscribe()
    }
    expect(app.history.undoCount(), 'FR-122.4: viewport commits stay outside history').toBe(0)
  })

  test('CC-122.2: ruler re-gradation — after the zoom + coalesced paint the ruler tick derivation reflects the new pxPerSec', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { rafs, panel, recorder } = await mount()
    flushFrames(rafs)
    const baseline = tickXs(recorder)
    expect(baseline.length, 'the baseline ruler drew ticks').toBeGreaterThan(1)
    const baselineSpacing = (baseline[1] as number) - (baseline[0] as number)
    expect(baselineSpacing, 'baseline gradation: TICK step 1 s at 100 px/s').toBeCloseTo(tickStepAt(100) * 100, 6)

    press(panel, 'in')
    expect(panel.viewport.get().pxPerSec, 'the state moved: 100 → 150 px/s').toBeCloseTo(150, 9)
    // The recorder accumulates across draws — clear so the extraction sees
    // ONLY the re-graded paint (the frozen CC-103.4 legs read the same
    // recorder; the invalidate() on the viewport change redraws every layer).
    recorder.clear()
    flushFrames(rafs)

    const regraded = tickXs(recorder)
    expect(regraded, 'the ruler re-graduated: tick positions moved').not.toEqual(baseline)
    const step = tickStepAt(150)
    expect(step, 'the gradation table picks the 0.5 s step at 150 px/s').toBe(0.5)
    for (let i = 1; i < regraded.length; i++) {
      expect((regraded[i] as number) - (regraded[i - 1] as number), `tick gap ${i}: spacing = step · committed pxPerSec`).toBeCloseTo(step * 150, 6)
    }
    expect(regraded[0] as number, 'the first tick sits inside the first gap').toBeGreaterThanOrEqual(0)
    expect(regraded[0] as number).toBeLessThan(step * 150)
  })

  test('CC-122.2: canvas truth — after the zoom + frame flush the content-sized host backing width reflects the new pxPerSec', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { rafs, panel, recorder } = await mount()
    flushFrames(rafs)
    const canvas = screen.getByTestId('timeline-canvas')
    expect(recorder.width, 'baseline backing width = ceil(duration · 100 px/s)').toBe(contentWidthAt(100))

    press(panel, 'in')
    expect(panel.viewport.get().pxPerSec, 'the state moved before the paint').toBeCloseTo(150, 9)
    // The coalesced paint renders INTO the truth-reset — whatever side of the
    // frame callback the re-derivation lives on (FR-122.1(b)), the flush
    // lands it before the assertion.
    flushFrames(rafs)
    expect(recorder.width, 'backing width = ceil(duration · 150 px/s) at the new zoom').toBe(contentWidthAt(150))
    expect(canvas.style.width, 'the content-sized host CSS width tracks the same derivation').toBe(`${contentWidthAt(150)}px`)

    press(panel, 'out')
    flushFrames(rafs)
    expect(recorder.width, 'zooming back out restores the baseline backing width').toBe(contentWidthAt(100))
  })

  test('CC-122.2: identical input sequence → identical committed {t0, pxPerSec} (commit-path parity pin, FR-122.2)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const runSequence = async (): Promise<Array<{ t0: number; pxPerSec: number }>> => {
      const { rafs, panel } = await mount()
      flushFrames(rafs)
      const outputs: Array<{ t0: number; pxPerSec: number }> = []
      for (const dir of ZOOM_SEQUENCE) {
        press(panel, dir)
        const now = panel.viewport.get()
        outputs.push({ t0: now.t0, pxPerSec: now.pxPerSec })
      }
      cleanup()
      return outputs
    }
    const first = await runSequence()
    const second = await runSequence()
    expect(first.length, 'the sequence captured 20 committed viewports').toBe(20)
    expect(second, 'the COMMIT path is deterministic: identical sequence → identical committed {t0, pxPerSec}').toEqual(first)
    expect(first[first.length - 1], 'net-neutral end state (exact — the anchor math round-trips)').toEqual({ t0: 0, pxPerSec: 100 })
  })
})