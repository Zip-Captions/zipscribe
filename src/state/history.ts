// Editor app composition + zundo history (FR-102.1/FR-102.2, US-2.1.4).
//
// One zustand vanilla store roots `{ project, editor }`; `temporal` (zundo
// 2.3.0) wraps it with the FROZEN configuration: `limit: 150`,
// `partialize: { project }` — the UI-only `editor` slice is therefore
// `undoable:false` (no editor mutation creates a step, undo never moves the
// playhead/selection), and `equality` on the project REFERENCE (immer keeps
// the reference for untouched subtrees) makes project-unchanging commits
// step-free. `jumpable:false`: the history surface is undo/redo/clear only —
// ASSUMPTION (frozen contract): zundo 2.3.0 has NO jump API, so the setting
// is expressed by API absence (contract.test asserts none appears).
//
// US-2.1.4 merge window: consecutive accepted `block-edit-text` commands for
// the SAME blockId within EDIT_TEXT_MERGE_WINDOW_MS (injected `clock.now()`,
// exclusive upper bound — `< 1000 ms` coalesce, `≥ 1000 ms` separate) collapse
// into ONE undo step via temporal pause/resume around the coalesced commit.
// Any other accepted command ends the chain.
//
// Reducer invalid-payload discipline: `reduce` runs INSIDE an immer produce;
// a returned CommandReject throws a sentinel that aborts the draft — the
// store is never written, so "invalid payload → typed rejection, zero
// mutation, no history step" is structural (protocol Failure codes —
// SECURITY-03: rejections carry CODES + id/number tokens only).

import { createStore } from 'zustand/vanilla'
import { temporal } from 'zundo'
import { produce } from 'immer'

import type { Project } from '../engine/model'
import type { MediaClock } from './services/playback/media-clock'
import type { RafDriver, SyncArbitrator } from './services/playback/arbitrator'
import { createSyncArbitrator } from './services/playback/arbitrator'
import { REAL_TRANSLATION_RULES } from '../engine/translate/track'
import { buildEditorCommands, buildUnit104Commands, buildUnit301Commands, buildUnit201Commands, DEFAULT_BLOCKIZER, NOT_IMPLEMENTED_SPEAKER_ENGINE, type Blockizer, type CommandDeps, type SpeakerEngine } from './commands'
import type { CommandId, CommandPayloads, CommandReject, EditorCommand, BlockEditTextPayload, TransportRatePayload } from './commands'
import type { EditorStore, EditorUiStateInternal } from './editor'
import { createInitialEditorState, makeEditorActions } from './editor'
import type { ProjectStore } from './project'
import { buildProjectFromAsset, warnRenameWithoutProject } from './project'
import { newUuid } from './ids'

export type { Blockizer, SpeakerEngine } from './commands'

/** Frozen zundo configuration (FR-102.2). */
export const ZUNDO_LIMIT = 150 as const
/** The limit as a TYPE — the single home of the number (contract-types.ts derives its frozen marker from here, never restates it). */
export type ZundoLimitType = typeof ZUNDO_LIMIT
export const EDIT_TEXT_MERGE_WINDOW_MS = 1000 as const

/** Consecutive accepted `block-edit-text` commands for the SAME blockId within `EDIT_TEXT_MERGE_WINDOW_MS` (injected `clock.now()`, exclusive upper bound: `< 1000 ms` coalesce, `≥ 1000 ms` separate) collapse into ONE undo step. Any other accepted command ends the merge chain. */
export interface EditorHistoryApi {
  undo(steps?: number): void
  redo(steps?: number): void
  clear(): void
  undoCount(): number
  redoCount(): void
  isTracking(): boolean
}

export interface EditorAppDeps {
  /** Injected wall clock — the merge-window time source (fake in tests). */
  clock: { now(): number }
  rafs: RafDriver
  mediaClock?: MediaClock
  speakerEngine?: SpeakerEngine
  translationRules?: import('../engine/translate/track').TranslationRules
  /** unit-301 EXTENDS (optional): capability gate for machine-origin track adds. */
  translationEngineAvailable?: () => boolean
  blockizer?: Blockizer
  /** Test composition seam: start from a full project (the production
   * composition root omits it — projects arrive via `project.createProject`). */
  initialProject?: Project
}

