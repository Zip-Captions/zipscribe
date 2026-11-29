// FR-106.5 (CC-106.5 / CC-106.2) — the Media-tab project list. Thin render
// layer over the injected PersistenceService (props seam pinned by
// tests/unit/editor/unit106-api-contract.d.ts § @ui/shell/ProjectList):
// rows render in the SERVICE's updatedAt-DESC order (never re-sorted here),
// open/duplicate/delete/new dispatch into the service, the delete-undo toast
// expires on the INJECTED timers (conventions § Principles 3 — the component
// never reaches for the global setTimeout), and opening a project with the
// `editor` seam restores `panelState.lastPlayhead`/`selection` into the
// EditorStore (FR-106.5). No async logic lives in components: handlers are
// one-call dispatches whose `.then` refreshes UI state (the Workbench
// runIntake pattern), all IndexedDB work staying in the service.
//
// SECURITY-03: the banners and the delete toast are numbers and codes only —
// block counts, relink field names, persist state. Block TEXT never reaches
// these elements (the canary suites assert it); project names render on
// screen like the unit-101 header does, never into a console channel.
//
// The relink mismatch warning is PRESENTATIONAL: the app-level relink flow
// (slice D, via Workbench's relinkMismatch/onRelinkKeep/onRelinkReplace
// props) reports `relinkMedia → {kind:'mismatch', differs}` and owns the
// decision. This component never swaps media — neither does the service.
import { useCallback, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ReactNode } from 'react'
import type { LoadedProject, PersistenceService, PersistenceTimers, ProjectRow, RelinkField, StorageEstimateView } from '../../state/services/persistence'
import { createBlankProject } from '../../state/services/persistence'
import type { EditorStore } from '../../state/generated/contract-types'
import { MediaIntakeButton } from './MediaIntakeButton'

/** The frozen ProjectListProps (unit106-api-contract.d.ts) EXTENDED with the
 *  optional slice-D relink seam — every pinned mount path stays untouched. */
export interface ProjectListProps {
  persistence: PersistenceService
  /** Called with the loaded reopen context (FR-106.5) — null when the row vanished. */
  onOpen: (projectId: string, loaded: LoadedProject | null) => void
  /** Injected timers for the delete-undo toast expiry (deterministic L2). */
  timers?: PersistenceTimers
  /** FR-106.5 reopen-context restore seam: playhead + selection into the EditorStore. */
  editor?: EditorStore
  /** CC-106.4 / US-2.4.2: set by the app when `relinkMedia` reported a fingerprint mismatch. */
  relinkMismatch?: readonly RelinkField[] | null
  /** "Keep the stored media" — app-owned decision callback (the service never overwrites). */
  onRelinkKeep?: () => void
  /** "Replace with the picked file" — app-owned decision callback (never auto-invoked). */
  onRelinkReplace?: () => void
  /**
   * unit-109 EXTENDS (additive/optional, FR-109.2 E2): when given, the EMPTY
   * state gains the shared `MediaIntakeButton` (`project-intake-button`)
   * forwarding the VERBATIM selection to the caller's existing
   * project-from-media creation — the Workbench wires it to the SAME
   * `runIntake` the drop uses (one pipeline, no validation copy). Absent,
   * the list renders byte-identically to unit-106.
   */
  onMediaFiles?: (files: File[]) => void
  /**
   * unit-113 EXTENDS (additive/optional, FR-113.3 #58): after `createProjectRow`
   * the list hands the caller the fresh blank row so the workspace ACTIVATES
   * (header, asset card empty-state, stage reset — the #58 stale-header
   * family). Absent, the button keeps the unit-106 row-only behavior.
   */
  onNewProject?: (projectId: string, loaded: LoadedProject) => void
  /**
   * unit-113 EXTENDS (additive/optional, FR-113.5 #70): the interrupted banner's
   * resume/restart affordance — the caller routes back into transcription for
   * that project (the banner ALWAYS renders the button; without this seam the
   * click simply re-opens, which is still an honest route into Transcribe).
   */
  onRestartTranscription?: (projectId: string) => void
  /**
   * unit-113 EXTENDS (additive/optional, FR-113.3 #58): fired SYNCHRONOUSLY
   * at click (before the row-creation await) so the composition root can
   * claim the next intake reply for the blank row being created — the
   * click→drop race (a drop dispatched while `createProjectRow` is still in
   * flight would otherwise probe against the previous project).
   */
  onNewProjectPending?: () => void
}

