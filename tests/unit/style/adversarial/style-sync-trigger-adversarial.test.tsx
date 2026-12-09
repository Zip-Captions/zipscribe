// ADVERSARY unit-208 — the FR-208.1 style-change redraw trigger under hostile
// states (issue #56). The builder's mechanism: StageMedia subscribes
// `app.project` and compares the style slice by reference (`Object.is`),
// calling `layer.redraw()` (overlay.ts — re-render at the LAST SAMPLED
// playhead, project re-read fresh) exactly when the reference changes. The
// builder's claims under attack here:
//
//   - "the reducers are step-free on deep-equal no-ops" → a style-preset
//     re-dispatch and a deep-equal style-patch must produce NO redraw and NO
//     undo step (the trigger must not fire on a commit that changed nothing);
//   - "immer keeps the style reference for untouched mutations" → block edits
//     and non-style project changes (output-aspect-set) must NOT fire the
//     trigger; a seek must emit exactly ONE sample render and nothing else;
//   - "EVERY style-mutation path redraws" → all 4 presets, a patch field no
//     existing leg touches (color), the two paths OUTSIDE the style commands
//     (loadProject project-replacement, applyWithoutHistory job-output), and
//     undo/redo of a style change;
//   - "the redraw lands at the CURRENT playhead" → a style change after
//     seeking to a DIFFERENT cue renders there (not the stale one), and a
//     style change while PLAYING fires exactly one trigger render while the
//     arbitrator keeps feeding samples (no re-fire loop, no lost frames).
//
// Every leg is a green contract pin at the layer/renderer seam the builder
// wired (the FR-102.6 pluggable `overlayRenderer`, the author's
// style-sync-trigger.test.tsx pattern). Every leg is additive — no existing
// file is touched.
// SECURITY-03: the fixture loads sampleProject()'s canary blocks — the
// redaction spy guards every output channel.
// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { useRef, type ReactNode } from 'react'
import { StageMedia } from '@ui/shell/StageMedia'
import { createStageController } from '../../../../src/app/stage'
import { createTestApp } from '../../editor/helpers/editor-app'
import { sampleProject } from '../../editor/helpers/fixture-project'
import { CAPTION_PRESETS, PRESET_ORDER } from '@engine/style/presets'
import { createRedactionSpy } from '../../../../src/test-support/redaction'
import type { EditorApp } from '@state/history'
import type { Project } from '@engine/model'
import type { OverlayRenderer } from '@ui/canvas/overlay'
import type { TestApp } from '../../editor/helpers/editor-app'

/** Parked inside cue 2 (blk_b 3.0–5.0 of sampleProject). */
const PARKED = 4.0
/** A DIFFERENT cue (blk_c 6.25–7.75) — the wrong-playhead attack target. */
const OTHER_CUE = 7.0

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
  t: TestApp
  seek(time: number): void
  flush(): Promise<void>
  dispose(): void
}

