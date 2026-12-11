// CC-126.1 / CC-126.2 (L2): the bitmap-reset honesty fix (issue #126).
//
// The timeline canvas is content-sized and `renderer.resize()` assigns
// `target.width`/`target.height` — which RESETS the canvas bitmap EVEN WHEN the
// value is unchanged (empirically confirmed in Chromium 2026-12-11). Before
// this fix `resize()` dirtied NO layer, so the two Timeline.tsx paths that reset
// the bitmap without a full invalidation — the ResizeObserver host-resize path
// (the owner's sidebar-drag trigger) and the blocks-change path — left the
// cleared layers (ruler labels, waveform, snap, playhead) blank until the next
// pan/zoom. The fix makes `resize()` dirty ALL six layers, so the next coalesced
// frame repaints exactly what the reset cleared.
//
// This suite pins the RENDERER contract both paths rely on, through the injected
// canvas recorder double + manual rAF driver (the renderer.test.ts furniture).
// FROZEN-SAFE: it only ADDS legs — the CC-103.4 dirty-region legs, the
// widthAssigns accounting and the component recorder legs are untouched.
//
// SECURITY-03: all block text is synthetic (timelineBlocks); no canary renders.
import { describe, expect, test } from 'vitest'
import { createFakeRafs } from '../editor/helpers/fake-rafs'
import { createCanvasRecorder } from './helpers/canvas-recorder'
import { timelineBlocks } from './helpers/timeline-fixture'
import type { TimelineLayer, TimelineRenderState } from '@ui/timeline/renderer'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

/** LAYER_ORDER (renderer.ts:30) — the six always-on logical layers. */
const ALL_LAYERS: TimelineLayer[] = ['ruler', 'waveform', 'blocks', 'handles', 'playhead', 'snap']

async function makeRenderer() {
  const m = await import(/* @vite-ignore */ '@ui/timeline/renderer')
  const target = createCanvasRecorder()
  const rafs = createFakeRafs(0)
  const r = m.createTimelineRenderer({ target, rafs, palette: m.DEFAULT_TIMELINE_PALETTE })
  return { m, target, rafs, renderer: r }
}

function state(overrides: Partial<TimelineRenderState> = {}): TimelineRenderState {
  return {
    viewport: { t0: 0, pxPerSec: 100 },
    blocks: timelineBlocks(),
    selection: { anchorBlockId: 'blk_v2', focusBlockId: 'blk_v2' },
    focusBlockId: 'blk_v2',
    playhead: 4.2,
    loop: [1, 2.5],
    waveform: [],
    silence: [],
    snapIndicator: null,
    ghost: null,
    ...overrides,
  }
}

describe('CC-126.1: a bitmap-resetting resize() dirties every layer — the cleared ruler survives the next frame', () => {
  test('CC-126.1: after a clean render the dirty set is empty, and resize() re-dirties ALL six layers', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { renderer } = await makeRenderer()
    renderer.renderNow(state())
    expect(renderer.dirtyLayers(), 'a clean render leaves the dirty set empty').toEqual([])
    // The width/height assignment below RESETS the canvas bitmap — every layer
    // must be re-dirtied or the cleared layers stay blank (issue #126).
    renderer.resize(400, 100, 2)
    expect(renderer.dirtyLayers(), 'resize() re-dirties every layer the reset cleared').toEqual(ALL_LAYERS)
  })

  test('CC-126.1: a frame scheduled after resize() repaints the ruler — the canvas is NOT left blank', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { renderer, target, rafs } = await makeRenderer()
    renderer.renderNow(state())
    const rulerBefore = target.countFor('ruler')
    expect(rulerBefore, 'non-vacuity: the ruler drew on the first paint').toBeGreaterThan(0)
    renderer.resize(400, 100, 2) // the host-resize / blocks-change bitmap reset
    renderer.schedule()
    rafs.frame(16)
    expect(target.countFor('ruler'), 'the ruler layer repainted after the resize (not blank)').toBeGreaterThan(rulerBefore)
  })

  test('CC-126.1: the blocks-change composition — a partial invalidate then resize() still repaints the ruler', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { renderer, target, rafs } = await makeRenderer()
    renderer.renderNow(state())
    const rulerBefore = target.countFor('ruler')
    // The Timeline.tsx blocks-change shape: dirty blocks+handles ONLY, THEN
    // syncCanvasSize. resize()'s dirty-all must subsume the partial dirty so the
    // ruler/waveform/snap are not left cleared by the bitmap reset.
    renderer.invalidate('blocks')
    renderer.invalidate('handles')
    renderer.resize(400, 100, 2)
    renderer.schedule()
    rafs.frame(16)
    expect(target.countFor('ruler'), 'the ruler repainted even though only blocks/handles were dirtied first').toBeGreaterThan(rulerBefore)
  })
})

describe('CC-126.2: the fix is surgical — dirty-all coalesces into ONE rAF pass, no double repaint', () => {
  test('CC-126.2: resize() dirty-all + a concurrent invalidate + two schedules flush ONE pass and clear the dirty set', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const { renderer, rafs } = await makeRenderer()
    renderer.renderNow(state())
    const passesBefore = renderer.stats().passes
    renderer.resize(400, 100, 2) // dirty-all (the fix)
    renderer.invalidate('playhead') // a concurrent store event
    renderer.schedule()
    renderer.schedule()
    expect(rafs.pending(), 'the two schedules sit on a single pending frame').toBe(1)
    rafs.frame(16)
    expect(renderer.stats().passes, 'resize + invalidate + 2 schedules → exactly ONE flush').toBe(passesBefore + 1)
    expect(renderer.dirtyLayers(), 'the dirty set clears on flush').toEqual([])
  })
})