/** Toast-undoable delete window (US-2.4.3 product rule) on the injected timers. */
const DELETE_TOAST_MS = 5_000

/** createProjectRow owns the blank payload; the name is the caller's placeholder. */
const NEW_PROJECT_NAME = 'Untitled project'

/** Production timer source (tests always inject the fake). */
const DEFAULT_TIMERS: PersistenceTimers = {
  setTimeout: (cb, ms) => window.setTimeout(cb, ms),
  clearTimeout: (id) => window.clearTimeout(id),
}

/** FR-106.7 honest display: humanized usage/quota (1.5 MB / 5 GB style). */
function humanizeBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'] as const
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${unit === 0 ? String(value) : String(Math.round(value * 10) / 10)} ${units[unit]}`
}

type PendingDelete = { id: string; handle: { commit(): Promise<void>; undo(): void } }

export function ProjectList(props: ProjectListProps): ReactNode {
  const { persistence, onOpen, editor, relinkMismatch = null, onRelinkKeep, onRelinkReplace, onMediaFiles, onNewProject, onRestartTranscription, onNewProjectPending } = props
  const timers = props.timers ?? DEFAULT_TIMERS
  const [rows, setRows] = useState<readonly ProjectRow[]>([])
  const [estimate, setEstimate] = useState<StorageEstimateView | null>(null)
  const [opened, setOpened] = useState<{ id: string; loaded: LoadedProject | null } | null>(null)
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null)

  // Re-pull through the service (the established thin pattern: one await, one
  // flushSync — same contract as Workbench's runIntake/useSnapshot binding).
  const refresh = useCallback((): void => {
    void persistence
      .listProjects()
      .then((next) => {
        flushSync(() => setRows(next))
      })
      .catch(() => undefined) // transient read failures stay silent — the save-state indicator owns persistence errors
    void persistence
      .storageEstimate()
      .then((next) => {
        flushSync(() => setEstimate(next))
      })
      .catch(() => undefined)
  }, [persistence])

  // Mount pull + keep live: every save-state push re-reads the rows and the
  // estimate (CC-106.5 storage display, FR-106.7).
  useEffect(() => {
    refresh()
    return persistence.subscribeSaveState(refresh)
  }, [persistence, refresh])

  // Toast expiry on the injected timers → commit the purge (all three stores).
  // Identity-keyed: undo/replacement unmounts the effect and clears the timer.
  useEffect(() => {
    if (pendingDelete === null) return
    const { handle } = pendingDelete
    const timer = timers.setTimeout(() => {
      void handle
        .commit()
        .then(() => {
          flushSync(() => setPendingDelete(null))
          refresh()
        })
        .catch(() => undefined)
    }, DELETE_TOAST_MS)
    return (): void => {
      timers.clearTimeout(timer)
    }
  }, [pendingDelete, timers, refresh])

  // FR-106.5: openProject (the lastOpened touch — never loadProject here),
  // restore the reopen context when the editor seam is given, then notify.
  function handleOpen(id: string): void {
    void persistence
      .openProject(id)
      .then((loaded) => {
        if (loaded !== null && editor !== undefined && loaded.panelState !== null) {
          editor.setPlayhead(loaded.panelState.lastPlayhead)
          if (loaded.panelState.selection !== null) editor.setSelection(loaded.panelState.selection)
        }
        flushSync(() => setOpened({ id, loaded }))
        onOpen(id, loaded)
      })
      .catch(() => undefined)
  }

  function handleDelete(id: string): void {
    // Replacing an undecided toast commits the previous purge — the user
    // re-confirmed deletion intent by deleting again (no silent row leak).
    if (pendingDelete !== null) void pendingDelete.handle.commit().catch(() => undefined)
    void persistence
      .deleteProject(id)
      .then((handle) => {
        flushSync(() => setPendingDelete({ id, handle }))
      })
      .catch(() => undefined)
  }

  function handleUndoDelete(): void {
    if (pendingDelete === null) return
    pendingDelete.handle.undo()
    flushSync(() => setPendingDelete(null))
    refresh()
  }

  return (
    <div data-testid="project-list" role="list" aria-label="Projects" className="ws-project-list">
      {relinkMismatch !== null && (
        <div data-testid="relink-mismatch-warning" role="alert" className="ws-relink-warning">
          <p className="ws-relink-headline">Different file — replace or keep?</p>
          <p className="ws-relink-fields">{`differs: ${relinkMismatch.join(', ')}`}</p>
          <button type="button" data-testid="relink-keep-button" className="ws-button" onClick={onRelinkKeep}>
            Keep
          </button>
          <button type="button" data-testid="relink-replace-button" className="ws-button" onClick={onRelinkReplace}>
            Replace
          </button>
        </div>
      )}
      {opened?.loaded?.project.transcription === 'partial' && (
        <div data-testid="interrupted-transcription" role="status" className="ws-interrupted-transcription">
          {`Transcription was interrupted — ${String(opened.loaded.project.blocks.length)} blocks kept.`}
          {/* unit-113 (FR-113.5 #70): the coded status must not be a dead end —
              re-open + route the caller's transcribe entry for this project. */}
          <button
            type="button"
            data-testid="interrupted-restart-button"
            className="ws-button"
            onClick={() => {
              handleOpen(opened.id)
              onRestartTranscription?.(opened.id)
            }}
          >
            Re-run transcription
          </button>
        </div>
      )}
      {opened?.loaded?.readOnly === true && (
        <div data-testid="read-only-banner" role="status" className="ws-read-only-banner">
          This project uses a newer format and is open in read-only mode.
        </div>
      )}
      {rows.map((row) => (
        <div key={row.id} data-testid={`project-row-${row.id}`} role="listitem" className="ws-project-row">
          <span className="ws-project-row-name">{row.name}</span>
          <button
            type="button"
            data-testid={`project-open-${row.id}`}
            className="ws-button"
            aria-label={`Open ${row.name}`}
            onClick={() => {
              handleOpen(row.id)
            }}
          >
            Open
          </button>
          <button
            type="button"
            data-testid={`project-duplicate-${row.id}`}
            className="ws-button"
            aria-label={`Duplicate ${row.name}`}
            onClick={() => {
              void persistence
                .duplicateProject(row.id)
                .then(refresh)
                .catch(() => undefined)
            }}
          >
            Duplicate
          </button>
          <button
            type="button"
            data-testid={`project-delete-${row.id}`}
            className="ws-button"
            aria-label={`Delete ${row.name}`}
            onClick={() => {
              handleDelete(row.id)
            }}
          >
            Delete
          </button>
        </div>
      ))}
      {/* unit-109 (E2, US-109.1): the drop-only empty state gains the local
          file picker — one click creates AND opens the project through the
          SAME intake path the drop uses (the caller's seam). */}
      {rows.length === 0 && onMediaFiles !== undefined && (
        <div className="ws-project-empty">
          <p className="ws-project-empty-copy">No projects yet — drop a media file here or choose one from your device.</p>
          <MediaIntakeButton label="Choose file…" testId="project-intake-button" onFiles={onMediaFiles} />
        </div>
      )}
      <button
        type="button"
        data-testid="new-project-button"
        className="ws-button ws-button-primary"
        onClick={() => {
          onNewProjectPending?.()
          void persistence
            .createProjectRow(NEW_PROJECT_NAME)
            .then((id) => {
              // FR-113.3 (#58): activate SYNCHRONOUSLY with the locally built
              // blank (never an await-in-the-click-path — the frozen drop-on-
              // New race would otherwise intake against the previous
              // project and spawn a sibling row).
              onNewProject?.(id, { project: createBlankProject(id, NEW_PROJECT_NAME, Date.now()), peaks: null, panelState: null, readOnly: false })
              refresh()
            })
            .catch(() => undefined)
        }}
      >
        New project
      </button>
      <p data-testid="storage-estimate" className="ws-storage-estimate">
        {estimate === null ? 'storage pending' : `${humanizeBytes(estimate.usage)} of ${humanizeBytes(estimate.quota)} · persistent ${estimate.persisted ? 'on' : 'off'}`}
      </p>
      {pendingDelete !== null && (
        <div data-testid="delete-undo-toast" role="status" className="ws-toast">
          <span>Project deleted</span>
          <button type="button" data-testid="delete-undo-button" className="ws-button" onClick={handleUndoDelete}>
            Undo
          </button>
        </div>
      )}
    </div>
  )
}
