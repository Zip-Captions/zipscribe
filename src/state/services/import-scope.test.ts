// unit-118 (L1/L2, node): the undo-scope service (#66, [RULING] plan § M6).
// Undo = transcript EDITS only: media intake (media-set via buildProjectFromAsset)
// and user caption import land through `applyWithoutHistory`, so ⌘Z never
// reverts an import/media-set — it reverts the last real edit (or nothing).
// The two explicit NON-keyboard removal actions (`remove-media` /
// `remove-imported-captions` semantics) clear exactly what import wrote and are
// themselves NON-undoable. The frozen FR-102 `temporal` config is untouched —
// only WHICH dispatches record steps changes (CC-118.8 pins the config).
// SECURITY-03: assertions read ids/counts/codes only.
import { describe, expect, test } from 'vitest'
import { createEditorApp } from '../history'
import type { EditorApp } from '../history'
import { createImportScopeService } from './import-scope'
import type { ImportScopeService } from './import-scope'
import type { RafDriver } from './playback/arbitrator'
import type { CaptionImportResult } from './intake'
import type { CaptionBlock, MediaAsset, Project, Speaker } from '../../engine/model'

const rafs: RafDriver = { request: () => 0, cancel: () => undefined, frame: () => undefined }

const ASSET: MediaAsset = {
  id: 'a118',
  name: 'media-118.mp4',
  kind: 'video',
  container: 'mp4',
  audioCodec: 'aac',
  videoCodec: 'avc1',
  duration: 120,
  width: 640,
  height: 360,
  fps: 30,
  fingerprint: { name: 'media-118.mp4', size: 1, durationMs: 120_000, sampleHashes: ['a', 'b', 'c'] },
}

const SEED_ASSET: MediaAsset = {
  id: 'a118-seed',
  name: 'seed-media.mp4',
  kind: 'video',
  container: 'mp4',
  audioCodec: 'aac',
  videoCodec: 'avc1',
  duration: 30,
  width: 640,
  height: 360,
  fps: 30,
  fingerprint: { name: 'seed-media.mp4', size: 1, durationMs: 30_000, sampleHashes: ['s', 's', 's'] },
}

const SPEAKERS: Speaker[] = [{ id: 'SPK_1', label: 'Speaker 1', color: '#4c8dff' }]

function importedBlock(id: string, start: number, text: string): CaptionBlock {
  return { id, start, end: start + 0.9, text, words: [{ text, start, end: start + 0.9, timing: 'estimated' }], speakerId: 'SPK_1' }
}

function intakeResult(blocks: CaptionBlock[]): CaptionImportResult {
  return { report: { format: 'srt', encoding: 'utf-8', cues: blocks.length, blocks: blocks.length, detectedLanguage: null, adjustments: [] }, blocks }
}

function seedProject(blocks: CaptionBlock[], asset: MediaAsset = SEED_ASSET): Project {
  return {
    id: 'proj_118',
    name: 'unit118 seed',
    schemaVersion: 1,
    asset,
    blocks,
    captionOrigin: 'transcribed',
    translations: [],
    speakers: SPEAKERS.map((s) => ({ ...s })),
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
    transcription: 'complete',
    updatedAt: 1_730_000_000_000,
  }
}

interface Harness {
  app: EditorApp
  scope: ImportScopeService
  now: { value: number }
  project: () => Project | null
  blockIds: () => string[]
}

function harness(blocks: CaptionBlock[] = []): Harness {
  const now = { value: 1_730_000_000_000 }
  const app = createEditorApp({ clock: { now: () => now.value }, rafs, initialProject: seedProject(blocks) })
  const scope = createImportScopeService(app, { now: () => now.value })
  return {
    app,
    scope,
    now,
    project: () => app.project.getState().project,
    blockIds: () => (app.project.getState().project?.blocks ?? []).map((b) => b.id),
  }
}

/** Advance past the FR-102 merge window so successive edits are separate steps. */
function edit(h: Harness, blockId: string, text: string): void {
  h.now.value += 2_000
  const reject = h.app.dispatch('block-edit-text', { blockId, text })
  expect(reject, `edit ${blockId} accepted`).toBeNull()
}