export interface EditorApp {
  /** The unit-101-frozen ProjectStore (EXTENDS, never breaks its members). */
  project: ProjectStore
  editor: EditorStore
  /** Present when `deps.mediaClock` was given — the single clock owner. */
  arbitrator: SyncArbitrator | null
  getEditorCommands(): readonly EditorCommand[]
  getCommand(id: CommandId): EditorCommand | undefined
  /** Accepted → null (state changed, history step unless UI-only/merged).
   *  Invalid payload → CommandReject, state UNCHANGED, no history step.
   *  Unknown id → throws. */
  dispatch<Id extends CommandId>(id: Id, payload: CommandPayloads[Id]): CommandReject | null
  history: EditorHistoryApi
  /**
   * unit-301 EXTENDS (FR-301.5): apply machine results (translation session
   * batches — like transcribe job output) as JOB OUTPUT: the project mutates
   * with NO history step (temporal paused across the batch). Never for user
   * commands.
   */
  applyWithoutHistory(mutate: (draft: { project: Project | null }) => void): void
  /**
   * unit-118 EXTENDS (#66, CC-118.4): fold a just-applied JOB OUTPUT into
   * the ALREADY-recorded history snapshots of the given project (and, with
   * `baseline`, into empty pre-project snapshots), so a later ⌘Z reverts a
   * genuine prior edit WITHOUT reverting the import — "⌘Z never reverts an
   * import; genuine prior edits still undo". The frozen FR-102 `temporal`
   * configuration is untouched (only the recorded snapshot CONTENTS of the
   * current project are folded; step count/limit/partialize unchanged).
   * Paired with `applyWithoutHistory` — never for user commands.
   */
  foldIntoHistory(projectId: string, fold: (project: Project) => void, baseline?: Project): void
  dispose(): void
}

interface EditorRootInternal {
  project: Project | null
  editor: EditorUiStateInternal
}

const REJECT_SENTINEL = new Error('zipscribe.command-reject')

