// ADVERSARY unit-208 — the FR-208.2 ⌘\ caption-visibility handler under
// hostile states (issue #56 / design.md:127). The builder's mechanism:
// `view.captions-toggle` registers through `registerCommandHandler` in
// useEditorCommands.ts → `getCaptionVisibility(app).toggle()` — a per-app
// WeakMap controller (default visible) that the StageMedia wiring subscribes
// (flip → `layer.redraw()`) and the caption renderer gates at render time
// (`isVisible` → the clear + early-return clean frame). The claims under
// attack here:
//
//   - the registry's frozen `not-editing` guard holds: ⌘\ while an editing
//     surface has focus is suppressed at BOTH layers (the chord is left
//     un-prevented to the editing surface AND visibility does not flip);
//     blurring arms it (and the chord IS preventDefault-ed then);
//   - the toggle commits NOTHING to the store: project reference, style
//     reference and undo/redo counts are identical across ⌘\ — and ⌘Z after
//     the toggle reverts the prior style step while leaving the hidden state
//     untouched (view state lives outside history in BOTH directions);
//   - both frozen rows are live: Ctrl+\ completes the FULL drawn→hidden→
//     drawn cycle (the author pinned only the Meta hide direction);
//   - the lifecycle: hidden survives a project switch on the same app
//     (loadProject) and a stage remount (media swap — the per-app controller
//     outlives the layer), and a FRESH app starts visible (no cross-app
//     leak);
//   - handler-registration honesty: the stale no-op comment is gone, the
//     handler registers through the registerCommandHandler seam, and NO
//     window-keydown fork exists in the visibility layer (useCommands stays
//     the single consumer) — the registry seam alone drives the handler.
//
// Every leg is a green contract pin on the REAL preview stack (StageMedia +
// the REAL caption renderer over a fake 2d context — the author's
// captions-toggle.test.tsx pattern). Every leg is additive.
// SECURITY-03: the fixture loads sampleProject()'s canary blocks — the
// redaction spy guards every output channel.
// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { useRef, type ReactNode } from 'react'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { StageMedia } from '@ui/shell/StageMedia'
import { useCommands } from '@ui/commands/useCommands'
import { useEditorCommands } from '@ui/commands/useEditorCommands'
import { dispatchCommand } from '@ui/commands/registry'
import { getCaptionVisibility } from '@ui/canvas/caption-visibility'
import { createStageController } from '../../../../src/app/stage'
import { createSettingsStore } from '@state/settings'
import { createFakeSettingsStorage } from '../../workbench/helpers/fake-engine'
import { createTestApp } from '../../editor/helpers/editor-app'
import { sampleProject } from '../../editor/helpers/fixture-project'
import { createRedactionSpy } from '../../../../src/test-support/redaction'
import { REPO_ROOT } from '../../../helpers/repo'
import type { EditorApp } from '@state/history'

/** Parked inside cue 2 (blk_b 3.0–5.0 of sampleProject). */
const PARKED = 4.0

interface FakeCtx {
  ctx: CanvasRenderingContext2D
  /** Caption text draws (fillText/strokeText), in order. */
  textDraws: string[]
}

function fakeCaptionCtx(): FakeCtx {
  const textDraws: string[] = []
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
    save() {},
    restore() {},
    beginPath() {},
    moveTo() {},
    lineTo() {},
    arcTo() {},
    closePath() {},
    fill() {},
    stroke() {},
    fillRect() {},
    clearRect() {},
    setTransform() {},
    fillText: (text: string) => {
      textDraws.push(text)
    },
    strokeText: (text: string) => {
      textDraws.push(text)
    },
    measureText: (text: string) => ({ width: text.length * 8 }),
  } as unknown as CanvasRenderingContext2D
  return { ctx, textDraws }
}

interface Fixture {
  app: EditorApp
  ctx: FakeCtx
  seek(time: number): void
  /** The ⌘\ chord through the real window-keydown → registry path.
   *  Returns whether the event was preventDefault-ed (false = owned). */
  pressToggle(): boolean
  pressToggleCtrl(): boolean
  flush(): Promise<void>
  dispose(): void
}

let ctxTarget: FakeCtx

