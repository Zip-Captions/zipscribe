// ADVERSARY unit-122 (#95) — the origin-scoped deferral fix (builder tip
// 478634a) attacked at L2 (jsdom), with the observability the frozen suites'
// furniture already provides: the injected `createTarget` seam + a manual rAF
// driver + the registry command seam. Every leg below is a GREEN PIN encoding
// one attack from the adversary brief; a leg that reddens means the pinned
// behavior broke (for a finding, the leg would be re-pointed as `test.fails`
// per the eb37cb5 convention — none was needed: every attack HELD).
//
// What the fix under attack does (src/ui/timeline/Timeline.tsx):
//  - `timeline.zoom-in/out` handlers arm `bundle.deferViewportCommit = true`;
//    the synchronous `viewport.set` inside `zoomIn()`/`zoomOut()` fires
//    `onViewport`, which consumes the flag: deferred path = `sizeSyncPending`
//    + invalidate + requestFrame + BATCHED bump (no flushSync, no realloc in
//    the keydown task). The rAF frame callback consumes `sizeSyncPending` →
//    `syncCanvasSize()` (the dpr-scaled backing-store realloc) right before
//    `renderNow`.
//  - EVERY other viewport change (wheel pan, ⌘+wheel zoom, ⌘0 fit,
//    programmatic) keeps the byte-identical synchronous commit
//    (`syncCanvasSize()` + `flushSync` bump) — the frozen perf gate's
//    wheelPan/wheelZoom categories measure input→state there.
//
// Observability instrument (new here): a Proxy around the canvas recorder
// that COUNTS `width` assignments — `renderer.resize` is the ONLY writer of
// `target.width`, so one count == one backing-store re-derivation
// (`syncCanvasSize`). That makes the synchronous-vs-deferred boundary
// directly observable: a sync commit re-derives INSIDE the event/call task
// (count moves before any frame flush); the deferred keydown path does not
// (count moves only when the coalesced frame runs).
//
// SECURITY-03: all block text synthetic (timelineBlocks()), no canary content
// rides any asserted surface.
// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { dispatchCommand } from '@ui/commands/registry'
import { getTimelinePanel } from '@ui/timeline/bridge-seam'
import { createTestApp } from '../../editor/helpers/editor-app'
import { sampleProject, SAMPLE_ASSET, block, word } from '../../editor/helpers/fixture-project'
import { createCanvasRecorder, type CanvasRecorder } from '../helpers/canvas-recorder'
import { timelineBlocks } from '../helpers/timeline-fixture'
import type { DrawTarget } from '@ui/timeline/renderer'
import type { TimelineViewport } from '@ui/timeline/viewport'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

/** Variable specifier: the frozen-suite mount style (vite:import-analysis must
 *  not resolve the panel module at transform time). */
const SPEC_TIMELINE = '@ui/timeline/Timeline'

/** The frozen suites' default viewport (1 s = 100 px). */
const INITIAL_VIEWPORT: TimelineViewport = { t0: 0, pxPerSec: 100 }
/** Multiplicative keyboard zoom step — viewport.ts ZOOM_KEY_FACTOR. */
const ZOOM_KEY_FACTOR = 1.5
/** Ctrl+wheel zoom step — Timeline.tsx WHEEL_ZOOM_STEP. */
const WHEEL_ZOOM_STEP = 1.1

interface CountingTarget {
  target: DrawTarget
  /** Backing-store re-derivations observed so far (`renderer.resize` writes
   *  `target.width` exactly once per `syncCanvasSize` call). */
  widthAssigns(): number
}

function createCountingTarget(recorder: CanvasRecorder): CountingTarget {
  let assigns = 0
  const target = new Proxy(recorder, {
    get(obj, prop) {
      return Reflect.get(obj, prop, obj)
    },
    set(obj, prop, value) {
      if (prop === 'width') assigns += 1
      return Reflect.set(obj, prop, value, obj)
    },
  }) as unknown as DrawTarget
  return { target, widthAssigns: () => assigns }
}

/** Content width `syncCanvasSize` derives: max(hostPx, ceil(duration · pps))
 *  clamped below BACKING_STORE_MAX_PX (never reached at these sizes). jsdom
 *  reports clientWidth 0 → hostPx floor 1; the content term dominates. */
