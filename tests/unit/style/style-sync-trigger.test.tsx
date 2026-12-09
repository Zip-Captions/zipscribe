// CC-208.1 (L2, jsdom): the style-change redraw trigger (FR-208.1, issue #56).
// Root cause (spec Description, code-verified): the overlay layer renders ONLY
// from the arbitrator's playhead samples — a `style-preset`/`style-patch`
// dispatch emits NO sample, so the canvas keeps the pixels of the last
// playhead-driven frame. The fix is a TRIGGER at the UI layer (FR-208.1
// PREFERRED: a StageMedia/overlay-layer subscription that re-renders on
// style-slice change), never a change to the arbitrator's emission semantics.
//
// The leg is written against the OBSERVABLE contract at the layer/renderer
// seam the builder wires — StageMedia's pluggable `overlayRenderer` (FR-102.6):
// after the dispatch + a render flush, the renderer must have received a
// render() call carrying the NEW style at the CURRENT playhead. Any wiring
// that re-renders the layer passes (StageMedia subscription, layer
// subscription, or an equivalent that feeds the renderer); a mechanism that
// redraws from a STALE project reference (the layer's stored sample) does
// NOT satisfy the FR and fails here by design.
//
// RED before the builder: no subscription exists today, so no render lands
// after the dispatch (the issue's measurement: identical canvas pixels).
// SECURITY-03: the fixture loads sampleProject()'s canary blocks — the
// redaction spy guards every output channel.
// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { useRef, type ReactNode } from 'react'
import { StageMedia } from '@ui/shell/StageMedia'
import { createStageController } from '../../../src/app/stage'
import { createTestApp } from '../editor/helpers/editor-app'
import { sampleProject } from '../editor/helpers/fixture-project'
import { CAPTION_PRESETS } from '@engine/style/presets'
import { createRedactionSpy } from '../../../src/test-support/redaction'
import type { EditorApp } from '@state/history'
import type { Project } from '@engine/model'
import type { OverlayRenderer } from '@ui/canvas/overlay'
import type { TestApp } from '../editor/helpers/editor-app'

/** The parked playhead — inside cue 2 (blk_b 3.0–5.0 of sampleProject). */
const PARKED = 4.0

interface RecordingRenderer extends OverlayRenderer {
  renders: { playhead: number; project: Project }[]
}

function recordingRenderer(): RecordingRenderer {
  const renderer: RecordingRenderer = {
    renders: [],
    resize(): void {},
    render(playhead: number, project: Project): void {
      renderer.renders.push({ playhead, project })
    },
    dispose(): void {},
  }
  return renderer
}

interface Fixture {
  app: EditorApp
  renderer: RecordingRenderer
  /** Seek through the REAL command path (reducer → arbitrator → sample). */
  seek(time: number): void
  /** Microtask + timer + rAF flush — covers every plausible trigger
   *  mechanism (synchronous store subscription, queueMicrotask, setTimeout,
   *  requestAnimationFrame) without pinning one. */
  flush(): Promise<void>
  dispose(): void
}

function mountFixture(): Fixture {
  const t: TestApp = createTestApp({ withMediaClock: true, project: sampleProject() })
  // Baseline normalization (transport-arbitrator precedent): setup, not an
  // action under test — assertions stay absolute.
  t.app.history.clear()
  const stage = createStageController({ onAttachElement: () => undefined })
  // The ziptest-free stand-in for the stage source: any URL mounts the layer.
  stage.setMediaSource('blob://unit208-fixture')
  const renderer = recordingRenderer()
  function Host(): ReactNode {
    const hostRef = useRef<HTMLDivElement | null>(null)
    return (
      <div>
        <div ref={hostRef} data-testid="canvas-host" />
        <StageMedia app={t.app} stage={stage} asset={t.app.project.getState().project?.asset ?? sampleProject().asset} canvasHostRef={hostRef} overlayRenderer={renderer} />
      </div>
    )
  }
  render(<Host />)
  return {
    app: t.app,
    renderer,
    seek(time: number): void {
      act(() => {
        const rejection = t.app.dispatch('transport-seek', { time })
        if (rejection !== null) throw new Error(`transport-seek rejected: ${rejection.code}`)
      })
    },
    flush: async (): Promise<void> => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 60))
      })
    },
    dispose: (): void => {
      cleanup()
      t.app.dispose()
    },
  }
}

// vitest's jsdom lacks requestAnimationFrame (pretendToBeVisual off) — the
// builder's trigger MAY schedule through rAF; the shim keeps the flush
// mechanism-agnostic. Feature-detected: a real rAF is left untouched.
beforeAll(() => {
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    globalThis.requestAnimationFrame = ((callback: (time: number) => void): number => setTimeout(() => callback(Date.now()), 16)) as typeof globalThis.requestAnimationFrame
    globalThis.cancelAnimationFrame = ((id: number): void => clearTimeout(id)) as typeof globalThis.cancelAnimationFrame
  }
})

afterEach(cleanup)

describe('CC-208.1: style-change redraw trigger (FR-208.1)', () => {
  test('CC-208.1: a style-preset dispatch re-renders the stage canvas at the CURRENT playhead with the new style', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const baseRenders = f.renderer.renders.length
      expect(baseRenders, 'sanity: the playhead-driven sample renders the cue (the data path is healthy — spec Description)').toBeGreaterThan(0)
      const baseStyle = f.renderer.renders.at(-1)?.project.style
      expect(baseStyle, 'the base render carries the project default style (no preset applied)').not.toEqual(CAPTION_PRESETS.karaoke.patch)

      act(() => {
        const rejection = f.app.dispatch('style-preset', { presetId: 'karaoke' })
        if (rejection !== null) throw new Error(`style-preset rejected: ${rejection.code}`)
      })
      await f.flush()

      const afterDispatch = f.renderer.renders.slice(baseRenders)
      expect(afterDispatch.length, 'a style-preset dispatch schedules a stage-canvas redraw (FR-208.1) — the canvas must reflect the preset WITHOUT a seek/playback event; today no sample is emitted and the redraw never happens (issue #56)').toBeGreaterThan(0)
      const last = afterDispatch.at(-1)
      expect(last?.playhead, 'the redraw happens at the CURRENT playhead (the parked one — not a new sample)').toBeCloseTo(PARKED, 3)
      expect(last?.project.style, 'the redraw carries the preset style, re-read fresh (not the stale stored project)').toEqual(CAPTION_PRESETS.karaoke.patch)
      expect(redaction.settle().clean, 'SECURITY-03: no canary in any output channel').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('CC-208.1: a style-patch dispatch re-renders the stage canvas with the patched style', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const baseRenders = f.renderer.renders.length
      expect(baseRenders, 'the playhead-driven sample renders first').toBeGreaterThan(0)

      act(() => {
        const rejection = f.app.dispatch('style-patch', { patch: { fontSizePct: 12 } })
        if (rejection !== null) throw new Error(`style-patch rejected: ${rejection.code}`)
      })
      await f.flush()

      const afterDispatch = f.renderer.renders.slice(baseRenders)
      expect(afterDispatch.length, 'a style-patch dispatch (any project.style change) schedules a stage-canvas redraw (FR-208.1)').toBeGreaterThan(0)
      const last = afterDispatch.at(-1)
      expect(last?.playhead, 'the redraw happens at the CURRENT playhead').toBeCloseTo(PARKED, 3)
      expect(last?.project.style?.fontSizePct, 'the redraw carries the patched field').toBe(12)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })
})