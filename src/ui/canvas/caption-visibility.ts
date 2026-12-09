// Caption preview visibility (FR-208.2, issue #56 / design.md:127 keymap row):
// the ⌘\ toggle's VIEW state — orthogonal to style (survives preset clicks and
// style changes), view-only (NO undo step, NO project.style/history mutation —
// unit-118 undo-scope doctrine). Keyed by EditorApp through a WeakMap so the
// state is per-session view plumbing: it survives stage remounts and style
// changes, and a fresh app starts visible (no cross-test/cross-session leak).
// The handler registration (useEditorCommands 'view.captions-toggle') flips
// it; the StageMedia/overlay wiring subscribes and re-renders the stage canvas
// at the current playhead; the caption renderer reads it at render time —
// hidden renders EXACTLY the no-visible-cues frame (the renderer's clear +
// early-return path), never a bespoke half-drawn state.

import type { EditorApp } from '../../state/history'

export interface CaptionVisibilityController {
  visible(): boolean
  /** Flip the state and notify subscribers (the stage redraw is the wiring's job). */
  toggle(): void
  subscribe(listener: () => void): () => void
}

const controllers = new WeakMap<EditorApp, CaptionVisibilityController>()

/** The app's caption-visibility controller (created on first access; visible). */
export function getCaptionVisibility(app: EditorApp): CaptionVisibilityController {
  const existing = controllers.get(app)
  if (existing !== undefined) return existing
  let visible = true
  const listeners = new Set<() => void>()
  const controller: CaptionVisibilityController = {
    visible: () => visible,
    toggle(): void {
      visible = !visible
      for (const listener of [...listeners]) listener()
    },
    subscribe(listener): () => void {
      listeners.add(listener)
      return (): void => {
        listeners.delete(listener)
      }
    },
  }
  controllers.set(app, controller)
  return controller
}