function contentWidthAt(pxPerSec: number): number {
  return Math.max(1, Math.ceil(SAMPLE_ASSET.duration * pxPerSec))
}

interface Mounted {
  app: ReturnType<typeof createTestApp>['app']
  rafs: ReturnType<typeof createTestApp>['rafs']
  recorder: CanvasRecorder
  counter: CountingTarget
  panel: NonNullable<ReturnType<typeof getTimelinePanel>>
  canvas: HTMLCanvasElement
}

async function mount(): Promise<Mounted> {
  const t = createTestApp({ project: sampleProject({ blocks: timelineBlocks() }) })
  const { Timeline } = (await import(/* @vite-ignore */ SPEC_TIMELINE)) as typeof import('@ui/timeline/Timeline')
  const recorder = createCanvasRecorder()
  const counter = createCountingTarget(recorder)
  act(() => {
    render(<Timeline app={t.app} rafs={t.rafs} dpr={1} initialViewport={INITIAL_VIEWPORT} createTarget={() => counter.target} />)
  })
  const panel = getTimelinePanel()
  if (panel === null) throw new Error('the mounted panel did not register through the bridge seam')
  const canvas = screen.getByTestId('timeline-canvas') as HTMLCanvasElement
  return { app: t.app, rafs: t.rafs, recorder, counter, panel, canvas }
}

/** Drain every scheduled frame (the frozen CC-103.4 coalescing pattern). */
function flushFrames(rafs: Mounted['rafs']): void {
  while (rafs.pending() > 0) {
    act(() => {
      rafs.frame(16)
    })
  }
}

function pressKeydownZoom(dir: 'in' | 'out'): void {
  act(() => {
    dispatchCommand(dir === 'in' ? 'timeline.zoom-in' : 'timeline.zoom-out')
  })
}

function wheel(canvas: HTMLCanvasElement, init: WheelEventInit): void {
  act(() => {
    canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 400, clientY: 30, ...init }))
  })
}

/** A valid captions-import block for the 15–16 s gap (words per invariant 2). */
function extraBlock() {
  return block('blk_extra', 15.0, 16.0, 'SPK_1', [word('w1a', 15.0, 15.5), word('w1b', 15.5, 16.0)])
}

afterEach(() => {
  cleanup()
})