describe('CC-118.4: media intake and user caption import are NOT undo steps', () => {
  test('CC-118.4: media-set via the intake path records NO history step — ⌘Z after it leaves the media on the stage', () => {
    const h = harness([])
    const before = h.app.history.undoCount()
    h.scope.applyIntakeProject(ASSET, undefined)
    expect(h.app.history.undoCount(), 'media intake creates no history step (applyWithoutHistory)').toBe(before)
    h.app.history.undo()
    const project = h.project()
    expect(project, '⌘Z never reverts the media-set — the project survives').not.toBeNull()
    expect(project?.asset.name, 'the media is still on the stage').toBe(ASSET.name)
  })

  test('CC-118.4: a caption import records NO history step — ⌘Z after it leaves the imported rows intact', () => {
    const h = harness([])
    const before = h.app.history.undoCount()
    const reject = h.scope.applyCaptionsImport({ blocks: [importedBlock('blk-1', 0, 'one'), importedBlock('blk-2', 1, 'two')], speakers: SPEAKERS, replace: true })
    expect(reject, 'the frozen captions-import reducer accepts the payload').toBeNull()
    expect(h.blockIds(), 'the import wrote its rows').toEqual(['blk-1', 'blk-2'])
    expect(h.app.history.undoCount(), 'the import creates no history step').toBe(before)
    h.app.history.undo()
    expect(h.blockIds(), '⌘Z after the import leaves the imported rows intact').toEqual(['blk-1', 'blk-2'])
    expect(h.project()?.asset.name, 'and leaves the media intact').toBe(SEED_ASSET.name)
  })

  test('CC-118.4: a genuine edit BEFORE an import is still undoable — ⌘Z reverts ONLY the edit', () => {
    const h = harness([importedBlock('blk-a', 0, 'alpha'), importedBlock('blk-b', 1, 'beta')])
    edit(h, 'blk-a', 'alpha edited')
    const steps = h.app.history.undoCount()
    expect(steps, 'the edit recorded exactly one step').toBe(1)
    const reject = h.scope.applyCaptionsImport({ blocks: [importedBlock('blk-c', 2, 'gamma')], replace: false })
    expect(reject).toBeNull()
    expect(h.app.history.undoCount(), 'the append-import added no step').toBe(steps)
    h.app.history.undo()
    expect(h.project()?.blocks.find((b) => b.id === 'blk-a')?.text, 'the edit undoes').toBe('alpha')
    expect(h.blockIds(), 'the appended import SURVIVES the undo').toEqual(['blk-a', 'blk-b', 'blk-c'])
  })

  test('CC-118.4: edit + import then ⌘Z reverts only the edit (import+edit-then-⌘Z) — and a second ⌘Z does not un-import', () => {
    const h = harness([importedBlock('blk-a', 0, 'alpha')])
    edit(h, 'blk-a', 'alpha edited')
    const reject = h.scope.applyCaptionsImport({ blocks: [importedBlock('blk-1', 5, 'imported one')], replace: false })
    expect(reject).toBeNull()
    h.app.history.undo()
    expect(h.project()?.blocks.find((b) => b.id === 'blk-a')?.text, 'the edit is what ⌘Z reverted').toBe('alpha')
    expect(h.blockIds(), 'the imported row is untouched by ⌘Z').toEqual(['blk-a', 'blk-1'])
    h.app.history.undo()
    expect(h.blockIds(), 'a second ⌘Z never un-imports (nothing left to undo except nothing)').toEqual(['blk-a', 'blk-1'])
    expect(h.project()?.asset.name, 'and never removes the media').toBe(SEED_ASSET.name)
  })

  test('CC-118.4: an invalid import payload still rejects with a CODE and writes nothing (frozen reducer validation is kept on the non-undoable path)', () => {
    const h = harness([])
    const before = h.app.history.undoCount()
    const reject = h.scope.applyCaptionsImport({ blocks: [importedBlock('blk-dup', 0, 'one'), importedBlock('blk-dup', 1, 'two')], replace: true })
    expect(reject?.code, 'duplicate ids reject').toBe('INVALID_PAYLOAD')
    expect(h.blockIds(), 'zero mutation on reject').toEqual([])
    expect(h.app.history.undoCount(), 'and no history step').toBe(before)
  })

  test('CC-118.4: the frozen dispatch path is UNCHANGED — a raw captions-import dispatch still records one undo step (FR-102 command system intact)', () => {
    const h = harness([])
    const reject = h.app.dispatch('captions-import', { blocks: [importedBlock('blk-x', 0, 'x')], speakers: SPEAKERS, replace: true })
    expect(reject).toBeNull()
    expect(h.app.history.undoCount(), 'the frozen command surface still records steps through dispatch').toBe(1)
    h.app.history.undo()
    expect(h.blockIds(), 'and undo reverts it (the COMMAND stays undoable — only the UI call sites moved)').toEqual([])
  })

  test('CC-118.4: the FR-113.3 blank-row fill (New project → drop) lands media+captions with NO step, and mirrors onto the pre-fill snapshot so ⌘Z keeps them', () => {
    const h = harness([importedBlock('blk-a', 0, 'alpha')])
    edit(h, 'blk-a', 'alpha edited') // ONE genuine step first → a recorded snapshot for the fill to mirror
    const before = h.app.history.undoCount()
    expect(before, 'the edit made exactly one step').toBe(1)
    // FR-113.3: the fill rides the SAME row id, so the fold mirrors onto the
    // pre-fill snapshot (project.id match in foldIntoHistory) too.
    h.scope.applyBlankFill('proj_118', 'Filled', ASSET, intakeResult([importedBlock('fill-1', 0, 'filled one')]))
    expect(h.app.history.undoCount(), 'the blank fill records NO history step (applyWithoutHistory)').toBe(before)
    const project = h.project()
    expect(project?.name, 'the fill set the row name').toBe('Filled')
    expect(project?.asset.name, 'the fill landed the media').toBe(ASSET.name)
    expect(h.blockIds(), 'the fill landed its caption row').toEqual(['fill-1'])
    expect(h.scope.hasImportedCaptions(), 'the fill’s rows are tracked for removal').toBe(true)
    h.app.history.undo()
    const reverted = h.project()
    expect(reverted?.blocks[0]?.text, '⌘Z reverts the genuine pre-fill edit').toBe('alpha')
    expect(h.blockIds(), 'the filled caption row SURVIVES the undo (mirrored onto the snapshot)').toContain('fill-1')
    expect(reverted?.asset.name, 'and so does the media (mirrored)').toBe(ASSET.name)
  })

  test('CC-118.4 (#66 m1): an append-import that overlaps a block a LATER undoable-delete will resurrect is NOT folded into that pre-delete snapshot (⌘Z never yields an overlapping track)', () => {
    // Seed A[0..0.9] and B[10..10.9].
    const h = harness([importedBlock('blk-A', 0, 'a'), importedBlock('blk-B', 10, 'b')])
    // Undoable-delete B → records S_pre (which STILL holds B) into the past.
    h.now.value += 2_000
    expect(h.app.dispatch('block-delete', { blockId: 'blk-B' }), 'the undoable delete is accepted').toBeNull()
    const steps = h.app.history.undoCount()
    expect(steps, 'the delete recorded one undo step').toBeGreaterThanOrEqual(1)
    // Append-import C[10.5..11.4], overlapping where B was. The reducer accepts
    // it against the CURRENT track (B is gone) and adds it to the live draft.
    const reject = h.scope.applyCaptionsImport({ blocks: [importedBlock('blk-C', 10.5, 'c')], replace: false })
    expect(reject, 'the append is valid against the current (B-less) track').toBeNull()
    expect(h.blockIds(), 'the live draft carries the appended import').toEqual(['blk-A', 'blk-C'])
    expect(h.app.history.undoCount(), 'the import added no step').toBe(steps)
    // ⌘Z restores S_pre (still holding B). PRE-m1 the fold had forced C into
    // S_pre too → B AND C overlapping (domain invariant 1 violated). The
    // per-snapshot reducer guard must SKIP C there (it overlaps B).
    h.app.history.undo()
    const restored = (h.project()?.blocks ?? []).map((b) => b.id)
    expect(restored, 'the restored pre-delete snapshot keeps B and never gains the overlapping import C').toEqual(['blk-A', 'blk-B'])
    const blocks = h.project()?.blocks ?? []
    for (let i = 0; i < blocks.length; i += 1)
      for (let j = i + 1; j < blocks.length; j += 1) {
        const a = blocks[i]
        const b = blocks[j]
        if (a === undefined || b === undefined) continue
        expect(a.start < b.end && b.start < a.end, `restored S_pre: ${a.id} and ${b.id} do not overlap (invariant 1)`).toBe(false)
      }
  })
})