function mountFixture(): Fixture {
  const t: TestApp = createTestApp({ withMediaClock: true, project: sampleProject() })
  // Baseline normalization (transport-arbitrator precedent): setup, not an
  // action under test — assertions stay absolute.
  t.app.history.clear()
  const stage = createStageController({ onAttachElement: () => undefined })
  stage.setMediaSource('blob://unit208-adv-fixture')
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
    t,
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

describe('ADVERSARY unit-208 — the FR-208.1 trigger fires exactly on style-reference changes', () => {
  test('ADVERSE-208.1a: deep-equal NO-OP dispatches are step-free — a deep-equal style-patch and a re-applied preset produce NO redraw and NO undo step', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const baseRenders = f.renderer.renders.length
      expect(baseRenders, 'sanity: the seek sample rendered').toBe(1)
      const baseUndo = f.app.history.undoCount()
      const baseStyleRef = f.app.project.getState().project?.style
      const baseProjectRef = f.app.project.getState().project

      // No-op #1: style-patch {fontSizePct: 8} — the fixture default IS 8.
      act(() => {
        const rejection = f.app.dispatch('style-patch', { patch: { fontSizePct: 8 } })
        if (rejection !== null) throw new Error(`style-patch rejected: ${rejection.code}`)
      })
      await f.flush()
      expect(f.renderer.renders.length, 'a deep-equal style-patch must NOT schedule a redraw — the reducer is step-free (style.ts isDeepEqualStyle early-return), so the style reference never changes').toBe(baseRenders)
      expect(f.app.history.undoCount(), 'a deep-equal style-patch creates NO undo step').toBe(baseUndo)
      expect(f.app.project.getState().project?.style, 'the no-op patch commit keeps the style reference').toBe(baseStyleRef)
      expect(f.app.project.getState().project, 'the no-op patch commit keeps the project reference too (immer returned the same root)').toBe(baseProjectRef)

      // Real change: karaoke (fires), then the SAME preset again (no-op).
      act(() => {
        const rejection = f.app.dispatch('style-preset', { presetId: 'karaoke' })
        if (rejection !== null) throw new Error(`style-preset rejected: ${rejection.code}`)
      })
      await f.flush()
      expect(f.renderer.renders.length, 'the REAL preset change fires the trigger').toBeGreaterThan(baseRenders)
      const afterApply = f.renderer.renders.length
      const afterApplyUndo = f.app.history.undoCount()
      const appliedStyleRef = f.app.project.getState().project?.style
      expect(appliedStyleRef).toEqual(CAPTION_PRESETS.karaoke.patch)

      act(() => {
        const rejection = f.app.dispatch('style-preset', { presetId: 'karaoke' })
        if (rejection !== null) throw new Error(`style-preset rejected: ${rejection.code}`)
      })
      await f.flush()
      expect(f.renderer.renders.length, 're-applying the APPLIED preset is a deep-equal no-op — NO redraw').toBe(afterApply)
      expect(f.app.history.undoCount(), 're-applying the APPLIED preset is step-free — NO undo step').toBe(afterApplyUndo)
      expect(f.app.project.getState().project?.style, 'the no-op preset commit keeps the style reference (immer structural sharing)').toBe(appliedStyleRef)
      expect(redaction.settle().clean, 'SECURITY-03: no canary in any output channel').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.1b: a block edit inside the parked cue does NOT fire the style trigger — immer keeps the style reference for untouched subtrees', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const mark = f.renderer.renders.length
      const styleRef = f.app.project.getState().project?.style
      const projectRef = f.app.project.getState().project

      act(() => {
        const rejection = f.app.dispatch('block-edit-text', { blockId: 'blk_b', text: 'omega one two' })
        if (rejection !== null) throw new Error(`block-edit-text rejected: ${rejection.code}`)
      })
      await f.flush()
      expect(f.renderer.renders.length, 'a block edit commits the project but must NOT fire the style trigger — the style slice reference is untouched (immer structural sharing), so the Object.is guard holds').toBe(mark)
      expect(f.app.project.getState().project?.style, 'the style reference survived the block edit').toBe(styleRef)
      expect(f.app.project.getState().project, 'sanity: the block edit DID commit (a new project reference) — the guard is the style slice, not the project').not.toBe(projectRef)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.1c: output-aspect-set — a REAL project change that is NOT a style change — does NOT fire the trigger', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const mark = f.renderer.renders.length
      const styleRef = f.app.project.getState().project?.style

      act(() => {
        const rejection = f.app.dispatch('output-aspect-set', { aspect: '16:9' })
        if (rejection !== null) throw new Error(`output-aspect-set rejected: ${rejection.code}`)
      })
      await f.flush()
      expect(f.app.project.getState().project?.outputAspect, 'sanity: the aspect change committed').toBe('16:9')
      expect(f.renderer.renders.length, 'the trigger keys on the STYLE slice — outputAspect is not style, so no redraw').toBe(mark)
      expect(f.app.project.getState().project?.style, 'the style reference survived the aspect change').toBe(styleRef)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.1d: a seek emits EXACTLY ONE sample render — the style subscription adds nothing (paused, no frames)', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      expect(f.renderer.renders.length, 'a fresh mount renders nothing — the layer waits for the first sample').toBe(0)
      f.seek(PARKED) // the arbitrator delivers synchronously on seek
      expect(f.renderer.renders.length, 'exactly ONE render — the synchronous seek sample; the style subscription fired but the Object.is guard held (seek touches no style)').toBe(1)
      expect(f.renderer.renders[0]?.playhead).toBeCloseTo(PARKED, 3)
      await f.flush()
      expect(f.renderer.renders.length, 'paused + no flushed frames: still exactly one render').toBe(1)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.2a: EVERY preset redraws — all 4 carry their own patch at the parked playhead (the author pinned karaoke only)', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const seenStyles: Project['style'][] = []
      for (const id of PRESET_ORDER) {
        const mark = f.renderer.renders.length
        act(() => {
          const rejection = f.app.dispatch('style-preset', { presetId: id })
          if (rejection !== null) throw new Error(`style-preset rejected: ${rejection.code}`)
        })
        await f.flush()
        const after = f.renderer.renders.slice(mark)
        expect(after.length, `preset ${id} schedules a redraw (FR-208.1: any project.style change)`).toBeGreaterThan(0)
        const last = after.at(-1)
        expect(last?.playhead, `preset ${id} redraws at the CURRENT playhead`).toBeCloseTo(PARKED, 3)
        expect(last?.project.style, `preset ${id} carries its own patch`).toEqual(CAPTION_PRESETS[id].patch)
        seenStyles.push(last?.project.style as Project['style'])
      }
      expect(new Set(seenStyles.map((s) => JSON.stringify(s))).size, 'the 4 patches are pairwise-distinct — the trigger fired for each real change').toBe(4)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.2b: a style-patch on a field no existing leg patches (color) redraws with the patched value', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      act(() => {
        const rejection = f.app.dispatch('style-patch', { patch: { color: '#ffd166' } })
        if (rejection !== null) throw new Error(`style-patch rejected: ${rejection.code}`)
      })
      await f.flush()
      const last = f.renderer.renders.at(-1)
      expect(last?.project.style?.color, 'the color patch reaches the redraw').toBe('#ffd166')
      expect(last?.playhead).toBeCloseTo(PARKED, 3)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.2c: a project REPLACEMENT (loadProject) redraws — a style-reference change outside the style commands still fires the trigger', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const mark = f.renderer.renders.length
      const other = sampleProject({ style: { ...sampleProject().style, fontSizePct: 3 } })
      act(() => {
        f.app.project.loadProject(other)
      })
      await f.flush()
      const after = f.renderer.renders.slice(mark)
      expect(after.length, 'FR-208.1: "any project.style change" — loadProject replaces the project (structuredClone: a new style reference) and must redraw WITHOUT a seek/playback event').toBeGreaterThan(0)
      expect(after.at(-1)?.project.style?.fontSizePct, 'the redraw carries the loaded project\'s style').toBe(3)
      expect(after.at(-1)?.playhead).toBeCloseTo(PARKED, 3)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.2d: the job-output path (applyWithoutHistory) redraws on a style change — and stays history-free', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const mark = f.renderer.renders.length
      const undoBefore = f.app.history.undoCount()
      act(() => {
        f.app.applyWithoutHistory((draft) => {
          if (draft.project !== null) draft.project.style = { ...draft.project.style, fontSizePct: 10 }
        })
      })
      await f.flush()
      const after = f.renderer.renders.slice(mark)
      expect(after.length, 'applyWithoutHistory commits the project — the style-reference trigger must fire there too (the job-output path is a project.style change)').toBeGreaterThan(0)
      expect(after.at(-1)?.project.style?.fontSizePct).toBe(10)
      expect(f.app.history.undoCount(), 'the job-output path stays history-free (temporal paused)').toBe(undoBefore)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.2e: undo/redo of style changes redraw with the restored / re-applied style (the builder claims "undo of either")', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      act(() => {
        const rejection = f.app.dispatch('style-preset', { presetId: 'karaoke' })
        if (rejection !== null) throw new Error(`style-preset rejected: ${rejection.code}`)
      })
      await f.flush()
      act(() => {
        const rejection = f.app.dispatch('style-patch', { patch: { fontSizePct: 12 } })
        if (rejection !== null) throw new Error(`style-patch rejected: ${rejection.code}`)
      })
      await f.flush()
      expect(f.renderer.renders.at(-1)?.project.style?.fontSizePct).toBe(12)

      act(() => {
        f.app.history.undo()
      })
      await f.flush()
      expect(f.renderer.renders.at(-1)?.project.style, 'undo restores the karaoke snapshot — the style reference changed, so the trigger fired').toEqual(CAPTION_PRESETS.karaoke.patch)

      act(() => {
        f.app.history.redo()
      })
      await f.flush()
      expect(f.renderer.renders.at(-1)?.project.style?.fontSizePct, 'redo re-applies the patch — the trigger fired again').toBe(12)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.3a: a style change after seeking to a DIFFERENT cue redraws at the CURRENT playhead — never a stale one', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      f.seek(OTHER_CUE) // blk_c 6.25–7.75 — a different cue
      await f.flush()
      act(() => {
        const rejection = f.app.dispatch('style-preset', { presetId: 'karaoke' })
        if (rejection !== null) throw new Error(`style-preset rejected: ${rejection.code}`)
      })
      await f.flush()
      const last = f.renderer.renders.at(-1)
      expect(last?.playhead, 'the redraw lands at the CURRENT playhead (7.0 — the blk_c sample), not the parked-then-left one').toBeCloseTo(OTHER_CUE, 3)
      expect(last?.project.style).toEqual(CAPTION_PRESETS.karaoke.patch)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.3b: a style change while PLAYING fires EXACTLY ONE trigger render and the arbitrator keeps feeding — no re-fire loop, no lost samples', async () => {
    const redaction = createRedactionSpy()
    const f = mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      act(() => {
        const rejection = f.app.dispatch('transport-play', undefined)
        if (rejection !== null) throw new Error(`transport-play rejected: ${rejection.code}`)
      })
      f.t.frame(16)
      f.t.frame(16)
      const mark = f.renderer.renders.length
      const lastPlayhead = f.renderer.renders.at(-1)?.playhead ?? Number.NaN
      expect(lastPlayhead, 'sanity: playback is feeding samples').toBeGreaterThan(PARKED)

      act(() => {
        const rejection = f.app.dispatch('style-preset', { presetId: 'karaoke' })
        if (rejection !== null) throw new Error(`style-preset rejected: ${rejection.code}`)
      })
      // The trigger render is synchronous on the store notification — no
      // frame was flushed in between, so the delta is EXACTLY the trigger.
      expect(f.renderer.renders.length, 'the style dispatch fires exactly ONE synchronous trigger render (no sample was emitted for it)').toBe(mark + 1)
      expect(f.renderer.renders.at(-1)?.playhead, 'the trigger render lands at the LAST SAMPLED playhead').toBe(lastPlayhead)
      expect(f.renderer.renders.at(-1)?.project.style).toEqual(CAPTION_PRESETS.karaoke.patch)

      f.t.frame(16)
      f.t.frame(16)
      f.t.frame(16)
      const tail = f.renderer.renders.slice(mark + 1)
      expect(tail.length, 'the arbitrator kept feeding: exactly ONE sample render per flushed frame — the trigger did not re-fire and no sample was lost').toBe(3)
      for (const r of tail) {
        expect(r.project.style, 'every continued sample carries the new style').toEqual(CAPTION_PRESETS.karaoke.patch)
      }
      expect(f.renderer.renders.at(-1)?.playhead, 'the playhead kept advancing').toBeGreaterThan(lastPlayhead)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })
})