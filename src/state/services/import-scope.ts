// unit-118 (issue #66, [RULING] plan § M6): the UNDO SCOPE service.
//
// Undo = transcript EDITS only. Media intake (the probe reply that sets the
// media: `buildProjectFromAsset`/media-set) and user caption import (the
// `captions-import` command the FR-104.9 dialog confirms) are JOB-OUTPUT
// dispatches here: they mutate the project through `applyWithoutHistory` —
// the same frozen-legal wrapper `transcribe-commit.ts` / `translation-apply.ts`
// already use — so ⌘Z never reverts an import or a media-set; it reverts the
// last real EDIT (or nothing). The frozen FR-102 `temporal` configuration
// (src/state/history.ts) is UNTOUCHED: this service changes only WHICH
// dispatches record steps.
//
// The two explicit NON-keyboard removal actions (⋯-menu / Media-tab items —
// NEVER keyboard bindings, FR-118.6) are dispatched `applyWithoutHistory`
// too, so a removal is itself not undoable. "Imported captions" is derived
// EXACTLY from what an import wrote: the block/speaker ids recorded at apply
// time (never a guessed predicate), cleared against the SAME project — and
// an imported speaker survives while any remaining block references it
// (never over-clear). Translation entries of removed rows drop through the
// REAL invariant-10 rules (the same hook the undoable delete commands run).
//
// SECURITY-03: nothing here reads or logs block TEXT; ids/counts only.

import type { MediaAsset, Project } from '../../engine/model'
import { REAL_TRANSLATION_RULES } from '../../engine/translate/track'
import { buildProjectFromAsset } from '../project'
import type { CaptionsImportPayload, CommandReject } from '../commands'
import { findExistingOverlap } from '../commands/validators'
import type { EditorApp } from '../history'
import type { CaptionImportResult } from './intake'
import { createBlankAsset, isBlankMediaAsset } from './persistence'

export interface ImportScopeService {
  /**
   * The user caption-import apply (FR-104.9 dialog confirm): the SAME frozen
   * `captions-import` reducer (validation intact — a reject writes nothing),
   * committed under `applyWithoutHistory` — never an undo step.
   */
  applyCaptionsImport(payload: CaptionsImportPayload): CommandReject | null /** The media-intake project creation (probe reply) — media-set, no step. */
  applyIntakeProject(asset: MediaAsset, captionImport: CaptionImportResult | undefined): void
  /**
   * The FR-113.3 blank-row fill (New project → drop): the SAME project shape
   * `loadProject` would receive (identity + name ride the row), applied
   * without a step (media-set doctrine, unit-118).
   */
  applyBlankFill(id: string, name: string, asset: MediaAsset, captionImport: CaptionImportResult | undefined): void
  /** `remove-media` (non-keyboard menu item): clears the media from the stage/project. Not undoable. */
  removeMedia(): void
  /** `remove-imported-captions` (non-keyboard menu item): clears exactly the imported rows. Not undoable. */
  removeImportedCaptions(): void
  hasMedia(): boolean
  hasImportedCaptions(): boolean
}

interface ImportRecord {
  projectId: string
  /** The block ids the import(s) wrote — the ONLY removal set (no guessing). */
  blockIds: Set<string>
  /** The speaker ids the import(s) minted (cleared only when unreferenced). */
  speakerIds: Set<string>
}