describe('CC-118.3: explicit Remove media / Remove imported captions actions', () => {
  test('CC-118.3: Remove imported captions clears EXACTLY the rows the import wrote (non-imported rows stay)', () => {
    const h = harness([importedBlock('seed-1', 0, 'seed row'), importedBlock('seed-2', 1, 'seed row two')])
    const reject = h.scope.applyCaptionsImport({ blocks: [importedBlock('imp-1', 5, 'imported one'), importedBlock('imp-2', 6, 'imported two')], replace: false })
    expect(reject).toBeNull()
    expect(h.scope.hasImportedCaptions(), 'the import is tracked for removal').toBe(true)
    h.scope.removeImportedCaptions()
    expect(h.blockIds(), 'imported rows cleared, non-imported rows untouched').toEqual(['seed-1', 'seed-2'])
    expect(h.scope.hasImportedCaptions(), 'the import record is consumed').toBe(false)
  })

  test('CC-118.3: Remove imported captions clears the media+captions INTAKE rows too (buildProjectFromAsset wrote them)', () => {
    const h = harness([])
    h.scope.applyIntakeProject(ASSET, {
      report: { format: 'srt', encoding: 'utf-8', cues: 2, blocks: 2, detectedLanguage: null, adjustments: [] },
      blocks: [importedBlock('intake-1', 0, 'intake one'), importedBlock('intake-2', 1, 'intake two')],
    })
    expect(h.blockIds()).toEqual(['intake-1', 'intake-2'])
    expect(h.scope.hasImportedCaptions()).toBe(true)
    h.scope.removeImportedCaptions()
    expect(h.blockIds(), 'the intake-caption rows are exactly what the import wrote').toEqual([])
    expect(h.project()?.asset.name, "media stays (that is Remove media's job)").toBe(ASSET.name)
  })

  test('CC-118.3: both removal actions are NON-undoable — ⌘Z after either does not restore', () => {
    const h = harness([importedBlock('keep-1', 0, 'keep')])
    h.scope.applyCaptionsImport({ blocks: [importedBlock('imp-1', 5, 'imp')], replace: false })
    const steps = h.app.history.undoCount()
    h.scope.removeImportedCaptions()
    expect(h.app.history.undoCount(), 'remove-imported-captions records no step').toBe(steps)
    h.app.history.undo()
    expect(h.blockIds(), '⌘Z does not restore the removed imported rows').toEqual(['keep-1'])

    h.scope.removeMedia()
    expect(h.app.history.undoCount(), 'remove-media records no step either').toBe(steps)
    h.app.history.undo()
    const project = h.project()
    expect(project?.asset.name, '⌘Z does not restore the removed media').toBe('')
    expect(project?.asset.duration, 'asset is back to the blank state').toBe(0)
  })

  test('CC-118.3: Remove media clears the media from the stage/project and leaves the rows; hasMedia gates it', () => {
    const h = harness([importedBlock('blk-a', 0, 'alpha')])
    expect(h.scope.hasMedia(), 'media present before removal').toBe(true)
    h.scope.removeMedia()
    const project = h.project()
    expect(project?.asset.name, 'media cleared').toBe('')
    expect(project?.asset.duration, 'the stage asset is blank').toBe(0)
    expect(h.blockIds(), 'the transcript rows survive (rows are not media)').toEqual(['blk-a'])
    expect(h.scope.hasMedia(), 'removed → not removable again').toBe(false)
  })

  test('CC-118.3: Remove media detaches the stage source and re-homes the playhead (the <video> never keeps playing on)', () => {
    const calls: (string | null)[] = []
    const now = { value: 1_730_000_000_000 }
    const app = createEditorApp({ clock: { now: () => now.value }, rafs, initialProject: seedProject([importedBlock('blk-a', 0, 'alpha')]) })
    const scope = createImportScopeService(app, {
      now: () => now.value,
      stage: {
        setMediaSource: (url) => {
          calls.push(url)
        },
      },
    })
    app.editor.setPlayhead(12.5)
    scope.removeMedia()
    expect(calls, 'the stage source is detached (exactly one clear)').toEqual([null])
    expect(app.editor.getState().playhead, 'the playhead belongs to the removed media').toBe(0)
  })

  test('CC-118.3: the imported-speakers set clears only when no surviving block references it (never over-clear)', () => {
    const h = harness([])
    const extra: Speaker = { id: 'SPK_9', label: 'Imported voice', color: '#ff0000' }
    const reject = h.scope.applyCaptionsImport({ blocks: [{ ...importedBlock('imp-1', 0, 'one'), speakerId: 'SPK_9' }, importedBlock('imp-2', 1, 'two')], speakers: [extra], replace: true })
    expect(reject).toBeNull()
    expect(
      h.project()?.speakers.some((s) => s.id === 'SPK_9'),
      'the imported speaker registered',
    ).toBe(true)
    // Keep imp-2 alive by removing it from the record is not possible — instead remove
    // all imported rows and check the speaker follows; then the referenced-keep case:
    h.scope.removeImportedCaptions()
    expect(
      h.project()?.speakers.some((s) => s.id === 'SPK_9'),
      'unreferenced imported speaker cleared with its rows',
    ).toBe(false)

    const h2 = harness([importedBlock('seed-1', 0, 'seed')])
    const reject2 = h2.scope.applyCaptionsImport({ blocks: [importedBlock('imp-1', 5, 'imp')], speakers: [extra], replace: false })
    expect(reject2).toBeNull()
    // A surviving NON-imported block referencing the imported speaker must keep it.
    h2.now.value += 2_000
    // Direct draft reference (NOT `speaker-assign` — the default speaker
    // engine seam throws SPEAKER_ENGINE_UNAVAILABLE on word reassignment).
    h2.app.applyWithoutHistory((draft) => {
      const seed = draft.project?.blocks.find((b) => b.id === 'seed-1')
      if (seed !== undefined) seed.speakerId = 'SPK_9'
    })
    h2.scope.removeImportedCaptions()
    expect(
      h2.project()?.speakers.some((s) => s.id === 'SPK_9'),
      'referenced speaker SURVIVES — never over-clear',
    ).toBe(true)
  })

  test('CC-118.3: remove-imported-captions mirrors invariant 10 — translation entries of removed rows drop (REAL rules onBlockDelete)', () => {
    const h = harness([])
    h.scope.applyCaptionsImport({ blocks: [importedBlock('imp-1', 0, 'one')], speakers: SPEAKERS, replace: true })
    const add = h.app.dispatch('translation-add-track', { language: 'fr', origin: 'imported' })
    expect(add).toBeNull()
    h.app.applyWithoutHistory((draft) => {
      const track = draft.project?.translations.find((t) => t.language === 'fr')
      if (track !== undefined) track.entries['imp-1'] = { text: 'un', status: 'translated', sourceHash: 'h' }
    })
    h.scope.removeImportedCaptions()
    const track = h.project()?.translations.find((t) => t.language === 'fr')
    expect(track?.entries['imp-1'], 'the entry of the removed row is gone (invariant 10)').toBeUndefined()
  })

  test('CC-118.3: two imports into the SAME project ACCUMULATE their ids — Remove clears exactly the union', () => {
    const h = harness([importedBlock('seed-1', 0, 'seed row')])
    expect(h.scope.applyCaptionsImport({ blocks: [importedBlock('imp-1', 5, 'i one')], replace: false })).toBeNull()
    expect(h.scope.applyCaptionsImport({ blocks: [importedBlock('imp-2', 9, 'i two')], replace: false })).toBeNull()
    expect(h.blockIds(), 'both imports landed').toEqual(['seed-1', 'imp-1', 'imp-2'])
    expect(h.scope.hasImportedCaptions(), 'the accumulated import is tracked').toBe(true)
    h.scope.removeImportedCaptions()
    expect(h.blockIds(), 'the union of BOTH imports is cleared; the non-imported seed row survives').toEqual(['seed-1'])
    expect(h.scope.hasImportedCaptions(), 'the merged record is consumed').toBe(false)
  })

  test('CC-118.3: a stale import record from a DIFFERENT project is ignored and cleared — it never removes the current project’s rows', () => {
    const h = harness([importedBlock('blk-a', 0, 'alpha')])
    // Record an import against proj_118…
    expect(h.scope.applyCaptionsImport({ blocks: [importedBlock('imp-1', 5, 'stale')], replace: false })).toBeNull()
    // …then move the working project to a DIFFERENT id. applyBlankFill with NO
    // captions does not record, so `imported` still points at the OLD project.
    h.scope.applyBlankFill('proj_other', 'Other', ASSET, undefined)
    // A row that belongs to the CURRENT (different) project.
    expect(h.app.dispatch('captions-import', { blocks: [importedBlock('keep-2', 0, 'keep me')], speakers: SPEAKERS, replace: true })).toBeNull()
    expect(h.project()?.id, 'working project switched to a different id').toBe('proj_other')
    expect(h.blockIds(), 'the current project holds its own row').toEqual(['keep-2'])
    h.scope.removeImportedCaptions()
    expect(h.blockIds(), 'the current project’s rows are untouched (the record is for another project)').toEqual(['keep-2'])
    expect(h.scope.hasImportedCaptions(), 'the stale record is cleared').toBe(false)
  })
})