async function mountFixture(): Promise<Fixture> {
  const t = createTestApp({ withMediaClock: true, project: sampleProject() })
  // Baseline normalization (transport-arbitrator precedent): setup, not an
  // action under test — assertions stay absolute.
  t.app.history.clear()
  const stage = createStageController({ onAttachElement: () => undefined })
  stage.setMediaSource('blob://unit208-adv-fixture')
  currentStage = stage
  // Settings are needed by useCommands (the panel-collapse registrations ride
  // the same window-keydown bridge as ⌘\). Resolved BEFORE the first render.
  const { storage } = createFakeSettingsStorage()
  const settings = await createSettingsStore({ storage })
  function Host(): ReactNode {
    const hostRef = useRef<HTMLDivElement | null>(null)
    useCommands(settings)
    useEditorCommands(t.app)
    return (
      <div>
        <input data-testid="edit-surface" />
        <div ref={hostRef} data-testid="canvas-host" />
        <StageMedia app={t.app} stage={stage} asset={t.app.project.getState().project?.asset ?? sampleProject().asset} canvasHostRef={hostRef} />
      </div>
    )
  }
  render(<Host />)
  return {
    app: t.app,
    ctx: ctxTarget,
    seek(time: number): void {
      act(() => {
        const rejection = t.app.dispatch('transport-seek', { time })
        if (rejection !== null) throw new Error(`transport-seek rejected: ${rejection.code}`)
      })
    },
    pressToggle(): boolean {
      let canceled = false
      act(() => {
        canceled = !window.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '\\', metaKey: true }))
      })
      return canceled
    },
    pressToggleCtrl(): boolean {
      let canceled = false
      act(() => {
        canceled = !window.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '\\', ctrlKey: true }))
      })
      return canceled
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
// builder's handler/trigger MAY schedule through rAF; the shim keeps the
// flush mechanism-agnostic. Feature-detected: a real rAF is left untouched.
beforeAll(() => {
  if (typeof globalThis.requestAnimationFrame !== 'function') {
    globalThis.requestAnimationFrame = ((callback: (time: number) => void): number => setTimeout(() => callback(Date.now()), 16)) as typeof globalThis.requestAnimationFrame
    globalThis.cancelAnimationFrame = ((id: number): void => clearTimeout(id)) as typeof globalThis.cancelAnimationFrame
  }
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/** dispatchEvent returns false when a cancelable event was preventDefault-ed. */
function metaToggleEvent(): KeyboardEvent {
  return new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '\\', metaKey: true })
}

