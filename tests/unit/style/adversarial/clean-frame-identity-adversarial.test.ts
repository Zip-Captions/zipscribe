// ADVERSARY unit-208 — the FR-208.2 clean-frame identity under geometry
// stress (issue #56, spec Risks: "clean-frame hash definition"). The
// builder's claim: the hidden (⌘\) frame is BYTE-IDENTICAL to the
// no-visible-cues frame — the renderer's clear + early-return path
// (caption-renderer.ts renderNow: setTransform identity → clearRect →
// setTransform dpr → `isVisible` false → return), "never a half-drawn
// state". The L5 pin (preview-style-sync.spec.ts CC-208.2) proves the hash
// equality at ONE viewport. These legs attack the geometry interaction the
// pin leaves open:
//
//   - op-level identity: the hidden frame's canvas-operation sequence is
//     EXACTLY the no-visible-cues frame's sequence (the L2 proxy for
//     byte-identity — same ops, same clearRect dims, no ink ops);
//   - a resize to a DIFFERENT geometry/DPR while hidden (apply()/resize
//     through the overlay layer) paints NOTHING — the clean frame survives
//     the geometry change at the new backing-store dims;
//   - the layer-level `fitTo`/`redraw` path while hidden repaints the clean
//     frame only (the FR-208.1 trigger and the ResizeObserver path both run
//     through the same gate).
//
// The oplog fake records every canvas method call WITH its arguments — a
// drawn frame's ink ops (fillText/strokeText/fill/stroke) are observable,
// and clearRect's args pin the backing-store dims (width·dpr).
// SECURITY-03: the fixture blocks carry BENIGN text (no canary) — a failing
// oplog diff must never print transcript content.
// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createCaptionOverlayRenderer } from '@ui/canvas/caption-renderer'
// Relative import (not the `@ui/…` alias): the frozen ambient d.ts
// (unit102-api-contract.d.ts) types the CONTRACT surface only — the layer
// FACTORY is implementation-side (tests/unit/editor/overlay.test.ts precedent).
import { createOverlayLayer } from '../../../../src/ui/canvas/overlay'
import { block, word } from '../../editor/helpers/fixture-project'
import type { CaptionBlock, Project } from '@engine/model'

interface OplogCtx {
  ctx: CanvasRenderingContext2D
  ops: string[]
}

function oplogCtx(): OplogCtx {
  const ops: string[] = []
  const rec =
    (name: string) =>
    (...args: unknown[]): void => {
      ops.push(`${name}(${args.map(String).join(',')})`)
    }
  const ctx = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
    direction: 'ltr',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineJoin: 'miter',
    save: rec('save'),
    restore: rec('restore'),
    beginPath: rec('beginPath'),
    moveTo: rec('moveTo'),
    lineTo: rec('lineTo'),
    arcTo: rec('arcTo'),
    closePath: rec('closePath'),
    fill: rec('fill'),
    stroke: rec('stroke'),
    fillRect: rec('fillRect'),
    clearRect: rec('clearRect'),
    setTransform: rec('setTransform'),
    fillText: rec('fillText'),
    strokeText: rec('strokeText'),
    measureText: (text: string): { width: number } => ({ width: text.length * 8 }),
  } as unknown as CanvasRenderingContext2D
  return { ctx, ops }
}

/** Benign project — same cue geometry as sampleProject (blk_b 3.0–5.0),
 *  NO canary text (a failing oplog diff must stay SECURITY-03 clean). */
