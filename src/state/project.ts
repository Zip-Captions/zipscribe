// Minimal shell-side project view — the canonical project slice is unit-102's
// (it must keep these members). Shapes are the unit-101 frozen contract
// (tests/unit/workbench/unit101-api-contract.d.ts § @state/project).

import { createStore } from 'zustand/vanilla'
import { immer } from 'zustand/middleware/immer'
import type { CaptionBlock, CaptionStyle, MediaAsset, Project } from '../engine/model'
import type { CaptionImportResult } from './services/intake'
import { newProjectId } from './ids'

export type { CaptionBlock }

interface ProjectState {
  project: Project | null
}

/** Minimal shell-side view (unit-102 owns the full slice; it must keep these members). */
export interface ProjectStore {
  getState(): { project: Project | null }
  subscribe(listener: () => void): () => void
  /**
   * Creates the project from a probed asset; when a caption import came in the
   * same drop, the source track is the IMPORTED blocks (captionOrigin
   * 'imported', transcription 'none') — US-2.0.2 media+captions together.
   */
  createProject(asset: MediaAsset, captionImport?: CaptionImportResult): void
  /** True once ≥ 1 block exists (Export enabled state, FR-2.0.2 — display only in 101). */
  hasBlocks(): boolean
  setProjectName(name: string): void
  /**
   * EXTENDS (unit-106 slice D, additive/optional — every frozen 101/102
   * mount keeps the untouched surface): replace the whole project with a
   * LOADED one (the persistence reopen path, FR-106.5). The identity
   * (`id`/`updatedAt`/blocks) is the caller's — unlike `createProject`,
   * which derives a fresh project from a probed asset. The shell-side
   * store keeps this unimplemented (intake-only); the editor app store
   * (history.ts) implements it.
   */
  loadProject?(project: Project): void
}

// Neutral broadcast defaults; Intent 3 owns the styling surface (FR-2.0.3
// Style tab placeholder). Colors mirror the design token palette.
const DEFAULT_CAPTION_STYLE: CaptionStyle = {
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
}

function defaultProjectName(assetName: string): string {
  const dot = assetName.lastIndexOf('.')
  return dot > 0 ? assetName.slice(0, dot) : assetName
}

/**
 * FR-122.3 (CC-122.3): the no-project rename no-op is dev-visible instead of
 * silent — a STATIC message (SECURITY-03: the name and all user content are
 * never interpolated into logs). Shared by BOTH `setProjectName`
 * implementations: this shell store (the frozen 101 contract surface the
 * unit legs pin) AND the editor-app composition's project slice
 * (history.ts — the LIVE path the UI and the e2e bridge ride, the same
 * silent no-op that rooted the CC-204.8 offline-autosave race hardened in
 * #93). No state change, no throw, no undo step (the null path never
 * commits — the name stays outside history as today).
 */
export function warnRenameWithoutProject(): void {
  console.warn('setProjectName: no project open — rename ignored')
}

/**
 * Build the initial project from a probed asset (unit-102 slice A extraction:
 * `createProjectStore` and `createEditorApp` share ONE construction path —
 * the app-composed store's `createProject` must produce the identical shape).
 */
export function buildProjectFromAsset(asset: MediaAsset, captionImport: CaptionImportResult | undefined, now: number): Project {
  const blocks = captionImport ? [...captionImport.blocks] : []
  return {
    id: newProjectId(),
    name: defaultProjectName(asset.name),
    schemaVersion: 1,
    asset,
    blocks,
    captionOrigin: blocks.length > 0 ? 'imported' : 'none',
    translations: [],
    speakers: [],
    speakerSource: 'none',
    language: null,
    modelId: null,
    style: structuredClone(DEFAULT_CAPTION_STYLE),
    outputAspect: 'source',
    transcription: 'none',
    updatedAt: now,
  }
}

export function createProjectStore(deps: { clock: { now(): number } }): ProjectStore {
  const store = createStore<ProjectState>()(immer(() => ({ project: null })))

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    createProject(asset: MediaAsset, captionImport?: CaptionImportResult): void {
      const project = buildProjectFromAsset(asset, captionImport, deps.clock.now())
      store.setState((state) => {
        state.project = project
      })
    },
    hasBlocks(): boolean {
      const project = store.getState().project
      return project !== null && project.blocks.length >= 1
    },
    setProjectName(name: string): void {
      // FR-122.3: the null-project no-op was silent (the root of the
      // CC-204.8 offline-autosave race, #93 class 2) — it is now a
      // dev-visible static warning, no commit. The with-project path below
      // is byte-behavior-identical (one commit: name + updatedAt).
      if (store.getState().project === null) {
        warnRenameWithoutProject()
        return
      }
      store.setState((state) => {
        if (state.project === null) return
        state.project.name = name
        state.project.updatedAt = deps.clock.now()
      })
    },
  }
}
