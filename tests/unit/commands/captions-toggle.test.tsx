// CC-208.2 (L2, jsdom): the ⌘\ caption-visibility handler semantics (FR-208.2,
// issue #56 / design.md:127 keymap row). Root cause (spec Description):
// registry.ts:159-160 carries the frozen `view.captions-toggle` bindings
// (Meta+\ / Ctrl+\, `when: 'not-editing'`, label `:429`), but
// useEditorCommands.ts:10-12 deliberately registers NO handler — the binding
// is the documented no-op "until Intent 3 lands"; Intent 3 HAS landed, so
// this unit makes the binding land. [RULING]: the toggle flips the stage
// preview between the drawn cue and a clean frame; it is VIEW state — NO
// undo step, NO `project.style`/history mutation (unit-118 undo-scope
// doctrine), orthogonal to style, keeping the registry's `not-editing` guard.
//
// The legs drive the REAL chord through the REAL DOM seam (useCommands
// keydown bridge → dispatchCommand — the transport-arbitrator precedent) on
// the real preview stack (StageMedia + the REAL caption renderer over a fake
// 2d context — the visualizer-suite getContext-spy pattern). "Visibility
// flipped" is observed as caption TEXT DRAWING: hidden ⇒ a fresh playhead
// sample draws NO caption text (the clean frame); shown ⇒ drawing resumes.
// That observable holds for every wiring the FR allows (layer-level skip,
// renderer-level skip, or a StageMedia wrapper); RED before the builder
// because the unregistered handler makes the dispatch a no-op.
//
// SECURITY-03: the fixture loads sampleProject()'s canary blocks — the
// redaction spy guards every output channel.
// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { useRef, type ReactNode } from 'react'
import { StageMedia } from '@ui/shell/StageMedia'
import { useCommands } from '@ui/commands/useCommands'
import { useEditorCommands } from '@ui/commands/useEditorCommands'
import { getCommandBindings, getCommandCatalog } from '@ui/commands/registry'
import { createStageController } from '../../../src/app/stage'
import { createSettingsStore } from '@state/settings'
import { createFakeSettingsStorage } from '../workbench/helpers/fake-engine'
import { createTestApp } from '../editor/helpers/editor-app'
import { sampleProject } from '../editor/helpers/fixture-project'
import { createRedactionSpy } from '../../../src/test-support/redaction'
import type { EditorApp } from '@state/history'
import type { CaptionStyle } from '@engine/model'

/** The parked playhead — inside cue 2 (blk_b 3.0–5.0 of sampleProject). */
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
  /** The ⌘\ chord through the real window-keydown → registry path. */
  pressToggle(): void
  pressToggleCtrl(): void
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
  stage.setMediaSource('blob://unit208-fixture')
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
    pressToggle(): void {
      act(() => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '\\', metaKey: true }))
      })
    },
    pressToggleCtrl(): void {
      act(() => {
        window.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: '\\', ctrlKey: true }))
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

describe('CC-208.2: ⌘\ caption visibility (FR-208.2)', () => {
  test('CC-208.2: ⌘\ flips preview caption visibility — hidden stops drawing the cue, shown resumes (drawn ↔ clean ↔ drawn)', async () => {
    const redaction = createRedactionSpy()
    ctxTarget = fakeCaptionCtx()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxTarget.ctx)
    const f = await mountFixture()
    try {
      f.seek(PARKED)
      await f.flush()
      const drawnBefore = f.ctx.textDraws.length
      expect(drawnBefore, 'sanity: the parked cue IS drawn at base (the issue refutation leg — the cue draws; it just never redraws on toggle)').toBeGreaterThan(0)

      const undoBefore = f.app.history.undoCount()
      const styleBefore: CaptionStyle = structuredClone(f.app.project.getState().project?.style ?? ({} as CaptionStyle))
      f.pressToggle()
      await f.flush()
      f.seek(4.5) // still inside cue 2 — a fresh sample while hidden
      await f.flush()
      expect(f.ctx.textDraws.length, 'hidden: a fresh sample draws NO caption text — the clean frame (⌘\ must reach a registered handler; today the dispatch is the documented no-op)').toBe(drawnBefore)
      expect(f.app.history.undoCount(), 'the toggle creates NO undo step (view state — unit-118 undo-scope doctrine)').toBe(undoBefore)
      expect(structuredClone(f.app.project.getState().project?.style), 'the toggle does NOT mutate project.style').toEqual(styleBefore)

      f.pressToggle()
      await f.flush()
      f.seek(4.6) // still inside cue 2 — shown again
      await f.flush()
      expect(f.ctx.textDraws.length, 'shown again: drawing resumes (A/B/A at the draw level — the L5 hash twin pins the clean-frame equality)').toBeGreaterThan(drawnBefore)
      expect(redaction.settle().clean, 'SECURITY-03: no canary in any output channel').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('CC-208.2: Ctrl+\\ (the Windows spelling) drives the same registered handler', async () => {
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
      f.seek(4.5)
      await f.flush()
      expect(f.ctx.textDraws.length, 'Ctrl+\\ hides the cue too (both frozen rows resolve to the same command id)').toBe(drawnBefore)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('CC-208.2: orthogonal to style — hidden survives a preset dispatch; showing after the new style draws it', async () => {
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

      act(() => {
        const rejection = f.app.dispatch('style-preset', { presetId: 'karaoke' })
        if (rejection !== null) throw new Error(`style-preset rejected: ${rejection.code}`)
      })
      await f.flush()
      f.seek(4.5) // a fresh sample while hidden — the redraw trigger must NOT undo the hidden state
      await f.flush()
      expect(f.ctx.textDraws.length, 'a style-preset dispatch while hidden keeps the clean frame (visibility is orthogonal to style — FR-208.2)').toBe(hiddenMark)

      f.pressToggle() // show
      await f.flush()
      f.seek(4.6)
      await f.flush()
      // karaoke is uppercase — the resumed draws carry the NEW style's text.
      const karaokeTexts = f.ctx.textDraws.slice(hiddenMark).filter((text) => text === text.toUpperCase() && text !== text.toLowerCase())
      expect(karaokeTexts.length, 'showing after the preset draws the NEW style (uppercase karaoke transform reaches the canvas)').toBeGreaterThan(0)
      expect(redaction.settle().clean, 'SECURITY-03').toBe(true)
    } finally {
      f.dispose()
      redaction.restore()
    }
  })

  test('CC-208.2: registry pin — the two frozen view.captions-toggle rows and the label exist unchanged; no new binding', () => {
    const rows = getCommandBindings().filter((binding) => binding.id === 'view.captions-toggle')
    expect(rows, 'the frozen rows (registry.ts:159-160) — this unit registers a handler for an EXISTING row; a NEW binding would need a new row first (registry-snapshot doctrine)').toEqual([
      { id: 'view.captions-toggle', keys: 'Meta+\\', when: 'not-editing' },
      { id: 'view.captions-toggle', keys: 'Ctrl+\\', when: 'not-editing' },
    ])
    const entry = getCommandCatalog().find((candidate) => candidate.id === 'view.captions-toggle')
    expect(entry?.label, 'the label row (registry.ts:429)').toBe('Toggle caption visibility')
    expect(entry?.keys).toEqual(['Meta+\\', 'Ctrl+\\'])
    expect(entry?.category).toBe('View')
  })
})