describe('ADVERSE-122: origin-scoped deferral — the keydown zoom commit defers, every other viewport change stays byte-identically synchronous', () => {
  test('ADVERSE-122.1a: 100 rapid alternating ⌘=/⌘− dispatches each commit EXACTLY once — the origin flag never accumulates into a double-commit', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, panel } = await mount()
    flushFrames(rafs)
    let commits = 0
    const unsubscribe = panel.viewport.subscribe(() => {
      commits += 1
    })
    try {
      let prev = panel.viewport.get()
      for (let i = 0; i < 100; i++) {
        const dir = i % 2 === 0 ? 'in' : 'out'
        pressKeydownZoom(dir)
        const now = panel.viewport.get()
        // Every dispatch commits: a new viewport object, exactly one step.
        expect(now, `dispatch ${i}: the commit landed (nothing dropped or queued)`).not.toBe(prev)
        const expected = prev.pxPerSec * (dir === 'in' ? ZOOM_KEY_FACTOR : 1 / ZOOM_KEY_FACTOR)
        expect(now.pxPerSec, `dispatch ${i}: pxPerSec commits exactly one zoom step`).toBeCloseTo(expected, 9)
        expect(commits, `dispatch ${i}: exactly ONE committed value change (the armed flag was consumed by THIS set, never accumulated)`).toBe(i + 1)
        prev = now
      }
      // Net-neutral end state (50 in / 50 out from 100).
      expect(panel.viewport.get(), 'net-neutral: 50 in / 50 out restores the baseline').toEqual({ t0: 0, pxPerSec: 100 })
    } finally {
      unsubscribe()
    }
    expect(app.history.undoCount(), 'FR-122.4: the 100 keydown commits stay outside history').toBe(0)
  })

  test('ADVERSE-122.1b: the wheel IMMEDIATELY after 100 keydown zooms takes the SYNCHRONOUS path — the flag never leaks into a LATER commit', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel, canvas } = await mount()
    flushFrames(rafs)
    for (let i = 0; i < 100; i++) pressKeydownZoom(i % 2 === 0 ? 'in' : 'out')
    flushFrames(rafs)
    expect(counter.widthAssigns(), 'the 100 coalesced keydown zooms re-derive the backing store exactly ONCE (in the frame, not per press)').toBe(2)
    // The wheel must now commit SYNCHRONOUSLY: the re-derivation lands inside
    // the wheel event task, before any frame flush. A leaked/accumulated flag
    // would defer it and leave the canvas stale here.
    const before = counter.widthAssigns()
    wheel(canvas, { deltaY: -120, ctrlKey: true })
    const pps = panel.viewport.get().pxPerSec
    expect(pps, 'the ⌘+wheel zoom committed').toBeCloseTo(100 * WHEEL_ZOOM_STEP, 9)
    expect(counter.widthAssigns() - before, 'the SYNCHRONOUS path re-derived the backing store inside the wheel task').toBe(1)
    expect(panel.viewport.get().pxPerSec, 'the state did not move again after the task').toBeCloseTo(100 * WHEEL_ZOOM_STEP, 9)
    flushFrames(rafs)
    expect(app.history.undoCount(), 'FR-122.4: still outside history').toBe(0)
  })

  test('ADVERSE-122.1c: ⌘0 (zoom-fit) and a PROGRAMMATIC zoomIn do NOT arm the flag — both commit synchronously (backing store re-derived inside the call task)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel } = await mount()
    flushFrames(rafs)
    // ⌘0 fit — the handler does not arm the deferral flag.
    const beforeFit = counter.widthAssigns()
    act(() => {
      dispatchCommand('timeline.zoom-fit')
    })
    const fitPps = panel.viewport.get().pxPerSec
    expect(fitPps, 'the fit committed the width/duration zoom').toBeCloseTo(800 / SAMPLE_ASSET.duration, 9)
    expect(counter.widthAssigns() - beforeFit, '⌘0 took the SYNCHRONOUS path — the re-derivation ran inside the dispatch task').toBe(1)
    flushFrames(rafs)
    // Programmatic zoomIn (the controller method, NOT the command handler).
    const beforeProg = counter.widthAssigns()
    act(() => {
      panel.controller.zoomIn()
    })
    const progPps = panel.viewport.get().pxPerSec
    expect(progPps, 'the programmatic zoom committed one step').toBeCloseTo(fitPps * ZOOM_KEY_FACTOR, 9)
    expect(counter.widthAssigns() - beforeProg, 'the programmatic path took the SYNCHRONOUS commit — deferral is origin-scoped to the handlers').toBe(1)
    expect(app.history.undoCount(), 'FR-122.4: outside history').toBe(0)
  })

  test('ADVERSE-122.2a: wheel PAN keeps the byte-identical synchronous commit — the re-derivation runs inside the wheel task, exactly once (no frame-time double)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel, canvas } = await mount()
    flushFrames(rafs)
    const t0Before = panel.viewport.get().t0
    const before = counter.widthAssigns()
    wheel(canvas, { deltaY: 120 })
    expect(panel.viewport.get().t0, 'the pan committed t0 synchronously').not.toBe(t0Before)
    expect(panel.viewport.get().pxPerSec, 'the pan never touches the zoom').toBe(100)
    expect(counter.widthAssigns() - before, 'the SYNCHRONOUS path re-derived inside the wheel task (identical dims — the cheap honest path)').toBe(1)
    expect(rafs.pending(), 'the coalesced frame is still scheduled').toBe(1)
    flushFrames(rafs)
    expect(counter.widthAssigns() - before, 'the frame does NOT re-derive a pan — sizeSyncPending was never armed (exactly one re-derivation total)').toBe(1)
    expect(app.history.undoCount(), 'FR-122.4: outside history').toBe(0)
  })

  test('ADVERSE-122.2b: ⌘+wheel ZOOM keeps the synchronous commit — the canvas truth (CSS width + backing store) is re-derived BEFORE the event task returns', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel, canvas } = await mount()
    flushFrames(rafs)
    const before = counter.widthAssigns()
    wheel(canvas, { deltaY: -120, ctrlKey: true })
    const pps = panel.viewport.get().pxPerSec
    expect(pps, 'the ⌘+wheel zoom committed').toBeCloseTo(100 * WHEEL_ZOOM_STEP, 9)
    expect(counter.widthAssigns() - before, 'the SYNCHRONOUS path re-derived inside the wheel task').toBe(1)
    // The falsifiability hook: a future "defer everything" regression would
    // leave the canvas stale here (the re-derivation would only land in the
    // frame) — this leg reddens on it.
    expect(canvas.style.width, 'the content-sized host CSS width tracks the new pxPerSec SYNCHRONOUSLY').toBe(`${contentWidthAt(pps)}px`)
    flushFrames(rafs)
    expect(counter.widthAssigns() - before, 'exactly one re-derivation — the frame does not repeat a synchronous commit').toBe(1)
    expect(app.history.undoCount(), 'FR-122.4: outside history').toBe(0)
  })

  test('ADVERSE-122.3: the keydown zoom defers the re-derivation OFF the input task — after the dispatch task returns the canvas is STALE; the coalesced frame establishes it exactly once', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel, canvas } = await mount()
    flushFrames(rafs)
    const before = counter.widthAssigns()
    pressKeydownZoom('in')
    // FR-122.1(a): the state move is synchronous — the bridge-visible pxPerSec
    // moved when the dispatch returned…
    expect(panel.viewport.get().pxPerSec, 'the state moved inside the dispatch task').toBeCloseTo(100 * ZOOM_KEY_FACTOR, 9)
    // …but the backing-store re-derivation did NOT run in the task (FR-122.1:
    // it moved OFF the keydown task). This is the leg that reddens if the fix
    // is reverted to a synchronous keydown commit.
    expect(counter.widthAssigns() - before, 'the keydown task carried NO backing-store re-derivation').toBe(0)
    expect(canvas.style.width, 'the canvas host is still stale inside the task').toBe(`${contentWidthAt(100)}px`)
    // The coalesced frame truth-resets the canvas right before its paint.
    flushFrames(rafs)
    expect(counter.widthAssigns() - before, 'the frame re-derived EXACTLY once').toBe(1)
    expect(canvas.style.width, 'the canvas truth landed in the frame').toBe(`${contentWidthAt(100 * ZOOM_KEY_FACTOR)}px`)
    expect(app.history.undoCount(), 'FR-122.4: outside history').toBe(0)
  })

  test('ADVERSE-122.4: two zooms within one frame — ONE coalesced frame, ONE realloc, the canvas ends at the LATEST size', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel, canvas } = await mount()
    flushFrames(rafs)
    const before = counter.widthAssigns()
    const framesBefore = rafs.framesFlushed()
    pressKeydownZoom('in')
    pressKeydownZoom('in')
    expect(panel.viewport.get().pxPerSec, 'both presses committed').toBeCloseTo(100 * ZOOM_KEY_FACTOR ** 2, 9)
    expect(rafs.pending(), 'the second requestFrame COALESCED into the pending frame').toBe(1)
    flushFrames(rafs)
    expect(rafs.framesFlushed() - framesBefore, 'exactly ONE frame ran for both zooms').toBe(1)
    expect(counter.widthAssigns() - before, 'exactly ONE realloc for both zooms').toBe(1)
    expect(canvas.style.width, 'the canvas ends at the LATEST size').toBe(`${contentWidthAt(100 * ZOOM_KEY_FACTOR ** 2)}px`)
    expect(app.history.undoCount(), 'FR-122.4: outside history').toBe(0)
  })

  test('ADVERSE-122.5: a zoom while a frame is ALREADY pending — the pending frame consumes the pending size-sync (the truth-reset runs exactly once)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel, canvas } = await mount()
    // NO flush: the mount effect's initial paint frame is still pending.
    expect(rafs.pending(), 'precondition: the mount frame is pending').toBe(1)
    const before = counter.widthAssigns()
    pressKeydownZoom('in')
    expect(panel.viewport.get().pxPerSec, 'the state moved').toBeCloseTo(100 * ZOOM_KEY_FACTOR, 9)
    expect(rafs.pending(), 'the zoom coalesced into the pending frame (no second frame)').toBe(1)
    expect(counter.widthAssigns() - before, 'the task carried no re-derivation').toBe(0)
    const framesBefore = rafs.framesFlushed()
    act(() => {
      rafs.frame(16)
    })
    expect(rafs.framesFlushed() - framesBefore, 'the pending frame ran once').toBe(1)
    expect(counter.widthAssigns() - before, 'the pending frame consumed the size-sync EXACTLY once').toBe(1)
    expect(canvas.style.width, 'the canvas truth landed in the pending frame').toBe(`${contentWidthAt(100 * ZOOM_KEY_FACTOR)}px`)
    expect(app.history.undoCount(), 'FR-122.4: outside history').toBe(0)
  })

  test('ADVERSE-122.6: unmount between the zoom and the frame — dispose cancels the frame and nulls the size-sync; no crash, no realloc-after-unmount', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel, canvas } = await mount()
    flushFrames(rafs)
    const before = counter.widthAssigns()
    pressKeydownZoom('in')
    expect(rafs.pending(), 'precondition: the deferred frame is pending').toBe(1)
    // Unmount before the frame runs.
    cleanup()
    expect(rafs.pending(), 'dispose CANCELLED the pending frame').toBe(0)
    expect(getTimelinePanel(), 'the bridge-seam registration is gone').toBeNull()
    // The pre-unmount press already moved the state (synchronous commit —
    // FR-122.1(a)); the post-unmount dispatch must change NOTHING.
    const afterUnmountPress = panel.viewport.get().pxPerSec
    expect(afterUnmountPress, 'the pre-unmount keydown press committed').toBeCloseTo(100 * ZOOM_KEY_FACTOR, 9)
    act(() => {
      dispatchCommand('timeline.zoom-in')
    })
    expect(panel.viewport.get().pxPerSec, 'the post-unmount dispatch changed nothing (handlers unregistered — registry no-op)').toBe(afterUnmountPress)
    expect(counter.widthAssigns() - before, 'NO realloc after unmount — the cancelled frame never ran the size-sync').toBe(0)
    expect(canvas.style.width, 'the canvas host kept its pre-unmount truth').toBe(`${contentWidthAt(100)}px`)
    expect(app.history.undoCount(), 'FR-122.4: outside history').toBe(0)
  })

  test('ADVERSE-122.7: a STORE change (blocks import) while a deferred zoom is pending — the onStore path stays synchronous and unaffected; the total realloc accounting matches the pre-fix behavior', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, canvas } = await mount()
    flushFrames(rafs)
    const before = counter.widthAssigns()
    pressKeydownZoom('in')
    expect(app.history.undoCount(), 'the keydown zoom itself adds no history step').toBe(0)
    // The store commit fires onStore, whose blocks-change branch re-derives
    // the canvas SYNCHRONOUSLY inside the import task (untouched by the fix).
    act(() => {
      const reject = app.dispatch('captions-import', { blocks: [extraBlock()], replace: false })
      if (reject !== null) throw new Error(`import rejected: ${reject.code}`)
    })
    expect(counter.widthAssigns() - before, 'the onStore path re-derived SYNCHRONOUSLY inside the import task (at the zoomed pxPerSec)').toBe(1)
    expect(canvas.style.width, 'the canvas already shows the zoomed truth before any frame').toBe(`${contentWidthAt(100 * ZOOM_KEY_FACTOR)}px`)
    // The pending frame then consumes the zoom's size-sync — an identical-
    // dimension re-derivation (the cheap honest path). Pre-fix accounting:
    // zoom-onViewport sync + onStore sync = 2; post-fix: onStore + frame = 2.
    flushFrames(rafs)
    expect(counter.widthAssigns() - before, 'the frame re-derivation is the second (and last) — same total as the pre-fix path').toBe(2)
    expect(canvas.style.width, 'the end truth is the zoomed content width').toBe(`${contentWidthAt(100 * ZOOM_KEY_FACTOR)}px`)
    expect(app.history.undoCount(), 'the import command carries its own PRE-EXISTING history step (unchanged by the fix)').toBe(1)
  })

  test('ADVERSE-122.8: state-move observability — after a keydown dispatch returns the bridge-visible pxPerSec has ALREADY moved (no frame wait); the deferred bump never delays or duplicates the move', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, panel } = await mount()
    flushFrames(rafs)
    const commits: TimelineViewport[] = []
    const unsubscribe = panel.viewport.subscribe((v) => {
      commits.push(v)
    })
    try {
      pressKeydownZoom('in')
      // Read the moment the dispatch task returns — NO frame has run since.
      expect(panel.viewport.get().pxPerSec, 'the state move is synchronous (viewport.set: current BEFORE listeners)').toBeCloseTo(100 * ZOOM_KEY_FACTOR, 9)
      expect(commits.length, 'the listener loop ran synchronously inside the dispatch').toBe(1)
      flushFrames(rafs)
      expect(panel.viewport.get().pxPerSec, 'the frame did NOT move the state again').toBeCloseTo(100 * ZOOM_KEY_FACTOR, 9)
      expect(commits.length, 'exactly one committed value for the whole keydown → frame window').toBe(1)
      // The synchronous paths move the state the same way (frozen-gate predicate).
      expect(app.history.undoCount(), 'FR-122.4: outside history').toBe(0)
    } finally {
      unsubscribe()
    }
  })

  test('ADVERSE-122.9: FR-122.4 — viewport commits on BOTH paths (deferred keydown + synchronous wheel/fit/programmatic) add NO undo step', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel, canvas } = await mount()
    flushFrames(rafs)
    // The keydown (deferred) path: 20 presses.
    for (let i = 0; i < 20; i++) pressKeydownZoom(i % 2 === 0 ? 'in' : 'out')
    expect(app.history.undoCount(), 'the 20 deferred keydown commits add no step').toBe(0)
    flushFrames(rafs)
    // The synchronous paths, one by one.
    wheel(canvas, { deltaY: -120, ctrlKey: true })
    expect(app.history.undoCount(), 'the ⌘+wheel commit adds no step').toBe(0)
    wheel(canvas, { deltaY: 120 })
    expect(app.history.undoCount(), 'the wheel-pan commit adds no step').toBe(0)
    act(() => {
      dispatchCommand('timeline.zoom-fit')
    })
    expect(app.history.undoCount(), 'the ⌘0 fit commit adds no step').toBe(0)
    act(() => {
      panel.controller.zoomIn()
    })
    expect(app.history.undoCount(), 'the programmatic commit adds no step').toBe(0)
    expect(counter.widthAssigns(), 'sanity: the runs above really re-derived the backing store').toBeGreaterThan(2)
  })

  test('ADVERSE-122.10: an UNFLUSHED keydown zoom does not leak the flag into a LATER fit or programmatic commit — both stay synchronous, and the frame lands on the latest truth', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { app, rafs, counter, panel, canvas } = await mount()
    flushFrames(rafs)
    const before = counter.widthAssigns()
    pressKeydownZoom('in') // deferred; size-sync still pending, frame pending
    // ⌘0 fit right after — must take the SYNCHRONOUS path (the flag was
    // consumed by the zoom's own onViewport; it never leaks).
    act(() => {
      dispatchCommand('timeline.zoom-fit')
    })
    const fitPps = panel.viewport.get().pxPerSec
    expect(counter.widthAssigns() - before, 'the fit re-derived SYNCHRONOUSLY (no leak from the pending keydown zoom)').toBe(1)
    expect(canvas.style.width, 'the canvas shows the fit truth before any frame').toBe(`${contentWidthAt(fitPps)}px`)
    // Programmatic zoomIn right after — also synchronous.
    act(() => {
      panel.controller.zoomIn()
    })
    const finalPps = panel.viewport.get().pxPerSec
    expect(finalPps, 'the programmatic zoom committed one step from the fit').toBeCloseTo(fitPps * ZOOM_KEY_FACTOR, 9)
    expect(counter.widthAssigns() - before, 'the programmatic commit re-derived SYNCHRONOUSLY').toBe(2)
    // The frame then consumes the keydown zoom's size-sync — identical dims
    // (the viewport moved on to the fit/programmatic truth) — the cheap path.
    flushFrames(rafs)
    expect(counter.widthAssigns() - before, 'the frame re-derivation is the third and last').toBe(3)
    expect(canvas.style.width, 'the end truth is the latest committed zoom').toBe(`${contentWidthAt(finalPps)}px`)
    expect(app.history.undoCount(), 'FR-122.4: outside history').toBe(0)
  })
})