function benignProject(): Project {
  const blocks: CaptionBlock[] = [
    block('blk_a', 0.5, 2.5, 'SPK_1', [word('alpha', 0.5, 1.2), word('beta', 1.3, 1.9), word('gamma', 2.0, 2.5)]),
    block('blk_b', 3.0, 5.0, 'SPK_2', [word('delta', 3.0, 4.1), word('echo', 4.2, 5.0)]),
    block('blk_c', 6.25, 7.75, 'SPK_1', [word('foxtrot', 6.25, 7.0), word('golf', 7.1, 7.75)]),
  ]
  return {
    id: 'proj_adv208',
    name: 'adversary fixture',
    schemaVersion: 1,
    asset: { id: 'a', name: 'v.mp4', kind: 'video', container: 'mp4', audioCodec: 'aac', videoCodec: 'h264', duration: 120, width: 1280, height: 720, fps: 25, fingerprint: { name: 'v', size: 1, durationMs: 120000, sampleHashes: ['h1', 'h2', 'h3'] } },
    blocks,
    captionOrigin: 'none',
    translations: [],
    speakers: [],
    speakerSource: 'none',
    language: 'en',
    modelId: null,
    style: {
      fontFamily: 'Inter',
      fontWeight: 400,
      fontSizePct: 8,
      textTransform: 'none',
      color: '#e8eaed',
      highlightColor: '#4c8dff',
      outlineColor: '#0d0f12',
      outlineWidth: 2,
      backgroundOpacity: 0,
      position: 'bottom',
      marginVPct: 6,
      alignment: 'center',
      maxLinesPerBlock: 2,
      highlightMode: 'none',
      showSpeakerBar: false,
    },
    outputAspect: 'source',
    transcription: 'none',
    updatedAt: 0,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('ADVERSARY unit-208 — the hidden frame IS the no-visible-cues frame, at every geometry', () => {
  test('ADVERSE-208.6a: the hidden frame is OP-IDENTICAL to the no-visible-cues frame (the clean-frame definition at the op level)', () => {
    const { ctx, ops } = oplogCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx)
    const host = document.createElement('div')
    document.body.append(host)
    let visible = true
    const renderer = createCaptionOverlayRenderer({ host, speakerPalette: () => [], isVisible: () => visible })
    const project = benignProject()

    renderer.resize({ x: 0, y: 0, width: 640, height: 360 }, 1)
    // The REFERENCE clean frame: visible mode, playhead before cue 1
    // (0.05 < 0.5) — the renderer's `visible.length === 0` early-return.
    renderer.render(0.05, project)
    const cleanOps = [...ops]
    expect(cleanOps.join('|'), 'sanity: the no-cues frame is clear + transform only — no ink').not.toContain('fillText')

    // A drawn frame for contrast — ink ops present.
    renderer.render(4.0, project)
    expect(ops.join('|'), 'sanity: the parked cue draws ink').toContain('fillText')

    // The hidden frame at the SAME playhead must equal the reference exactly.
    ops.length = 0
    visible = false
    renderer.render(4.0, project)
    expect(ops, 'the hidden frame is op-identical to the no-visible-cues frame — the clear + early-return path, never a half-draw').toEqual(cleanOps)
  })

  test('ADVERSE-208.6b: hidden + resize to a DIFFERENT geometry/DPR paints NOTHING — apply()/resize keeps the clean frame at the new backing-store dims', () => {
    const { ctx, ops } = oplogCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx)
    const host = document.createElement('div')
    document.body.append(host)
    let visible = true
    const renderer = createCaptionOverlayRenderer({ host, speakerPalette: () => [], isVisible: () => visible })
    const project = benignProject()

    renderer.resize({ x: 0, y: 0, width: 640, height: 360 }, 1)
    renderer.render(4.0, project)
    expect(ops.join('|'), 'sanity: drawn at the first geometry').toContain('fillText')

    // Hide, then resize to a different viewport AND DPR (the L5 pin's
    // single-viewport gap): resize() → renderNow() must land on the clean
    // frame at the NEW backing-store dims (1280·2 × 720·2).
    ops.length = 0
    visible = false
    renderer.resize({ x: 0, y: 0, width: 1280, height: 720 }, 2)
    expect(ops, 'the resize-while-hidden frame is the clean sequence at the new dims — nothing painted').toEqual([
      'setTransform(1,0,0,1,0,0)',
      'clearRect(0,0,2560,1440)',
      'setTransform(2,0,0,2,0,0)',
    ])
    expect(ops.join('|'), 'no ink ops at the new geometry').not.toContain('fillText')

    // A further render while hidden stays clean at the new dims.
    ops.length = 0
    renderer.render(4.0, project)
    expect(ops).toEqual(['setTransform(1,0,0,1,0,0)', 'clearRect(0,0,2560,1440)', 'setTransform(2,0,0,2,0,0)'])

    // Showing again resumes ink at the new geometry.
    ops.length = 0
    visible = true
    renderer.render(4.0, project)
    expect(ops.join('|'), 'showing redraws the cue at the new geometry').toContain('fillText')
  })

  test('ADVERSE-208.6c: layer-level fitTo (apply) + redraw while hidden repaint the CLEAN frame only — the geometry change runs through the same gate', () => {
    const { ctx, ops } = oplogCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctx)
    const host = document.createElement('div')
    document.body.append(host)
    let visible = true
    const renderer = createCaptionOverlayRenderer({ host, speakerPalette: () => [], isVisible: () => visible })
    const project = benignProject()
    const subs: { emit: ((playhead: number) => void) | null } = { emit: null }
    const layer = createOverlayLayer({
      host,
      getProject: () => project,
      subscribe: (cb: (playhead: number) => void) => {
        subs.emit = cb
        return (): void => {
          subs.emit = null
        }
      },
      renderer,
      devicePixelRatio: () => 1,
    })

    // 16:9 content into an 800×450 box: exact fit.
    layer.fitTo({ width: 800, height: 450 }, { width: 16, height: 9 })
    layer.start()
    const emit = subs.emit
    expect(emit, 'the layer subscription is live').toBeTypeOf('function')
    emit?.(4.0)
    expect(ops.join('|'), 'sanity: the sample draws ink through the layer').toContain('fillText')

    // Hide — the next sample lands on the clean frame.
    ops.length = 0
    visible = false
    emit?.(4.5)
    expect(ops, 'the sample-while-hidden frame is the clean sequence').toEqual(['setTransform(1,0,0,1,0,0)', 'clearRect(0,0,800,450)', 'setTransform(1,0,0,1,0,0)'])

    // Geometry change WHILE hidden (the ResizeObserver/panel-collapse path):
    // 16:9 into 320×640 pillarboxes to 320×180 — fitTo → apply → resize →
    // renderNow must stay clean at the new dims, and the FR-208.1 redraw()
    // trigger must render through the same gate.
    ops.length = 0
    layer.fitTo({ width: 320, height: 640 }, { width: 16, height: 9 })
    expect(ops.join('|'), 'fitTo-while-hidden paints nothing').not.toContain('fillText')
    expect(ops.join('|'), 'the clean frame follows the new geometry').toContain('clearRect(0,0,320,180)')
    ops.length = 0
    layer.redraw()
    expect(ops.join('|'), 'redraw() while hidden repaints the clean frame only').not.toContain('fillText')
    expect(ops).toEqual(['setTransform(1,0,0,1,0,0)', 'clearRect(0,0,320,180)', 'setTransform(1,0,0,1,0,0)'])

    // The caption canvas CSS size follows the new geometry.
    const captionCanvas = host.querySelector<HTMLCanvasElement>('canvas[data-testid=caption-canvas]')
    expect(captionCanvas?.style.width, 'the canvas tracks the new geometry').toBe('320px')
    layer.dispose()
  })
})