describe('CC-118.5: real block edits stay undoable/redoable — FR-102 merge window + ≥100-step invariant', () => {
  test('CC-118.5: block edits undo/redo exactly (⌘Z/⌘⇧Z semantics through the history API)', () => {
    const h = harness([importedBlock('blk-a', 0, 'alpha'), importedBlock('blk-b', 1, 'beta')])
    edit(h, 'blk-a', 'alpha edited')
    h.app.history.undo()
    expect(h.project()?.blocks[0]?.text).toBe('alpha')
    h.app.history.redo()
    expect(h.project()?.blocks[0]?.text, 'redo re-applies').toBe('alpha edited')
  })

  test('CC-118.5: the FR-102 merge window still coalesces same-block edits < 1000 ms into ONE step', () => {
    const h = harness([importedBlock('blk-a', 0, 'alpha')])
    edit(h, 'blk-a', 'one')
    h.now.value += 500
    const reject = h.app.dispatch('block-edit-text', { blockId: 'blk-a', text: 'two' })
    expect(reject).toBeNull()
    expect(h.app.history.undoCount(), 'coalesced: one step').toBe(1)
    h.app.history.undo()
    expect(h.project()?.blocks[0]?.text).toBe('alpha')
  })

  test('CC-118.5: the ≥100 undo-step invariant survives the undo-scope change', () => {
    const blocks = Array.from({ length: 120 }, (_, i) => importedBlock(`blk-e${i}`, i, `row ${i}`))
    const h = harness(blocks)
    for (let i = 0; i < 120; i += 1) edit(h, `blk-e${i}`, `row ${i} edited`)
    expect(h.app.history.undoCount(), '≥ 100 distinct undo steps available (frozen limit 150)').toBeGreaterThanOrEqual(100)
    h.app.history.undo(120)
    expect(h.project()?.blocks[119]?.text, 'the 120th step still undoes').toBe('row 119')
  })

  test('CC-118.5: a removal between edits ends no user step — edits on either side of remove-media stay individually undoable', () => {
    const h = harness([importedBlock('blk-a', 0, 'alpha')])
    edit(h, 'blk-a', 'first')
    h.scope.removeMedia()
    edit(h, 'blk-a', 'second')
    expect(h.app.history.undoCount(), 'two steps (the removal is step-free)').toBe(2)
    h.app.history.undo()
    expect(h.project()?.blocks[0]?.text).toBe('first')
    h.app.history.undo()
    expect(h.project()?.blocks[0]?.text).toBe('alpha')
  })
})