export function createEditorApp(deps: EditorAppDeps): EditorApp {
  const commandDeps: CommandDeps = {
    clock: deps.clock,
    speakerEngine: deps.speakerEngine ?? NOT_IMPLEMENTED_SPEAKER_ENGINE,
    // unit-301 composition-root flip (frozen 102 contract § '@engine/translate/
    // track@102'): the REAL invariant-10 rules are the production default;
    // NO_OP_TRANSLATION_RULES stays exported from @engine/translate/track for
    // suites that need the stub explicitly.
    translationRules: deps.translationRules ?? REAL_TRANSLATION_RULES,
    blockizer: deps.blockizer ?? DEFAULT_BLOCKIZER,
    newBlockId: () => newUuid('blk'),
    ...(deps.translationEngineAvailable === undefined ? {} : { translationEngineAvailable: deps.translationEngineAvailable }),
  }
  const commands: readonly EditorCommand[] = [...buildEditorCommands(commandDeps), ...buildUnit104Commands(commandDeps), ...buildUnit301Commands(commandDeps), ...buildUnit201Commands(commandDeps)]
  const commandsById = new Map<CommandId, EditorCommand>(commands.map((command) => [command.id, command]))

  let commitState: (next: EditorRootInternal) => void = () => undefined
  const store = createStore<EditorRootInternal>()(
    temporal(
      (set) => {
        commitState = (next) => set(next)
        return {
          project: deps.initialProject === undefined ? null : structuredClone(deps.initialProject),
          editor: createInitialEditorState(),
        }
      },
      {
        limit: ZUNDO_LIMIT,
        partialize: (state) => ({ project: state.project }),
        // Immer keeps subtree references for untouched slices — reference
        // equality IS "project unchanged" (UI-only/no-op commits stay
        // step-free, FR-102.2 `undoable:false` + no-op retime-all).
        equality: (a, b) => a.project === b.project,
      },
    ),
  )
  const temporalStore = () => store.temporal.getState()

  const commit = (mutate: (draft: EditorRootInternal) => void): void => {
    commitState(produce(store.getState(), mutate))
  }

  const editorActions = makeEditorActions(
    (mutate) => commit((root) => mutate(root.editor)),
    () => store.getState().editor,
  )
  const editor: EditorStore = {
    getState: () => store.getState().editor,
    subscribe: store.subscribe,
    ...editorActions,
  }

  // FR-102.3 single clock owner — present exactly when a MediaClock was
  // injected (unit-101 intake-seam doctrine: composition root supplies the
  // element clock; unit-107 swaps in the decoded clock behind the same seam).
  const arbitrator: SyncArbitrator | null = deps.mediaClock === undefined ? null : createSyncArbitrator({ clock: deps.mediaClock, rafs: deps.rafs, onPlayhead: (t) => editorActions.setPlayhead(t) })

  // Stable `{ project }` view object (slice C perf): the root store notifies
  // on EVERY commit — playhead included — and the shell's store→React
  // binding compares `getState()` by reference. Re-wrapping per call would
  // re-render the whole Workbench per rAF frame; the wrapper is refreshed
  // only when the project reference itself changes (immer semantics make
  // that exact).
  let projectView: { project: Project | null } = { project: null }
  const project: ProjectStore = {
    getState: () => {
      const current = store.getState().project
      if (current !== projectView.project) projectView = { project: current }
      return projectView
    },
    subscribe: store.subscribe,
    createProject(asset, captionImport) {
      commit((root) => {
        root.project = buildProjectFromAsset(asset, captionImport, deps.clock.now())
      })
    },
    loadProject(project) {
      // FR-106.5 reopen path (unit-106 slice D EXTENDS, project.ts): the
      // loaded row IS the project — identity and updatedAt are the stored
      // ones (byte-equal reload, CC-106.1); `structuredClone` keeps the
      // handed snapshot immutable (initialProject doctrine). The autosave
      // baseline treats the id sighting as attach-clean.
      commit((root) => {
        root.project = structuredClone(project)
      })
    },
    hasBlocks() {
      const current = store.getState().project
      return current !== null && current.blocks.length >= 1
    },
    setProjectName(name) {
      // FR-122.3 (CC-122.3): THIS is the live project slice (the UI, the e2e
      // bridge and launch-queue all ride `createEditorApp`) — the same
      // static dev-visible warning as project.ts's shell store, for the same
      // silent-null-no-op that rooted the CC-204.8 race (#93 class 2). The
      // with-project commit below is byte-behavior-identical (name +
      // updatedAt; the null path commits nothing — no history step).
      if (store.getState().project === null) {
        warnRenameWithoutProject()
        return
      }
      commit((root) => {
        if (root.project === null) return
        root.project.name = name
        root.project.updatedAt = deps.clock.now()
      })
    },
  }

  let mergeChain: { blockId: string; at: number } | null = null

  function dispatch<Id extends CommandId>(id: Id, payload: CommandPayloads[Id]): CommandReject | null {
    const command = commandsById.get(id)
    if (command === undefined) throw new Error(`UNKNOWN_COMMAND:${String(id)}`)
    let rejection: CommandReject | null = null
    let next: ReturnType<typeof store.getState>
    try {
      next = produce(store.getState(), (draft) => {
        // `as never`: the reducers' state parameter is frozen as the NON-null
        // `EditorRootState` (frozen contract) while the internal root allows a
        // null project (pre-intake apps); `null` makes the direct cast
        // non-assignable both ways, `never` dispatches through the bivariant
        // method parameter. Reducers guard the null case with a typed rejection.
        const result = command.reduce(draft as never, payload)
        if (result !== null) {
          rejection = result
          throw REJECT_SENTINEL
        }
      })
    } catch (error) {
      // The sentinel aborts the immer draft — the store is never written:
      // invalid payload → typed rejection, ZERO mutation, no history step.
      if (error === REJECT_SENTINEL) return rejection
      throw error
    }
    const editText = id === 'block-edit-text' ? (payload as BlockEditTextPayload) : null
    const now = deps.clock.now()
    const coalesce = editText !== null && mergeChain !== null && mergeChain.blockId === editText.blockId && now - mergeChain.at < EDIT_TEXT_MERGE_WINDOW_MS
    if (coalesce) temporalStore().pause()
    commitState(next)
    if (coalesce) temporalStore().resume()
    mergeChain = editText !== null ? { blockId: editText.blockId, at: now } : null
    mirrorTransportToArbitrator(id, payload)
    return rejection
  }

  /** Accepted transport commands drive the single clock owner (FR-102.3):
   *  the reducer owns clamp/validation (UI-only playhead truth), the
   *  arbitrator owns the element — EXACTLY one `clock.seek` per seek-flavored
   *  command (single-seek rule, asserted via the fake clock's call counts). */
  function mirrorTransportToArbitrator(id: CommandId, payload: CommandPayloads[CommandId]): void {
    if (arbitrator === null) return
    const current = store.getState().editor
    switch (id) {
      case 'transport-play':
        arbitrator.play()
        return
      case 'transport-pause':
        arbitrator.pause()
        return
      case 'transport-seek':
      case 'transport-skip':
      case 'transport-step-frame':
      case 'transport-step-second':
        arbitrator.seek(current.playhead)
        return
      case 'transport-rate':
        arbitrator.rate = (payload as TransportRatePayload).rate
        return
      case 'transport-loop-set':
      case 'transport-loop-in':
      case 'transport-loop-out':
      case 'transport-loop-clear':
      case 'transport-loop-toggle':
        arbitrator.setLoop(current.loop)
        return
      default:
        return
    }
  }

  const history: EditorHistoryApi = {
    // CH.1 (unit-102 adversary): navigating history kills the coalescing
    // chain. An edit landing after an undo/redo boundary is a fresh step —
    // merging it into the (already undone/replayed) chain would leave a
    // user-visible mutation unrecoverable (US-2.1.4).
    undo: (steps) => {
      mergeChain = null
      temporalStore().undo(steps)
    },
    redo: (steps) => {
      mergeChain = null
      temporalStore().redo(steps)
    },
    clear: () => {
      mergeChain = null
      temporalStore().clear()
    },
    undoCount: () => temporalStore().pastStates.length,
    redoCount: () => {
      // Frozen contract declares this surface `void` (the frozen d.ts is the
      // acceptance shape); the redo depth is observable through zundo's
      // temporal store for whoever needs the number.
    },
    isTracking: () => temporalStore().isTracking,
  }

  return {
    project,
    editor,
    arbitrator,
    getEditorCommands: () => commands,
    getCommand: (id) => commandsById.get(id),
    dispatch,
    history,
    applyWithoutHistory(mutate) {
      const temporal = temporalStore()
      temporal.pause()
      try {
        commit((root) => mutate(root))
      } finally {
        temporal.resume()
      }
    },
    foldIntoHistory(projectId, fold, baseline) {
      const temporal = temporalStore()
      type Snapshot = { project?: Project | null }
      const patchOne = (snapshot: Snapshot): Snapshot => {
        if (snapshot.project === undefined || snapshot.project === null) {
          return baseline === undefined ? snapshot : { project: structuredClone(baseline) }
        }
        if (snapshot.project.id !== projectId) return snapshot
        const next = produce(snapshot.project, fold)
        return next === snapshot.project ? snapshot : { project: next }
      }
      const patch = (states: Snapshot[]): Snapshot[] => {
        let changed = false
        const out = states.map((snapshot) => {
          const patched = patchOne(snapshot)
          if (patched !== snapshot) changed = true
          return patched
        })
        return changed ? out : states
      }
      const pastStates = patch(temporal.pastStates)
      const futureStates = patch(temporal.futureStates)
      if (pastStates !== temporal.pastStates || futureStates !== temporal.futureStates) {
        store.temporal.setState({ pastStates, futureStates })
      }
    },
    dispose() {
      arbitrator?.dispose()
    },
  }
}