export function createImportScopeService(app: EditorApp, deps: { now?: () => number; stage?: { setMediaSource(url: string | null): void } } = {}): ImportScopeService {
  const now = deps.now ?? ((): number => Date.now())
  let imported: ImportRecord | null = null

  const currentProject = (): Project | null => app.project.getState().project

  function record(projectId: string, blockIds: readonly string[], speakerIds: readonly string[]): void {
    if (imported === null || imported.projectId !== projectId) imported = { projectId, blockIds: new Set(blockIds), speakerIds: new Set(speakerIds) }
    else {
      for (const id of blockIds) imported.blockIds.add(id)
      for (const id of speakerIds) imported.speakerIds.add(id)
    }
  }

  /**
   * CC-118.4: fold a job-output effect into the RECORDED snapshots too, so
   * ⌘Z reverting a genuine prior edit never reverts the job output (a
   * recorded snapshot predating the import would otherwise resurrect
   * "no media / no imported rows"). The fold MIRRORS what the frozen
   * reducer/builder did (replace vs append included) — CC-118.5's step
   * count, merge window and the ≥100-step invariant are untouched.
   */
  function fold(projectId: string, mutate: (project: Project) => void, baseline?: Project): void {
    app.foldIntoHistory(projectId, mutate, baseline)
  }

  /** Mirror of `buildProjectFromAsset`'s write onto a recorded snapshot
   *  (media + any intake captions ride the SAME id; edits on top stay). */
  function foldIntake(snapshot: Project, asset: MediaAsset, captionImport: CaptionImportResult | undefined): void {
    snapshot.asset = structuredClone(asset)
    if (captionImport !== undefined) {
      const existing = new Set(snapshot.blocks.map((block) => block.id))
      const additions = structuredClone(captionImport.blocks).filter((block) => !existing.has(block.id))
      snapshot.blocks = [...snapshot.blocks, ...additions].sort((a, b) => a.start - b.start)
      snapshot.captionOrigin = 'imported'
    }
  }

  return {
    applyCaptionsImport(payload): CommandReject | null {
      const command = app.getCommand('captions-import')
      if (command === undefined) throw new Error('UNKNOWN_COMMAND:captions-import')
      let rejection: CommandReject | null = null
      app.applyWithoutHistory((draft) => {
        // The frozen reducer validates FIRST and mutates only on acceptance
        // (a returned reject means ZERO draft mutation — CC-102.3 discipline),
        // so a reject under the paused history stays a pure no-op.
        const result = command.reduce(draft as never, payload)
        if (result !== null) rejection = result
      })
      if (rejection === null) {
        const project = currentProject()
        if (project !== null) {
          record(
            project.id,
            payload.blocks.map((block) => block.id),
            (payload.speakers ?? []).map((speaker) => speaker.id),
          )
          const importedBlocks = payload.blocks.map((block) => ({ ...block, words: block.words.map((word) => ({ ...word })) }))
          const extraSpeakers = (payload.speakers ?? []).map((speaker) => ({ ...speaker }))
          const replace = payload.replace === true
          fold(project.id, (snapshot) => {
            // Mirror the frozen reducer on every recorded snapshot.
            const existing = new Set(snapshot.blocks.map((block) => block.id))
            // m1 (#66 review): the reducer validated an APPEND only against the
            // CURRENT track (captions-import findExistingOverlap), but a PAST
            // snapshot may still hold a block a later undoable delete removed —
            // folding the addition in unconditionally would materialize two
            // overlapping blocks when ⌘Z restores that snapshot, violating
            // domain invariant 1. Re-apply the SAME reducer guard PER SNAPSHOT:
            // skip any addition overlapping a block already present in THIS
            // snapshot (per-snapshot, not global). `additions` reads the
            // pre-mutation snapshot.blocks.
            const additions = replace ? [] : importedBlocks.filter((block) => !existing.has(block.id) && !findExistingOverlap(snapshot.blocks, block))
            // m2 (#66 review): the replace branch INTENTIONALLY bakes the
            // replacement into past snapshots — a genuine pre-replace-import
            // edit therefore leaves a ⌘Z step whose visible track is unchanged
            // (the counter still decrements). That is the undo-scope [RULING]'s
            // intent: the pre-import state is deliberately unreachable. It must
            // NOT be collapsed/dedup'd — dropping that snapshot would change the
            // recorded step count (CC-118.5) and re-introduce undoable import.
            snapshot.blocks = replace ? structuredClone(importedBlocks) : [...snapshot.blocks, ...structuredClone(additions)].sort((a, b) => a.start - b.start)
            for (const speaker of structuredClone(extraSpeakers)) {
              if (!snapshot.speakers.some((known) => known.id === speaker.id)) snapshot.speakers.push(speaker)
            }
            snapshot.captionOrigin = 'imported'
          })
        }
      }
      return rejection
    },

    applyIntakeProject(asset, captionImport): void {
      const built = buildProjectFromAsset(asset, captionImport, now())
      app.applyWithoutHistory((draft) => {
        draft.project = structuredClone(built)
      })
      if (captionImport !== undefined)
        record(
          built.id,
          captionImport.blocks.map((block) => block.id),
          [],
        )
      fold(built.id, (snapshot) => foldIntake(snapshot, asset, captionImport), built)
    },

    applyBlankFill(id, name, asset, captionImport): void {
      // The identical shape `project.loadProject` receives (FR-113.3), minus
      // the history step — the media-set is not an edit.
      const built = { ...buildProjectFromAsset(asset, captionImport, now()), id, name }
      app.applyWithoutHistory((draft) => {
        draft.project = built
      })
      if (captionImport !== undefined)
        record(
          id,
          captionImport.blocks.map((block) => block.id),
          [],
        )
      fold(id, (snapshot) => foldIntake(snapshot, asset, captionImport), built)
    },

    removeMedia(): void {
      const project = currentProject()
      if (project === null || isBlankMediaAsset(project.asset)) return
      app.applyWithoutHistory((draft) => {
        if (draft.project === null) return
        draft.project.asset = createBlankAsset()
        draft.project.updatedAt = now()
      })
      // The stage element must drop the source too (the FR-113.3
      // activateNewProject precedent) — the asset alone would leave the
      // <video> playing on — and the playhead belongs to the media.
      deps.stage?.setMediaSource(null)
      app.editor.setPlayhead(0)
      // CC-118.3: the removal is itself non-undoable — no recorded snapshot
      // may still carry the media back in on a later ⌘Z.
      fold(project.id, (snapshot) => {
        snapshot.asset = createBlankAsset()
      })
    },

    removeImportedCaptions(): void {
      const project = currentProject()
      if (project === null || imported === null) return
      const entry = imported
      if (entry.projectId !== project.id) {
        imported = null
        return
      }
      const applyRemovalTo = (target: Project): void => {
        const removed = target.blocks.filter((block) => entry.blockIds.has(block.id))
        target.blocks = target.blocks.filter((block) => !entry.blockIds.has(block.id))
        for (const block of removed) REAL_TRANSLATION_RULES.onBlockDelete(target, block.id)
        // An imported speaker goes only when NOTHING surviving references it.
        const referenced = new Set<string>()
        for (const block of target.blocks) {
          referenced.add(block.speakerId)
          for (const word of block.words) if (word.speakerId !== undefined) referenced.add(word.speakerId)
        }
        target.speakers = target.speakers.filter((speaker) => !entry.speakerIds.has(speaker.id) || referenced.has(speaker.id))
        target.updatedAt = now()
      }
      app.applyWithoutHistory((draft) => {
        if (draft.project === null) return
        applyRemovalTo(draft.project)
      })
      // CC-118.3: non-undoable both ways — no recorded snapshot of THIS
      // project may resurrect the removed rows on a later ⌘Z.
      fold(project.id, applyRemovalTo)
      imported = null
    },

    hasMedia(): boolean {
      const project = currentProject()
      return project !== null && !isBlankMediaAsset(project.asset)
    },

    hasImportedCaptions(): boolean {
      const project = currentProject()
      const entry = imported
      if (project === null || entry === null || entry.projectId !== project.id) return false
      return project.blocks.some((block) => entry.blockIds.has(block.id))
    },
  }
}