describe('ADVERSARY unit-208 — the ⌘\ visibility handler is guarded, store-pure, lifecycle-stable and honestly registered', () => {
  test('ADVERSE-208.4a: ⌘\\ while EDITING is suppressed at BOTH layers — the chord is left un-prevented to the editing surface and visibility does not flip; blurring arms it', async () => {
    const redaction = createRedactionSpy()
    ctxTarget = fakeCaptionCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxTarget.ctx)
    const f = await mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      expect(f.ctx.textDraws.length, 'sanity: the parked cue IS drawn at base').toBeGreaterThan(0)

      // Focus the editing surface — the registry's `not-editing` guard and
      // useCommands' editing branch must BOTH suppress the chord.
      const editSurface = document.querySelector<HTMLInputElement>('[data-testid=edit-surface]')
      expect(editSurface, 'the fixture carries an editing surface').not.toBeNull()
      act(() => {
        editSurface?.focus()
      })
      const notPrevented = await act(async () => window.dispatchEvent(metaToggleEvent()))
      expect(notPrevented, 'while editing the ⌘\\ keystroke is LEFT to the editing surface (not preventDefault-ed — useCommands.ts editing branch)').toBe(true)
      expect(getCaptionVisibility(f.app).visible(), 'visibility did NOT flip while editing').toBe(true)
      const drawnBefore = f.ctx.textDraws.length
      f.seek(4.5)
      await f.flush()
      expect(f.ctx.textDraws.length, 'the cue is STILL drawn after the suppressed chord — drawing continues').toBeGreaterThan(drawnBefore)

      // Blur — the chord is now owned: preventDefault-ed AND the handler runs.
      act(() => {
        editSurface?.blur()
      })
      // dispatchEvent returns false when a cancelable event was preventDefault-ed.
      const eventCanceled = (await act(async () => window.dispatchEvent(metaToggleEvent()))) === false
      expect(eventCanceled, 'outside editing the table binding owns the chord (preventDefault-ed)').toBe(true)
      expect(getCaptionVisibility(f.app).visible(), 'the toggle landed after the blur').toBe(false)
      const hiddenMark = f.ctx.textDraws.length
      f.seek(4.6)
      await f.flush()
      expect(f.ctx.textDraws.length, 'hidden: no caption text draws').toBe(hiddenMark)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.4b: the toggle COMMITS NOTHING — project reference, style reference and undo/redo counts are identical across ⌘\\ (view state lives outside the store)', async () => {
    const redaction = createRedactionSpy()
    ctxTarget = fakeCaptionCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxTarget.ctx)
    const f = await mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      // A real prior step so a spurious toggle commit would be visible.
      act(() => {
        const rejection = f.app.dispatch('style-patch', { patch: { fontSizePct: 12 } })
        if (rejection !== null) throw new Error(`style-patch rejected: ${rejection.code}`)
      })
      await f.flush()
      const undoBefore = f.app.history.undoCount()
      expect(undoBefore, 'sanity: the prior style-patch created one step').toBe(1)
      const projectRef = f.app.project.getState().project
      const styleRef = projectRef?.style

      f.pressToggle()
      await f.flush()
      expect(f.app.history.undoCount(), 'the toggle creates NO undo step (unit-118 undo-scope doctrine)').toBe(undoBefore)
      expect(f.app.project.getState().project, 'the toggle commits NOTHING — the project reference is untouched').toBe(projectRef)
      expect(f.app.project.getState().project?.style, 'the style reference is untouched').toBe(styleRef)
      const hiddenMark = f.ctx.textDraws.length
      f.seek(4.5)
      await f.flush()
      expect(f.ctx.textDraws.length, 'hidden: no caption text draws').toBe(hiddenMark)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.4c: ⌘Z after the toggle reverts the prior style step and leaves caption visibility untouched — view state is outside history in BOTH directions', async () => {
    const redaction = createRedactionSpy()
    ctxTarget = fakeCaptionCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxTarget.ctx)
    const f = await mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      act(() => {
        const rejection = f.app.dispatch('style-patch', { patch: { fontSizePct: 12 } })
        if (rejection !== null) throw new Error(`style-patch rejected: ${rejection.code}`)
      })
      await f.flush()
      f.pressToggle() // hide
      await f.flush()
      const hiddenMark = f.ctx.textDraws.length
      f.seek(4.5)
      await f.flush()
      expect(f.ctx.textDraws.length, 'hidden after the toggle').toBe(hiddenMark)

      // ⌘Z reverts the style-patch step — the toggle is NOT in history, so
      // the undo lands on the style change and the hidden state survives.
      act(() => {
        f.app.history.undo()
      })
      await f.flush()
      expect(f.app.project.getState().project?.style?.fontSizePct, 'the undo reverted the style-patch step (the toggle consumed no step)').toBe(8)
      f.seek(4.6)
      await f.flush()
      expect(f.ctx.textDraws.length, 'the undo redraw went through the visibility gate — STILL hidden').toBe(hiddenMark)

      // Showing again draws the RESTORED (old) style.
      f.pressToggle() // show
      await f.flush()
      const shownMark = f.ctx.textDraws.length
      f.seek(4.7)
      await f.flush()
      expect(f.ctx.textDraws.length, 'showing after the undo draws the restored style').toBeGreaterThan(shownMark)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.4d: Ctrl+\\ completes the FULL drawn→hidden→drawn cycle — both frozen rows are live, not just the hide direction', async () => {
    const redaction = createRedactionSpy()
    ctxTarget = fakeCaptionCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxTarget.ctx)
    const f = await mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const drawnBefore = f.ctx.textDraws.length
      expect(drawnBefore, 'sanity: the cue is drawn').toBeGreaterThan(0)

      f.pressToggleCtrl()
      await f.flush()
      const hiddenMark = f.ctx.textDraws.length
      f.seek(4.5)
      await f.flush()
      expect(f.ctx.textDraws.length, 'Ctrl+\\ hides').toBe(hiddenMark)

      f.pressToggleCtrl()
      await f.flush()
      f.seek(4.6)
      await f.flush()
      expect(f.ctx.textDraws.length, 'Ctrl+\\ twice returns to drawn — the full cycle on the Windows spelling').toBeGreaterThan(hiddenMark)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.5a: hidden survives a PROJECT SWITCH on the same app (loadProject) — the new project\'s cue stays hidden until shown', async () => {
    const redaction = createRedactionSpy()
    ctxTarget = fakeCaptionCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxTarget.ctx)
    const f = await mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      f.pressToggle() // hide
      await f.flush()
      const hiddenMark = f.ctx.textDraws.length
      f.seek(4.5)
      await f.flush()
      expect(f.ctx.textDraws.length, 'hidden before the switch').toBe(hiddenMark)

      // Project switch, SAME app — the per-app controller must outlive it
      // (view state, not project state). loadProject replaces the project
      // (structuredClone: a new style reference fires the FR-208.1 trigger —
      // which must render THROUGH the visibility gate, not around it).
      const other = sampleProject({ style: { ...sampleProject().style, fontSizePct: 3 } })
      act(() => {
        f.app.project.loadProject(other)
      })
      await f.flush()
      f.seek(4.4)
      await f.flush()
      expect(f.ctx.textDraws.length, 'the new project\'s cue stays hidden across the switch — visibility is view state').toBe(hiddenMark)

      f.pressToggle() // show
      await f.flush()
      f.seek(4.6)
      await f.flush()
      expect(f.ctx.textDraws.length, 'showing after the switch draws the NEW project\'s cue').toBeGreaterThan(hiddenMark)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.5b: hidden survives a STAGE REMOUNT (media swap) — the per-app controller outlives the layer', async () => {
    const redaction = createRedactionSpy()
    ctxTarget = fakeCaptionCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxTarget.ctx)
    const f = await mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      f.pressToggle() // hide
      await f.flush()
      const hiddenMark = f.ctx.textDraws.length

      // Media swap → the StageMedia effect re-runs (new layer + new caption
      // renderer on the same host) — the WeakMap controller keyed by the app
      // must hand the NEW renderer the SAME hidden state. This is the
      // production media-swap path: a new source on the SAME controller.
      act(() => {
        remountStage()
      })
      await f.flush()
      f.seek(4.5)
      await f.flush()
      expect(f.ctx.textDraws.length, 'the remounted layer reads the SAME per-app controller — still hidden').toBe(hiddenMark)

      f.pressToggle() // show
      await f.flush()
      f.seek(4.6)
      await f.flush()
      expect(f.ctx.textDraws.length, 'showing after the remount draws again').toBeGreaterThan(hiddenMark)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.5c: a FRESH app starts visible — no cross-app visibility leak (the WeakMap is per-app, the default is visible)', async () => {
    const redaction = createRedactionSpy()
    ctxTarget = fakeCaptionCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxTarget.ctx)
    // App 1: mount, hide via the real chord, dispose.
    const f1 = await mountFixture()
    f1.seek(PARKED)
    await f1.flush()
    f1.pressToggle()
    await f1.flush()
    expect(getCaptionVisibility(f1.app).visible(), 'app1 is hidden').toBe(false)
    f1.dispose()

    // App 2: a fresh app on the SAME module registry — it must start VISIBLE
    // (a global boolean or a leaked controller would start it hidden).
    const f2 = await mountFixture()
    try {
      expect(getCaptionVisibility(f2.app).visible(), 'a fresh app starts visible by default').toBe(true)
      f2.seek(PARKED)
      await f2.flush()
      const mark = f2.ctx.textDraws.length
      expect(mark, 'sanity: app1 drew into the shared fake ctx').toBeGreaterThan(0)
      f2.seek(4.5)
      await f2.flush()
      expect(f2.ctx.textDraws.length, 'app2 draws — the hidden state did NOT leak across apps').toBeGreaterThan(mark)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f2.dispose()
      redaction.restore()
    }
  })

  test('ADVERSE-208.9: handler-registration honesty — the stale no-op comment is gone, the handler registers through registerCommandHandler, and NO keydown fork exists in the visibility layer', async () => {
    const redaction = createRedactionSpy()
    // Static: the stale lie is gone and the replacement note is in.
    const useEditor = readFileSync(join(REPO_ROOT, 'src/ui/commands/useEditorCommands.ts'), 'utf8')
    expect(useEditor, 'the stale "documented no-op until that intent lands" comment MUST be gone (the spec Risks: stale-comment discipline)').not.toContain('documented no-op until that intent lands')
    expect(useEditor, 'the replacement note documents the landing').toContain('NO LONGER a no-op')
    expect(useEditor, 'the handler registers through the registerCommandHandler seam').toContain("registerCommandHandler('view.captions-toggle'")
    // Static: no window-keydown fork — useCommands stays the SINGLE consumer.
    const visibility = readFileSync(join(REPO_ROOT, 'src/ui/canvas/caption-visibility.ts'), 'utf8')
    expect(visibility, 'caption-visibility.ts carries NO keydown listener of its own').not.toMatch(/keydown|addEventListener/)
    const stageMedia = readFileSync(join(REPO_ROOT, 'src/ui/shell/StageMedia.tsx'), 'utf8')
    expect(stageMedia, 'StageMedia.tsx adds NO window-keydown fork').not.toMatch(/addEventListener\(\s*['"]keydown/)

    // Functional: the registry seam ALONE drives the handler (the path
    // useCommands resolves to) — no DOM chord needed.
    ctxTarget = fakeCaptionCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxTarget.ctx)
    const f = await mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      expect(f.ctx.textDraws.length, 'sanity: the cue is drawn').toBeGreaterThan(0)
      act(() => {
        dispatchCommand('view.captions-toggle')
      })
      await f.flush()
      expect(getCaptionVisibility(f.app).visible(), 'the registry seam reached the registered handler').toBe(false)
      const hiddenMark = f.ctx.textDraws.length
      f.seek(4.5)
      await f.flush()
      expect(f.ctx.textDraws.length, 'hidden via the seam alone').toBe(hiddenMark)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })
})

// The stage controller instance of the CURRENTLY mounted fixture — the
// remount leg (208.5b) swaps the media source through it (the production
// media-swap path: a new source on the SAME controller re-runs the
// StageMedia effect). Set by mountFixture; the last mount wins.
let currentStage: { setMediaSource(url: string | null): void } | null = null

function remountStage(): void {
  if (currentStage === null) throw new Error('no mounted stage')
  currentStage.setMediaSource('blob://unit208-adv-remount')
}