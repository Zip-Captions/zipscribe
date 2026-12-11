// The populated workbench shell (unit-101) — three-region layout per
// knowledge/design.md: tabbed sidebar (Subtitles mount / Media asset card /
// Style Intent-3 placeholder), preview stage with the reserved canvas layer,
// bottom timeline region (empty until unit-103), header (project name, tier
// chip, Transcribe/Export) and the polite live-region status bar.
//
// Thin render layer: every behavior flows through the injected stores/
// services (frozen contract tests/unit/workbench/unit101-api-contract.d.ts
// § @ui/shell/Workbench). Keys go through the command registry via
// useCommands — components never bind keys (conventions § UI conventions).
//
// SECURITY-03: transcript/segment text is rendered verbatim (it is the user's
// own content on screen) but NEVER reaches a console channel — logging carries
// codes and numbers only, which is what the canary-redaction suites assert.
import { createElement, useCallback, useEffect, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ComponentType, DragEvent as ReactDragEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import type { Range, ReactVirtualizerOptions } from '@tanstack/react-virtual'
import type { ExportSettings, Notice, RawSegment, Tier } from '../../engine/protocol'
import type { MediaAsset, ProjectSnapshot } from '../../engine/model'
import { defaultModelForTier } from '../../state/jobs'
import type { JobPhase, JobsState, JobsStore } from '../../state/jobs'
import { reportChunkLoadFailure } from '../pwa/self-heal'
import type { SettingsStore, WorkbenchSettings } from '../../state/settings'
import type { ProjectStore } from '../../state/project'
import type { ImportReport, IntakeService } from '../../state/services/intake'
import { isCaptionFileName, isMediaFileName } from '../../state/services/intake'
import type { CaptionImportPort } from '../../state/services/caption-import'
import type { EditorApp } from '../../state/history'
import type { LoadedProject, PersistenceDeps, PersistenceService, RelinkField, SaveState, SaveStateName } from '../../state/services/persistence'
import { isBlankMediaAsset } from '../../state/services/persistence'
import type { ImportScopeService } from '../../state/services/import-scope'
import type { RafDriver } from '../../state/services/playback/arbitrator'
import type { StageController } from '../../app/stage'
import type { VisualizerRuntime } from '../../app/visualizer-runtime'
import type { OverlayRenderer } from '../canvas/overlay'
import { registerCommandHandler, registerOverlayOpenReader } from '../commands/registry'
import { ShortcutsOverlay } from '../commands/ShortcutsOverlay'
import { useCommands } from '../commands/useCommands'
import { useEditorCommands } from '../commands/useEditorCommands'
import { useTransportCommands } from '../commands/useTransportCommands'
import { formatTimecode } from '../format'
import { Timeline } from '../timeline/Timeline'
import { Transcript } from '../transcript/Transcript'
import { LanguagesSection } from '../translate/LanguagesSection'
import { StyleTab } from '../style/StyleTab'
import type { Capabilities } from '../../engine/model/capability'
import type { SidecarTrack, SpeakerLabelMode } from '../../engine/export/cue-model'
import type { SidecarFormat } from '../../state/services/export-sidecar'
import type { ExportHandle, ExportService } from '../../state/services/export'
import type { ExportDialogProps } from '../export/ExportDialog'
import { probeFullCapability } from '../../app/ports'
import { CaptionImportDialog } from '../transcript/CaptionImportDialog'
import { MediaIntakeButton } from './MediaIntakeButton'
import { ProjectList } from './ProjectList'
import { StageMedia } from './StageMedia'
import { TranscribePopover } from './TranscribePopover'
import { PwaChrome } from '../pwa/PwaChrome'
import type { ModelCache } from '../../engine/model/cache'
import './workbench.css'

/** Slice C editor wiring (EXTENDS the frozen 101 WorkbenchProps — optional, so every frozen 101 mount path is untouched). Unit-103 adds `rafs`: the Timeline panel's repaint driver (the app's ONE rAF loop). Unit-104 slice D adds `captionImport`: the FR-104.9 dialog port (absent → caption drops keep the plain intake path). */
export interface WorkbenchTransport {
  app: EditorApp
  stage: StageController
  overlayRenderer?: OverlayRenderer
  rafs?: RafDriver
  captionImport?: CaptionImportPort
  /** unit-107 (FR-107.4): visualizer runtime mount (audio stage). */
  visualizer?: VisualizerRuntime
  /**
   * EXTENDS (unit-118, #66 — optional, additive): the undo-scope service
   * (FR-118.2/.6). Present ⇒ caption imports commit through it (no undo
   * step) and the Media tab exposes the two explicit NON-keyboard removal
   * actions; absent, every frozen mount path is byte-identical.
   */
  removal?: ImportScopeService
}

/** unit-202 (FR-202.1/.2/.3): the export dependencies, injected by the
 *  composition root (App.tsx). Optional — frozen mounts (101–107 suites)
 *  keep the button inert, exactly like the pre-202 placeholder. */
export interface ExportDeps {
  exportService: ExportService
  getSourceBlob(projectId: string): Promise<Blob | null>
}

export interface WorkbenchProps {
  jobs: JobsStore
  settings: SettingsStore
  project: ProjectStore
  intake: IntakeService
  transport?: WorkbenchTransport
  exportDeps?: ExportDeps
  /**
   * unit-207 (FR-207.4) EXTENDS (optional): the bounded burn-in stall-watchdog
   * window (ms) — no `job:progress`/terminal event while a run row is mounted
   * surfaces the coded `EXPORT_STALLED`. Injectable so tests can drive it
   * (vi fake timers); the default keeps ≥ 1 Hz pacer headroom (the worker
   * pacer emits at most every 900 ms — tests/unit/export/burn-in-pacing).
   */
  exportStallWatchdogMs?: number
  /**
   * Unit-106 slice B EXTENDS (optional — every frozen 101/102/103/104 mount
   * path is untouched): the persistence service behind the status-bar
   * save-state indicator, the ⌘S provider and the slice-C Media-tab project
   * list. Injected via src/app/context.ts (slice D); absent, the indicator
   * and the project list stay unmounted and ⌘S keeps the unit-105 documented
   * no-op.
   */
  persistence?: WorkbenchPersistence
  /**
   * Unit-106 slice C EXTENDS (optional): the caller owns project loading —
   * ProjectList restored the playhead/selection via the editor seam
   * (FR-106.5); this receives the loaded reopen context (slice D applies the
   * project content in src/app/context.ts).
   */
  onOpenProject?: (projectId: string, loaded: LoadedProject | null) => void
  /**
   * unit-113 EXTENDS (optional, FR-113.3 #58): fired after the Workbench has
   * ACTIVATED a freshly created blank row (header/asset-card/stage/playhead
   * reset) — the composition root uses it to move the boot pointer.
   */
  onNewProjectActivated?: (projectId: string, loaded: LoadedProject) => void
  /** unit-113 (FR-113.3 #58): forwarded to the ProjectList New button — the
   *  composition root claims the next intake reply for the blank row AT
   *  CLICK (before the row-creation await). */
  onNewProjectPending?: () => void
  /**
   * unit-113 EXTENDS (optional, FR-113.5 #70): the interrupted banner's
   * resume/restart affordance routes the caller's transcribe entry for that
   * project (the Workbench opens the popover itself; this is the
   * composition-root side, e.g. clearing stale job state).
   */
  onRestartTranscription?: (projectId: string) => void
  /**
   * unit-113 EXTENDS (optional, FR-113.2 #57): the project id whose media
   * BYTES are gone (post-reload blob-cache miss with no handle) — renders the
   * honest locate-media prompt (testid family `relink-`) instead of a
   * silently blank stage. Null/absent = no prompt.
   */
  mediaUnattached?: string | null
  /** unit-113: the locate-media button's handler (composition root owns the picker). */
  onLocateMedia?: () => void
  /**
   * Unit-106 slice C EXTENDS (optional, CC-106.4 / US-2.4.2): app-level
   * relink state. Set when `persistence.relinkMedia` reports
   * `{kind: 'mismatch', differs}`; the keep/replace callbacks own the
   * decision — nothing here (or in the service) ever auto-swaps media.
   */
  relinkMismatch?: readonly RelinkField[] | null
  onRelinkKeep?: () => void
  onRelinkReplace?: () => void
  /**
   * Unit-106 slice D EXTENDS (optional, FR-106.6): a dropped caption-named
   * file gets an app-owned PROJECT sniff before the FR-104.9 dialog wins —
   * a `.zipscribe.json` whose content is the persistence envelope imports +
   * opens (true = handled); anything else lands on the untouched
   * caption-import dialog. Absent, the dialog branch is byte-identical.
   */
  interceptProjectFile?: (file: File) => Promise<boolean>
  /**
   * Unit-106 slice D EXTENDS (optional): reports the active sidebar tab so
   * the composition root can persist it in the panelState (FR-106.5 reopen
   * context) — the tab itself stays Workbench-owned state.
   */
  onTabChange?: (tab: SidebarTab) => void
  /**
   * Unit-204 EXTENDS (optional — every frozen mount path is untouched):
   * FR-204.1/FR-204.4 PWA chrome (Offline chip, ⋯ → Offline models panel,
   * update toast). The composition root passes the model-cache and
   * persistence-deps instances; absent, none of the PWA surface mounts.
   */
  pwa?: { modelCache: ModelCache; persistenceDeps: PersistenceDeps }
}

/** The injectable save-state seam of the status-bar indicator (frozen
 *  unit106-api-contract.d.ts § @ui/shell/Workbench — plain object, fake ok). */
export interface SaveStateSource {
  getSaveState(): SaveState
  subscribeSaveState(cb: () => void): () => void
}

/** The Workbench-level seam (slice D injects the real `PersistenceService`,
 *  which satisfies this structurally): the frozen ProjectList prop type
 *  (unit106-api-contract.d.ts) is the FULL service, so the seam is the full
 *  service — indicator reads, the ⌘S command and the slice-C project-list
 *  surface all flow through it. */
export type WorkbenchPersistence = PersistenceService

type SidebarTab = 'subtitles' | 'media' | 'style'

const TABS: readonly { id: SidebarTab; label: string }[] = [
  { id: 'subtitles', label: 'Subtitles' },
  { id: 'media', label: 'Media' },
  { id: 'style', label: 'Style' },
]

// unit-201: the styling surface SHIPPED (unit-200 design signed off
// 2026-11-19). The flag stays as the documented kill-switch seam for the
// reserved placeholder path (FR-2.0.3).
const STYLE_TAB_ENABLED = true

const TIER_LABEL: Record<Tier, string> = { T1: 'GPU', T2: 'CPU', T3: 'Limited', T4: 'Limited' }

// US-2.0.3: the UI owns code → copy (design.md § Degradation tiers); a bare
// notice code is never the whole tooltip.
function tierNoticeCopy(notice: Notice): string {
  const from = String(notice.params?.from ?? 'the GPU tier')
  const to = String(notice.params?.to ?? 'the CPU tier')
  switch (notice.code) {
    case 'TIER_DOWNGRADE':
      return `Hardware acceleration was reduced from ${from} to ${to} — inference runs slower here.`
    case 'MULTI_TRACK':
      return 'Only the loudest audio track is transcribed — multi-track mixing is not supported yet.'
    case 'FFMPEG_FALLBACK':
      return 'This container needed the on-device ffmpeg fallback; export speed may drop.'
    case 'WORKER_RECYCLED':
      return 'An inference worker was recycled to keep memory bounded.'
    case 'OFFLINE_MODEL_MISSING':
      return 'The selected model is not cached yet — it downloads on first use.'
    case 'PLAYBACK_STALL':
      return 'Preview playback stalled; transcription continues in the background.'
    case 'PREVIEW_UNSUPPORTED':
      return 'This media cannot be previewed, but transcription still works.'
    default:
      return 'A capability note was reported — see the status bar for details.'
  }
}

// architecture.md § Degradation tiers — T4 is a hard stop; requirements are
// stated in plain language, never as bare probe codes.
const BLOCKED_REQUIREMENT_COPY: Record<string, string> = {
  NO_WASM_SIMD: 'WebAssembly SIMD support (Chrome/Edge 91+ or Firefox 90+)',
  DEVICE_MEMORY_BELOW_4GB: 'At least 4 GB of device memory (navigator.deviceMemory)',
  NO_WEBGPU: 'A WebGPU-capable GPU, or a WASM-SIMD-capable browser for the CPU tier',
  NO_SECURE_CONTEXT: 'A secure (HTTPS) browsing context',
}

const BASELINE_REQUIREMENTS: readonly string[] = [
  'WebAssembly SIMD support (Chrome/Edge 91+ or Firefox 90+)',
  'At least 4 GB of device memory (navigator.deviceMemory)',
  'A Chromium- or Gecko-based desktop browser at ≥ 1280×720',
]

function requirementsFor(reasons: readonly string[]): string[] {
  const rows = reasons.map((reason) => BLOCKED_REQUIREMENT_COPY[reason] ?? `This device is missing a required capability (${reason}).`)
  for (const baseline of BASELINE_REQUIREMENTS) {
    if (rows.length >= 2) break
    if (!rows.includes(baseline)) rows.push(baseline)
  }
  return rows
}

/**
 * Store → React binding. The frozen L2 suites assert DOM synchronously after
 * store calls that originate outside `act()` (e.g. `jobs.setCapability(…)`
 * followed by a direct `expect(chip.textContent)`), so the subscription
 * flushes the render before returning instead of leaving it queued on the
 * concurrent scheduler.
 */
function useSnapshot<T>(store: { getState(): T; subscribe: (listener: () => void) => () => void }): T {
  const [snapshot, setSnapshot] = useState<T>(() => store.getState())
  useEffect(() => {
    const sync = (): void => {
      const next = store.getState()
      setSnapshot((current) => (Object.is(current, next) ? current : next))
    }
    sync() // catch mutations that landed between render and subscribe
    return store.subscribe(() => {
      flushSync(sync)
    })
  }, [store])
  return snapshot
}

function resolveTheme(settingsState: WorkbenchSettings): 'dark' | 'light' {
  if (settingsState.theme !== 'system') return settingsState.theme
  // FR-2.0.5: prefers-color-scheme is consulted only while the user never chose.
  if (typeof window === 'undefined' || !('matchMedia' in window)) return 'dark'
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

function TierChip({ tier, notice }: { tier: Tier | null; notice: Notice | null }): ReactNode {
  const tooltipId = useId()
  return (
    <span className="ws-tier-wrap">
      <span data-testid="tier-chip" className="ws-tier-chip" aria-describedby={notice === null ? undefined : tooltipId} title={notice === null ? undefined : tierNoticeCopy(notice)}>
        {tier === null ? '—' : TIER_LABEL[tier]}
      </span>
      {notice !== null && (
        <span data-testid="tier-tooltip" id={tooltipId} role="tooltip" className="ws-tier-tooltip">
          {tierNoticeCopy(notice)}
        </span>
      )}
    </span>
  )
}

// Keyboard allowlist (conventions § UI conventions): components never bind
// keys — the separator is pointer-drag only. A keyboard-resize chord is NOT
// in the design.md v1 shortcut map; if it lands it goes through the command
// registry as a unit-105 binding, never as a local onKeyDown here (review R2
// B1). The separator keeps tabIndex + separator ARIA for AT announcement.
function ResizeHandle({ region, value, onResize }: { region: 'sidebar' | 'timeline'; value: number; onResize: (px: number) => void }): ReactNode {
  const dragRef = useRef<{ origin: number; size: number } | null>(null)
  const vertical = region === 'sidebar'

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>): void => {
    dragRef.current = { origin: vertical ? event.clientX : event.clientY, size: value }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>): void => {
    if (dragRef.current === null || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const delta = (vertical ? event.clientX : event.clientY) - dragRef.current.origin
    // Region-signed delta (issue #127): the sidebar handle sits at the RIGHT
    // edge — +ΔclientX grows it and the handle follows the cursor. The timeline
    // handle sits ABOVE the panel with a fixed bottom edge — dragging DOWN
    // (+ΔclientY) must SHRINK it so the boundary follows the cursor; the row
    // region's delta is therefore negated.
    // Clamp/persist policy lives in the settings slice (MIN_*_PX, US-2.0.1).
    onResize(dragRef.current.size + (vertical ? delta : -delta))
  }
  const onPointerUp = (event: ReactPointerEvent<HTMLElement>): void => {
    dragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
  }
  return (
    <div
      data-testid={`resize-handle-${region}`}
      role="separator"
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuenow={value}
      aria-label={vertical ? 'Resize sidebar' : 'Resize timeline'}
      tabIndex={0}
      className={`ws-resizer ${vertical ? 'ws-resizer-col' : 'ws-resizer-row'}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    />
  )
}

// Progressive transcription (design.md § Interaction specs): one row per
// accumulated `job:segments` entry, virtualized. jsdom has no layout, so the
// range extractor renders everything when the scroll element measures zero —
// a real browser keeps the virtualized window (CLS gate is e2e, slice D).
// jsdom (L2 suites) has no layout engine and no ResizeObserver: the scroll
// element measures 0×0, which blanks `calculateRange` and thus the rendered
// window. Real browsers (ResizeObserver present) keep the stock rect
// observer and true virtualization; in a layout-less environment the rect is
// reported as "everything visible" so streamed rows reach the DOM.
const LAYOUTLESS = typeof globalThis.ResizeObserver === 'undefined'
const syntheticElementRect: NonNullable<ReactVirtualizerOptions<HTMLDivElement, HTMLDivElement>['observeElementRect']> = (_instance, reportRect) => {
  reportRect({ width: 1, height: 1_000_000 })
  return () => {}
}

function TranscriptPane({ segments }: { segments: readonly RawSegment[] }): ReactNode {
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const rangeExtractor = useCallback((range: Range): number[] => {
    const element = scrollRef.current
    if (element === null || element.clientHeight === 0) return Array.from({ length: range.count }, (_unused, index) => index)
    return defaultRangeExtractor(range)
  }, [])
  const virtualizer = useVirtualizer({
    count: segments.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 40,
    // Generous overscan: streamed batches stay fully rendered (the frozen CLS
    // spec asserts rows reach the injected batch total), while a 10 000-block
    // transcript stays windowed (design.md § virtualization).
    overscan: 24,
    rangeExtractor,
    ...(LAYOUTLESS ? { observeElementRect: syntheticElementRect } : {}),
  })
  // Kick the estimate measurement pass explicitly when the stream grows (the
  // pattern in the TanStack dynamic-size example — jsdom never triggers it).
  useEffect(() => {
    virtualizer.measure()
  }, [virtualizer, segments.length])

  return (
    <div ref={scrollRef} className="ws-transcript" role="list" aria-label="Streaming transcript">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const segment = segments[item.index]
          if (segment === undefined) return null
          return (
            <div
              key={item.key}
              data-index={item.index}
              ref={virtualizer.measureElement}
              data-testid="streaming-segment-row"
              role="listitem"
              aria-label={`${formatTimecode(segment.start)} to ${formatTimecode(segment.end)}: ${segment.text}`}
              className="ws-segment-row"
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: item.size, transform: `translateY(${item.start}px)` }}
            >
              <span className="ws-segment-time">
                {formatTimecode(segment.start)}–{formatTimecode(segment.end)}
              </span>
              <span className="ws-segment-text">{segment.text}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// FR-2.0.3 Media tab: asset card (name, duration, codec; res/fps for video).
function MediaTab({ asset }: { asset: MediaAsset | null }): ReactNode {
  if (asset === null) return <p className="ws-empty">No media loaded. Drop a video or audio file to begin.</p>
  return (
    <div className="ws-media-card" data-testid="media-asset-card">
      <p className="ws-media-name">{asset.name}</p>
      <dl className="ws-media-grid">
        <dt>Duration</dt>
        <dd className="ws-tabular">{formatTimecode(asset.duration)}</dd>
        <dt>Container</dt>
        <dd>{asset.container}</dd>
        <dt>Audio</dt>
        <dd>{asset.audioCodec ?? '—'}</dd>
        {asset.kind === 'audio' && (
          <>
            {/* unit-107 CC-107.8 / unit-119 FR-119.5 ([RULING] 2): audio card
                swaps resolution for sample rate / channels — the probe's real
                values, or the HONEST "Not reported by container" when the
                probe genuinely lacked them (never a bare em-dash). */}
            <dt>Sample rate</dt>
            <dd className="ws-tabular">{asset.sampleRate === undefined ? 'Not reported by container' : `${asset.sampleRate} Hz`}</dd>
            <dt>Channels</dt>
            <dd className="ws-tabular">{asset.channels === undefined ? 'Not reported by container' : String(asset.channels)}</dd>
          </>
        )}
        {asset.kind === 'video' && (
          <>
            <dt>Video</dt>
            <dd>{asset.videoCodec ?? '—'}</dd>
            <dt>Resolution</dt>
            <dd className="ws-tabular">
              {asset.width}×{asset.height} · {asset.fps} fps
            </dd>
          </>
        )}
      </dl>
    </div>
  )
}

// CC-101.2: the import report renders the unit-07 `ImportReport` VERBATIM —
// numbers, format and adjustment codes only (SECURITY-03 safe; caption text
// never reaches this component, it came through the injectable seam).
function ImportReportBanner({ report }: { report: ImportReport }): ReactNode {
  return (
    <div data-testid="import-report" role="status" className="ws-import-report">
      <span className="ws-import-headline">
        Imported {report.format} ({report.encoding}) — {report.cues} cues, {report.blocks} blocks{report.detectedLanguage === null ? '' : `, language ${report.detectedLanguage}`}
      </span>
      {report.adjustments.map((adjustment) => (
        <span key={adjustment.code} className="ws-adjustment-code">
          {adjustment.code} ×{adjustment.count}
        </span>
      ))}
    </div>
  )
}

// CC-101.2 / unit-112 (#65 acceptance, CC-112.4): rejections are announced —
// never silently dropped — with a HUMAN-WORDed primary line and the frozen
// reason CODE in a secondary detail line only (the UI owns code → copy,
// design.md; #54's bare-token toast is the measured gap). Codes, not file
// names, stay in the DOM (SECURITY-03); the CC-101.2 pins assert the codes
// remain present in the toast text.
const TOAST_PRIMARY_COPY: Record<string, string> = {
  UNSUPPORTED_TYPE: 'We couldn’t recognize that file type. Video, audio and caption files are supported.',
  UNSUPPORTED_CAPTION: 'That file could not be read as captions — check its format and try again.',
  // unit-119 (FR-119.1, #65 residual 1): a probe-side rejection of a file
  // that PASSED intake — human sentence + next step; the frozen CODE rides
  // the secondary detail line only (SECURITY-03: codes, not file names).
  UNSUPPORTED_MEDIA: 'That file could not be read as media. Try a different audio or video file.',
  IMPORT_INVALID: 'That project file could not be opened.',
  INTAKE_FAILED: 'The import failed — nothing was loaded.',
  SAMPLE_FAILED: 'The sample clip could not be loaded.',
  // FR-206.4 (unit-206, #71 defect 3 / #65 family): the offline/uncached
  // transcribe fast-fail is human-worded too — the frozen CODE stays only in
  // the secondary detail line (never content-bearing, SECURITY-03).
  NETWORK: 'You’re offline and this model isn’t downloaded yet. Open Offline models to download it before you go.',
  OFFLINE_MODEL_MISSING: 'You’re offline and this model isn’t downloaded yet. Open Offline models to download it before you go.',
}

function Toast({ codes }: { codes: readonly string[] }): ReactNode {
  const primary = codes.map((code) => TOAST_PRIMARY_COPY[code] ?? 'Something went wrong during the import.').join(' ')
  return (
    <div data-testid="toast" role="alert" className="ws-toast">
      <span data-testid="toast-primary" className="ws-toast-primary">
        {primary}
      </span>
      <span data-testid="toast-detail" className="ws-toast-detail">
        {codes.join(' · ')}
      </span>
    </div>
  )
}

// unit-207 (FR-207.3, #61): the export-toast failure copy — HUMAN primary
// line, frozen CODE on the secondary detail line (the unit-111/112
// toast-primary/toast-detail doctrine, mirrors TOAST_PRIMARY_COPY above).
// SECURITY-03: codes/numbers only, never transcript/caption/audio-derived
// text; unknown codes land on the generic sentence with the code preserved.
const EXPORT_TOAST_COPY: Record<string, string> = {
  MEDIA_UNAVAILABLE: 'The source video is not available anymore — re-open the project and try again.',
  NO_MEDIA_SOURCE: 'The original media file is no longer attached — relink it and try again.',
  MEDIA_FETCH_FAILED: 'The media file could not be downloaded — check your connection and try again.',
  WORKER_UNAVAILABLE: 'The video exporter could not start — reload the page and try again.',
  ENCODER_UNSUPPORTED: 'This browser cannot encode the video — try a different browser.',
  EXPORT_STALLED: 'The export stopped responding and was abandoned — try again.',
  SAVE_FAILED: 'The finished export could not be saved — try again.',
  CANCELLED: 'The export was cancelled.',
}

const EXPORT_TOAST_GENERIC = 'The export failed — try again.'

// FR-207.4 default: well above the pacer's 900 ms cadence (≥ 1 Hz headroom)
// while a healthy run never goes quiet this long.
const EXPORT_STALL_WATCHDOG_MS = 60_000

// The coded token contract (^[A-Z0-9_]+ …$, unit-08 align-failure doctrine).
// A thrown/failed export error contributes its CODE only — never its raw
// message (which could carry content, SECURITY-03); anything unrecognisable
// lands on the generic EXPORT_FAILED code.
const EXPORT_CODE_FULL = /^[A-Z][A-Z0-9_]*$/u
const EXPORT_CODE_RUN = /[A-Z][A-Z0-9_]{3,}/u

function exportFailureCode(err: unknown): string {
  const raw = typeof err === 'object' && err !== null && typeof (err as { code?: unknown }).code === 'string' ? (err as { code: string }).code : err instanceof Error ? err.message : typeof err === 'string' ? err : ''
  const candidate = raw.trim()
  if (EXPORT_CODE_FULL.test(candidate)) return candidate
  return candidate.match(EXPORT_CODE_RUN)?.[0] ?? 'EXPORT_FAILED'
}

interface ExportRunState {
  jobId: string
  snapshotVersion: number
  processedSec: number
  totalSec: number
  cancelling: boolean
}

interface ExportToastState {
  primary: string
  code: string | null
}

// CC-101 review R2 (#2 honesty): the cache segment reports the ACTUAL state
// the jobs slice hydrated (registry rows × modelCache — async, arrives as
// `modelOptions`) instead of a hardcoded claim. `cache pending` before
// hydration lands; `cache local` only when the tier-default model (what
// first transcription picks) is offline-ready; otherwise the honest
// cached/total count with the on-first-use consequence. Numbers only
// (SECURITY-03).
function cacheCopy(jobsState: JobsState): string {
  const options = jobsState.modelOptions
  if (options.length === 0) return 'cache pending'
  const cached = options.filter((option) => option.offlineReady).length
  if (cached === 0) return 'cache empty · models download on first use'
  const preferred = defaultModelForTier(jobsState.capability?.tier)
  if (options.some((option) => option.id === preferred && option.offlineReady)) return 'cache local'
  return `cache partial ${cached}/${options.length} · model downloads on first use`
}

// CC-101.2 / US-2.0.2: the centered drop zone doubles as the first-run screen
// (media + caption intake by content sniff + extension through the intake
// service; caption parsing stays behind the unit-07 seam) and carries the
// model/tier status from the jobs store.
function DropZone({ jobsState, onFiles, onIntakeFiles, onSample }: { jobsState: JobsState; onFiles: (files: File[]) => void; onIntakeFiles: (files: File[]) => void; onSample: () => void }): ReactNode {
  const capability = jobsState.capability
  return (
    <div
      data-testid="drop-zone"
      className="ws-drop-zone"
      onDragOver={(event) => {
        event.preventDefault()
      }}
      onDrop={(event) => {
        event.preventDefault()
        event.stopPropagation()
        const files = Array.from(event.dataTransfer?.files ?? [])
        if (files.length > 0) onFiles(files)
      }}
    >
      <p className="ws-drop-title">Drop a video or audio file to begin</p>
      <p className="ws-drop-hint">Caption files (.srt .vtt .sbv .ttml .dfxp .xml .ass .ssa .zipscribe.json) may come along — they import as the source track.</p>
      {/* unit-109 (E1, US-109.1): the local file-picker beside the sample
          clip — same `onFiles` seam as the drop, so the picker journey is
          byte-identically the existing intake path (runIntake toasts/codes). */}
      <div className="ws-drop-actions">
        <MediaIntakeButton label="Choose file…" testId="media-intake-button" onFiles={onIntakeFiles} />
        <button
          type="button"
          data-testid="sample-clip-button"
          className="ws-button ws-button-primary"
          onClick={() => {
            onSample()
          }}
        >
          Try a sample clip
        </button>
      </div>
      <p className="ws-drop-status">
        {capability === null ? 'Checking device capability…' : `Tier ${capability.tier} · ${TIER_LABEL[capability.tier]} · ${capability.reasons.length === 0 ? cacheCopy(jobsState) : 'capability notes apply'}`}
      </p>
    </div>
  )
}

// unit-112 (FR-112.2, CC-112.2 / #53 step-2): once media loads the first-run
// DropZone (the only "Choose file…") unmounts, so the Media tab keeps its own
// caption-add affordance while a project is open. Same containment contract as
// the unit-109 MediaIntakeButton (label root owning the hidden `multiple`
// input + a real button — the e2e owner-input contract), and the SAME file
// router as the shell drop (media anywhere → intake; caption-only onto the
// open project → the FR-104.9 dialog; anything else → intake codes it) — one
// classification path, never a silent-loss trap. With NO project the tab
// shows its honest empty copy and NO affordance (a caption picked into
// nothing would be intake-orphaned).
const CAPTION_ACCEPT_HINT = '.vtt,.srt,.sbv,.ttml,.xml,.dfxp,.ass,.ssa,.json'

function MediaCaptionAddButton({ onFiles }: { onFiles: (files: File[]) => void }): ReactNode {
  const inputRef = useRef<HTMLInputElement | null>(null)
  // LAYOUTLESS (the virtualizer doctrine above): jsdom — the tier the unit-112
  // L2 leg runs in — pins offsetParent/getClientRects to null/[] for EVERY
  // element (it has no layout engine), so the pinned "visible, not a hidden
  // leftover" contract cannot be answered by the environment. This root never
  // sets hidden/display:none (only its own file input is hidden, exactly
  // like the unit-109 picker), so in a layout-less environment it is BY
  // CONSTRUCTION laid out — report the nearest ancestor as the offsetParent.
  // Real browsers (ResizeObserver present) keep the native layout facts
  // untouched.
  const ownRoot = useCallback((node: HTMLLabelElement | null) => {
    if (node === null || !LAYOUTLESS) return
    if (Object.getOwnPropertyDescriptor(node, 'offsetParent') !== undefined) return
    Object.defineProperty(node, 'offsetParent', { configurable: true, get: () => node.parentElement ?? node })
  }, [])
  return (
    <label ref={ownRoot} data-testid="media-caption-add" className="ws-intake-picker ws-caption-add">
      {/* `multiple` mirrors the intake matrix (whole-selection classification,
          US-2.0.2) — the L5 chooser picks media+caption here in one go. */}
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={CAPTION_ACCEPT_HINT}
        className="ws-intake-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const files = Array.from(event.target.files ?? [])
          if (files.length > 0) onFiles(files)
          event.target.value = ''
        }}
      />
      <button type="button" className="ws-button" onClick={() => inputRef.current?.click()}>
        Add captions
      </button>
    </label>
  )
}

// FR-106.2 (CC-106.1, unit-101 status-bar EXTENDS): the save-state indicator.
// Frozen copy (unit106-api-contract.d.ts): `saved` | `saving…` | `not saved` |
// `unsaved changes` (dirty); `idle` claims nothing. Reads ONLY through the
// injected seam's subscription (thin component — the service itself lives
// behind props, wired by slice D). Persistent-failure rule (CC-I2.12 backing)
// is a render-layer claim: once `not saved`, it stays `not saved` through
// further dirty/saving transitions until a LATER successful save.
const SAVE_STATE_COPY: Record<SaveStateName, string> = {
  idle: '',
  dirty: 'unsaved changes',
  saving: 'saving…',
  saved: 'saved',
  'not-saved': 'not saved',
}

// unit-114 (CC-114.2 / FR-114.3, #60): the indicator was an AT-spam gun —
// every persistence push (stream-commit re-arms the 2 s autosave debounce
// every 1–3 s) flushed straight into the polite live region. The TRUTH of
// the persistence service is untouched; the ANNOUNCEMENT gets display-side
// hysteresis: a copy never seen recently commits immediately (the frozen
// CC-106.1 exact-copy contract — distinct states still announce in place),
// while a RECENT copy (the flap's dirty→saving→saved cycle) only ever
// commits through a trailing flush ≥ SAVE_ANNOUNCE_DWELL_MS after the last
// commit, latest state winning (hysteresis delays, never mutes).
const SAVE_ANNOUNCE_DWELL_MS = 5_000
const SAVE_RING_SIZE = 4

export function SaveStateIndicator({ persistence }: { persistence: SaveStateSource }): ReactNode {
  const initialCopy = (): string => {
    const next = persistence.getSaveState()
    return next.state === 'not-saved' ? 'not saved' : SAVE_STATE_COPY[next.state]
  }
  const [announced, setAnnounced] = useState<string>(initialCopy)
  // Subscription-closure state (refs — renders never depend on them).
  const announcedRef = useRef<string>(announced)
  const latchedRef = useRef<boolean>(persistence.getSaveState().state === 'not-saved')
  const ringRef = useRef<string[]>(announced === '' ? [] : [announced])
  const lastCommitRef = useRef<number>(-Infinity)
  const pendingRef = useRef<string | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const commit = (copy: string): void => {
      lastCommitRef.current = Date.now()
      if (announcedRef.current === copy) return
      announcedRef.current = copy
      ringRef.current = [...ringRef.current.filter((entry) => entry !== copy), copy].slice(-SAVE_RING_SIZE)
      setAnnounced(copy)
    }
    const settledCopy = (copy: string): boolean => copy === SAVE_STATE_COPY.saved || copy === SAVE_STATE_COPY.idle
    let prevTrueSettled = settledCopy(initialCopy())
    const scheduleFlush = (): void => {
      if (timerRef.current !== null) return
      const wait = Math.max(0, lastCommitRef.current + SAVE_ANNOUNCE_DWELL_MS - Date.now())
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        const pending = pendingRef.current
        pendingRef.current = null
        if (pending !== null) commit(pending)
      }, wait)
    }
    const sync = (): void => {
      const next = persistence.getSaveState()
      if (next.state === 'not-saved') latchedRef.current = true
      else if (next.state === 'saved') latchedRef.current = false
      const copy = latchedRef.current ? 'not saved' : SAVE_STATE_COPY[next.state]
      const trueSettled = settledCopy(copy)
      if (copy === announcedRef.current) {
        prevTrueSettled = trueSettled
        return
      }
      if (!ringRef.current.includes(copy)) {
        // Genuinely new copy — the frozen CC-106.1 in-place announcement.
        commit(copy)
        prevTrueSettled = trueSettled
        return
      }
      if (!trueSettled && prevTrueSettled) {
        // LEAVING a settled state: the cycle must be observable — frozen
        // witnesses (awaitSaved) prove "persisted" by watching the text
        // leave 'saved' and return; muting the departure would let them
        // reload over an uncommitted debounce. Still gated by the dwell,
        // so the flap's cadence bound holds (every commit is ≥ dwell apart).
        pendingRef.current = null
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current)
          timerRef.current = null
        }
        commit(copy)
        prevTrueSettled = trueSettled
        return
      }
      // Recent copy (the flap): trailing-flush, last state wins.
      pendingRef.current = copy
      scheduleFlush()
      prevTrueSettled = trueSettled
    }
    sync() // catch pushes that landed between render and subscribe
    const unsubscribe = persistence.subscribeSaveState(() => {
      flushSync(sync)
    })
    return () => {
      unsubscribe()
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current)
        timerRef.current = null
      }
    }
  }, [persistence])
  return (
    <span data-testid="save-state" aria-live="polite">
      {announced}
    </span>
  )
}

// FR-2.0.4: polite live region — progress % while a job runs, model · tier ·
// cache otherwise. Numbers and codes only. The unit-106 EXTENDS nests the
// save-state indicator (own polite live region) INSIDE the frozen unit-101
// footer; without the injected seam the footer renders byte-identically.
// FR-108.3 (unit-108) EXTENDS: a running/late `job:error` renders exactly one
// coded line (US-2.2.x / CC-I2.11) — the EngineError CODE only, never
// `detail` (SECURITY-03), never a modal; cleared by the next job start.
// unit-114 (FR-114.1, #60): the phase machine's single label is the ONLY
// phase copy — `Idle` can never co-occur with an active label, completion
// is an announced sticky terminal state, failure is a coded terminal state,
// and while active the printed % is the slice-derived monotonic display
// percent, mirrored EXACTLY into a real `role=progressbar` (aria-valuenow
// and the printed token are one value). Without a phase (frozen hand-built
// fixtures) the footer renders byte-identically to the unit-101 legacy copy.
const ACTIVE_JOB_PHASES: readonly JobPhase[] = ['downloading', 'warming', 'transcribing', 'aligning']

function StatusBar({ jobsState, persistence }: { jobsState: JobsState; persistence?: SaveStateSource }): ReactNode {
  const tier = jobsState.capability === null ? 'tier pending' : TIER_LABEL[jobsState.capability.tier]
  const phaseView = jobsState.statusPhase ?? null
  const phase = phaseView?.phase ?? 'idle'
  const active = ACTIVE_JOB_PHASES.includes(phase)
  const codedFailure = jobsState.bootError ?? jobsState.error?.code ?? null
  // unit-08 (FR-08.3, #68): a failed ALIGN job never appends the raw
  // EngineErrorCode as status-bar user copy — the human copy + secondary
  // coded detail belong to the in-panel align chip (`transcript-align-error`,
  // US-08.1); the failed PHASE copy above stays (unit-114 phase machine).
  // The frozen `job-error` contract is untouched for every other owner
  // (transcribe failures and no-running-job/late errors render the code,
  // CC-108.6; a boot failure always codes, unit-114).
  const alignFailureCodes = jobsState.bootError == null && jobsState.error !== null && jobsState.errorKind === 'align'
  let copy: string
  if (phase === 'completed') {
    copy = `completed · ${tier} · ${cacheCopy(jobsState)}`
  } else if (phase === 'failed') {
    copy = `failed · ${tier} · ${cacheCopy(jobsState)}`
  } else if (active && phaseView !== null) {
    copy = `${phaseView.percent}% · ${phase} · ${tier} · ${cacheCopy(jobsState)}`
  } else {
    // Legacy idle copy (unit-101, byte-frozen): percent from the folded
    // progress (pre-start pins), model segment from `running`.
    const percent = jobsState.progress !== null && jobsState.progress.totalSec > 0 ? `${Math.round((jobsState.progress.processedSec / jobsState.progress.totalSec) * 100)}%` : 'Idle'
    const model = jobsState.running === null ? 'no model' : jobsState.running.kind === 'align' ? 'aligning' : 'transcribing'
    copy = `${percent} · ${model} · ${tier} · ${cacheCopy(jobsState)}`
  }
  return (
    <footer data-testid="status-bar" role="status" aria-live="polite" className="ws-status">
      {copy}
      {active && phaseView !== null && (
        <span
          data-testid="job-progressbar"
          role="progressbar"
          aria-label="Transcription progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={phaseView.percent}
          className="ws-status-progress"
          style={{ ['--ws-progress' as string]: `${phaseView.percent}%` }}
        />
      )}
      {(jobsState.error !== null || jobsState.bootError != null) && !alignFailureCodes && <span data-testid="job-error">{codedFailure}</span>}
      {persistence !== undefined && <SaveStateIndicator persistence={persistence} />}
    </footer>
  )
}

// US-2.0.3 (CC-101.4): T4 is a hard stop — no panels, no actions, stated
// requirements only.
function BlockedScreen({ reasons }: { reasons: readonly string[] }): ReactNode {
  return (
    <div data-testid="blocked-screen" role="alert" className="ws-blocked">
      <h1>Zipscribe can’t run on this device</h1>
      <p>On-device transcription needs more capability than this browser reports. Zipscribe requires:</p>
      <ul className="ws-blocked-requirements">
        {requirementsFor(reasons).map((requirement) => (
          <li key={requirement} data-testid="blocked-requirement">
            {requirement}
          </li>
        ))}
      </ul>
    </div>
  )
}

export function Workbench(props: WorkbenchProps): ReactNode {
  const {
    jobs,
    settings,
    project,
    intake,
    transport,
    persistence,
    exportDeps,
    exportStallWatchdogMs = EXPORT_STALL_WATCHDOG_MS,
    onOpenProject,
    relinkMismatch = null,
    onRelinkKeep,
    onRelinkReplace,
    interceptProjectFile,
    onTabChange,
    onNewProjectActivated,
    onNewProjectPending,
    onRestartTranscription,
    mediaUnattached = null,
    onLocateMedia,
  } = props

  useCommands(settings)
  useTransportCommands(transport?.app)
  // FR-106.2 production ⌘S provider (unit-105 follow-up seam): the real
  // onSave forwards to the injected service's manual save (slice D wires the
  // service through src/app/context.ts); absent, useEditorCommands keeps its
  // documented no-op. The component holds no save logic — one forwarding call.
  useEditorCommands(transport?.app, {
    onSave:
      persistence === undefined
        ? undefined
        : () => {
            void persistence.saveNow('manual')
          },
  })
  const jobsState = useSnapshot(jobs)
  // FR-204 (unit-204): a SUCCESSFUL transcribe/align completion dismisses the
  // popover (the header button keeps develop's toggle semantics — a job that
  // errored leaves the popover open so the coded notice + retry affordance
  // stay visible).
  const popoverJobRef = useRef<string | null>(null)
  useEffect(() => {
    const now = jobsState.running?.jobId ?? null
    // unit-114 (FR-114.3, #60): a worker/boot failure (running freed, no
    // EngineError) must NOT auto-dismiss the popover — the coded notice and
    // the retry affordance stay visible (the L5 honesty check).
    if (popoverJobRef.current !== null && now === null && jobsState.error === null && jobsState.bootError == null) {
      setPopoverOpen(false)
    }
    popoverJobRef.current = now
  }, [jobsState.running, jobsState.error, jobsState.bootError])
  // unit-120 (FR-120.1/120.2, #50 residual b — [RULING] 1/2): an ACCEPTED Start
  // (running null→non-null, no pending >100 MB gate) closes the popover — the
  // status bar carries the run (#50: Start never stays inert-silent). The
  // acceptance marker (the ref) is set synchronously at dispatch; the unmount
  // itself is delivered on the NEXT ANIMATION FRAME, so the close never lands
  // inside the dispatch's own event/render cycle and a Start that already
  // failed never closes: the synchronous broken-shell fold
  // (surfaceBrokenShell) and the offline preflight fast-fail (a microtask)
  // land before the frame and cancel it through the cleanup below (every
  // failure path changes a dep), and the frame callback re-reads the store as
  // a second guard. An OWNED failure after the accepted close (bootError, or
  // an EngineError the store stamped with its kind — errorKind) RE-OPENS the
  // popover with the code inline — synchronously in the effect, so the
  // retry affordance is live by the next interaction; orphan/late errors
  // (errorKind null) never re-open. The gate is NOT an acceptance: it re-opens
  // the popover to host its confirmation ([RULING] 1), and confirming closes
  // again. Align runs own no dismissal — the popover stays mounted through
  // them (the FR-2.0.2/US-2.0.4 pins). The completion-dismiss effect above
  // still owns the successful-run close (including a run that ends before the
  // frame lands — the frame callback defers to it).
  const acceptedCloseRef = useRef<{ jobId: string } | null>(null)
  useEffect(() => {
    const state = jobs.getState()
    if (state.running !== null) {
      if (state.pendingConfirmDownload !== null) {
        if (acceptedCloseRef.current !== null && acceptedCloseRef.current.jobId === state.running.jobId) setPopoverOpen(true)
        return
      }
      if (state.error !== null || state.bootError != null) return
      if (state.running.kind === 'transcribe') {
        const jobId = state.running.jobId
        acceptedCloseRef.current = { jobId }
        const frame = requestAnimationFrame(() => {
          const now = jobs.getState()
          if (now.running === null || now.running.jobId !== jobId) return
          if (now.pendingConfirmDownload !== null || now.error !== null || now.bootError != null) return
          setPopoverOpen(false)
        })
        return () => cancelAnimationFrame(frame)
      }
      acceptedCloseRef.current = null
      return
    }
    const ownedFailure = state.bootError != null || (state.error !== null && state.errorKind !== null)
    if (ownedFailure && acceptedCloseRef.current !== null) setPopoverOpen(true)
  }, [jobs, jobsState.running, jobsState.error, jobsState.bootError, jobsState.pendingConfirmDownload])
  const settingsState = useSnapshot(settings)
  const { project: currentProject } = useSnapshot(project)
  const [tab, setTab] = useState<SidebarTab>('subtitles')
  const [popoverOpen, setPopoverOpen] = useState(false)
  // FR-08.5 (unit-08, #68): the unit-03 > 100 MB gate of a RUNNING job,
  // rendered by the header when the popover is closed (single source: the
  // jobs slice's `pendingConfirmDownload`; the same affordance +
  // `confirmModelDownload` flow the popover hosts).
  const pendingJobConfirm = jobsState.pendingConfirmDownload
  // FR-204.4 (unit-204): the Offline models panel open state lives here so
  // both the ⋯ menu (PwaChrome) and the TranscribePopover fast-fail
  // suggestion open the SAME panel. Only reachable when the pwa slot mounts.
  const [modelsPanelOpen, setModelsPanelOpen] = useState(false)
  // unit-116 (FR-116.1–.4, #62): single-overlay discipline — the ⋯ menu open
  // state is hoisted here (PwaChrome renders controlled) so opening either
  // header overlay closes the other; no global store (the coordination lives
  // exactly where the popover already lived). Escape arrives through the
  // registry (`overlay.close`, the [RULING] — useCommands stays the only
  // keydown consumer); outside dismissal is a document POINTERDOWN added on
  // open and removed on close (never a keyboard handler).
  const [menuOpen, setMenuOpen] = useState(false)
  const transcribeButtonRef = useRef<HTMLButtonElement>(null)
  const transcribeWrapRef = useRef<HTMLSpanElement>(null)
  const openPopover = useCallback((): void => {
    setPopoverOpen(true)
    setMenuOpen(false)
    // unit-118 (CC-118.2): single overlay — opening a header overlay closes find.
    transport?.app.editor.setSearchOpen(false)
  }, [transport])
  const togglePopover = useCallback((): void => {
    if (!popoverOpen) setMenuOpen(false)
    setPopoverOpen(!popoverOpen)
    if (!popoverOpen) transport?.app.editor.setSearchOpen(false)
  }, [popoverOpen, transport])
  // PwaChrome reports every ⋯-menu toggle here; opening the menu closes the
  // popover (the mirror of openPopover — mutual exclusion, no global store).
  const onMenuOpenChange = useCallback(
    (open: boolean): void => {
      setMenuOpen(open)
      if (open) {
        setPopoverOpen(false)
        transport?.app.editor.setSearchOpen(false)
      }
    },
    [transport],
  )
  // unit-118 (#66, CC-118.2): find/search is the THIRD overlay in the
  // unit-116 single-overlay model. Its truth is the editor store (`searchOpen`,
  // driven ONLY by the registry `transcript.search-open`), mirrored into React
  // state by an edge subscription — opening find closes the header overlays
  // (the reverse direction is the mutual-exclusion added to the popover/menu
  // open paths below), and the `overlay-open` gate reader now includes it, so
  // Escape resolves to `overlay.close` (precedence 0, above `not-editing`)
  // instead of `transcript.deselect` — NO new binding row, the frozen registry
  // stays byte-identical. Focus before the open is restored on close (the
  // popover doctrine — focus never strands on the unmounted input).
  const [findOpen, setFindOpen] = useState<boolean>(transport?.app.editor.getState().searchOpen ?? false)
  const findFocusRestoreRef = useRef<HTMLElement | null>(null)
  useEffect(() => {
    if (transport === undefined) return
    let prev = transport.app.editor.getState().searchOpen
    return transport.app.editor.subscribe(() => {
      const next = transport.app.editor.getState().searchOpen
      if (next && !prev) {
        // Synchronous with the dispatch — still the PRE-open focus target
        // (Transcript's focus-into-input effect runs later, in React-land).
        findFocusRestoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
        setFindOpen(true)
        setPopoverOpen(false)
        setMenuOpen(false)
      } else if (!next && prev) {
        setFindOpen(false)
      }
      prev = next
    })
  }, [transport])
  // The `overlay-open` gate reader (registry reader-injection precedent,
  // registerSearchOpenReader): the truth is React state, mirrored into a ref
  // so the once-registered reader never reads a stale closure.
  const overlayOpenRef = useRef(false)
  overlayOpenRef.current = popoverOpen || menuOpen || findOpen
  useEffect(() => registerOverlayOpenReader(() => overlayOpenRef.current), [])
  // `overlay.close` (Escape, gated overlay-open): close whichever overlay is
  // open and return focus to its trigger. Re-registered while an overlay is
  // open so the handler sees the current state (registerCommandHandler
  // ownership precedent — the mounted surface owns its handler).
  useEffect(() => {
    if (!popoverOpen && !menuOpen && !findOpen) return
    return registerCommandHandler('overlay.close', () => {
      if (popoverOpen) {
        setPopoverOpen(false)
        transcribeButtonRef.current?.focus()
      } else if (menuOpen) {
        setMenuOpen(false)
        document.querySelector<HTMLButtonElement>('.shell-pwa-menu-button')?.focus()
      } else {
        transport?.app.editor.setSearchOpen(false)
        const restore = findFocusRestoreRef.current
        if (restore !== null && restore.isConnected) restore.focus()
        findFocusRestoreRef.current = null
      }
    })
  }, [popoverOpen, menuOpen, findOpen, transport])
  // FR-116.2 (#62): outside POINTERDOWN dismisses the popover — added on
  // open, removed on close (no leak). Anything inside the trigger's wrapper
  // (trigger + popover + its surfaces) keeps the popover open.
  useEffect(() => {
    if (!popoverOpen) return
    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (target === null) return
      if (transcribeWrapRef.current?.contains(target) === true) return
      setPopoverOpen(false)
      transcribeButtonRef.current?.focus()
    }
    document.addEventListener('pointerdown', onPointerDown)
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [popoverOpen])
  // FR-105.4 (US-2.3.3): the ⌘/ shortcuts overlay is Workbench-owned (the
  // frozen seam mounts it when view.shortcuts-overlay dispatches); Esc /
  // backdrop close flows through ShortcutsOverlay's onClose.
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [toastCodes, setToastCodes] = useState<readonly string[] | null>(null)
  // FR-206.4 (unit-206, #71 defect 3 — the #65 family): the OFFLINE/uncached
  // transcribe fast-fail is announced like every other rejection — a
  // HUMAN-worded primary line with the frozen CODE only in the secondary
  // detail line (the Toast contract pinned by the unit-111/112 acceptance).
  // The status-bar `job-error` code stays exactly as frozen; the toast is the
  // never-silent half (role=alert). Edge-triggered per code: one toast per
  // failure, re-armed when the error slot clears (the next job start).
  // unit-119 (FR-119.1, #65 residual 1 — RULING 1 "extend the job-error
  // effect with merge semantics"): the scope widens from the offline codes
  // ONLY to EVERY job:error with NO running job (SM.5, jobs.ts:872-889 —
  // intake's probe is not a jobs-store job, so a probe-side rejection of a
  // file that PASSED intake records exactly there) plus the offline
  // fast-fail. A probe rejection now merges into the visible toast — it
  // never replaces/steals an intake-rejection toast (CC-109.2 frozen
  // parity; the merge is why the old scope existed at all). Job errors the
  // store OWNED (a running transcribe/align job — errorKind set) keep
  // their existing surfaces: the status bar, the align chip — the intake
  // drop path owns their toast. The status-bar `job-error` code surface
  // (unit-114 freeze) is untouched. Edge-trigger + re-arm preserved.
  const jobErrorCode = jobsState.error?.code ?? null
  const jobErrorKind = jobsState.errorKind ?? null
  const lastJobToastRef = useRef<string | null>(null)
  // unit-119: useSnapshot's store subscription flushes SYNCHRONOUSLY
  // (flushSync(sync)) — a probe rejection scripted inside intake's
  // handleFiles lands BEFORE runIntake's outcome flushSync, whose clean-
  // flight null branch would clobber it. While an intake flight is in
  // flight the effect QUEUES the code; runIntake's flushSync merges the
  // queue with the classification rejections (null branch keeps its frozen
  // re-arm semantics — a clean flight with nothing queued still clears).
  // unit-119 F1 (#65, AUDIT_DIRTY): the queue is scoped PER FLIGHT — a
  // second drop during a suspended flight (a slow large-caption import)
  // used to let the later-completing flight's ABSOLUTE setToastCodes evict
  // the codes an earlier flight already announced. Each flight owns a
  // monotonic token; a code landing during ANY flight queues under the
  // MOST RECENTLY STARTED in-flight token, and each flight's flushSync
  // drains ONLY its own queue — so no flight ever announces another
  // flight's codes, and the outcome flushSync MERGES its own codes into
  // the visible toast (RULING 1 merge-never-steal) instead of replacing
  // it. Single-flight behavior is byte-identical: the stack holds one
  // entry, the queue is that flight's own, and the frozen CC-109.2
  // ordering (a synchronous probe reply during handleFiles beats the
  // outcome flushSync; the queue drains exactly once) is preserved.
  const intakeFlightSeqRef = useRef(0)
  // In-flight flight tokens in start order — the LAST entry is the
  // attribution target for a landing code. A flight pops ONLY its own
  // token, so when a later-started flight completes first, attribution
  // reverts to the earlier flight still suspended: a code can never be
  // stranded under a completed flight's queue.
  const intakeFlightStackRef = useRef<number[]>([])
  const probeToastQueuesRef = useRef<Map<number, string[]>>(new Map())
  useEffect(() => {
    if (jobErrorCode === null) {
      lastJobToastRef.current = null
      return
    }
    if (jobErrorCode === lastJobToastRef.current) return
    const orphanOrProbe = jobErrorKind === null
    const offlineFastFail = jobErrorCode === 'NETWORK'
    if (!orphanOrProbe && !offlineFastFail) return
    lastJobToastRef.current = jobErrorCode
    const token = intakeFlightStackRef.current.at(-1)
    if (token !== undefined) {
      const queue = probeToastQueuesRef.current.get(token) ?? []
      probeToastQueuesRef.current.set(token, [...queue, jobErrorCode])
      return
    }
    setToastCodes((current) => (current === null ? [jobErrorCode] : current.includes(jobErrorCode) ? current : [...current, jobErrorCode]))
  }, [jobErrorCode, jobErrorKind])
  const [importReport, setImportReport] = useState<ImportReport | null>(null)
  // FR-104.9 (slice D): the caption file whose import dialog is open.
  const [captionDrop, setCaptionDrop] = useState<File | null>(null)
  // US-302.4 escape hatch: the Languages section "Import translation file"
  // button drives a hidden caption picker feeding the same import dialog, whose
  // "Add as translation" mode handles the track. Absent port → stays a no-op.
  const translationImportRef = useRef<HTMLInputElement | null>(null)
  // unit-202: export dialog (lazy chunk, FR-202.7), in-flight burn-in run
  // (US-3.2.3 progress + cancel), and the completion toast sentence.
  const [exportOpen, setExportOpen] = useState(false)
  const [exportDialog, setExportDialog] = useState<ComponentType<ExportDialogProps> | null>(null)
  // unit-114 (CC-114.4): hover/press-early preheat — pointerover/pointerdown
  // start the lazy chunk fetch well before the click handler runs (hides the
  // fetch under the hover-to-release window). Reporting stays with
  // openExport (the click): a hover that never clicks is not a user-visible
  // failure. One shared promise; a CLICKED failure nulls it so the next
  // click retries honestly.
  const exportPreheatRef = useRef<Promise<typeof import('../export/ExportDialog')> | null>(null)
  const [exportRun, setExportRun] = useState<ExportRunState | null>(null)
  const exportCancellingRef = useRef(false)
  const [exportToast, setExportToast] = useState<ExportToastState | null>(null)
  const exportHandleRef = useRef<ExportHandle | null>(null)
  const [exportCaps, setExportCaps] = useState<Capabilities | null>(null)
  // unit-207 (FR-207.1/.3/.4): the in-flight burn-in session (provisional →
  // real jobId reconciliation + cancel-during-pending abandonment), the
  // committed-run mirror the watchdog validates against on fire, and its
  // bounded timer. Never a second source of truth — refs mirror state.
  const exportSessionRef = useRef<{ id: string; cancelled: boolean } | null>(null)
  const exportRunSeqRef = useRef(0)
  const exportRunRef = useRef<ExportRunState | null>(null)
  const exportWatchdogTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => {
    exportRunRef.current = exportRun
  }, [exportRun])
  function clearExportWatchdog(): void {
    if (exportWatchdogTimerRef.current !== null) {
      clearTimeout(exportWatchdogTimerRef.current)
      exportWatchdogTimerRef.current = null
    }
  }
  // FR-207.4: armed while a run row is mounted, REFRESHED on every
  // job:progress (a healthy ≥ 1 Hz run never expires — the timer is a
  // sliding window, not a fixed deadline), cleared on any terminal event,
  // cancel and unmount. The fire callback re-validates against the committed
  // row (mounted + same job + not cancelling) so a stale timer can never
  // surface a spurious error after success/cancel/cross-job events.
  function armExportWatchdog(jobId: string): void {
    clearExportWatchdog()
    exportWatchdogTimerRef.current = setTimeout(() => {
      exportWatchdogTimerRef.current = null
      const run = exportRunRef.current
      if (run === null || run.jobId !== jobId || run.cancelling) return
      clearExportWatchdog()
      exportSessionRef.current = null
      setExportToast({ primary: EXPORT_TOAST_COPY.EXPORT_STALLED ?? EXPORT_TOAST_GENERIC, code: 'EXPORT_STALLED' })
      setExportRun(null)
      const handle = exportHandleRef.current
      exportHandleRef.current = null
      if (handle !== null && handle.jobId === jobId) void handle.cancel().catch(() => undefined)
    }, exportStallWatchdogMs)
  }
  useEffect(
    () => () => {
      clearExportWatchdog()
    },
    [],
  )
  // The FR-102.6 overlay canvas mounts INSIDE the reserved canvas layer (the
  // host node stays unit-101's).
  const canvasHostRef = useRef<HTMLDivElement | null>(null)

  // FR-106.5 (slice D): the composition root owns the panelState snapshot —
  // the active tab is reported up (the tab remains Workbench-owned state).
  useEffect(() => {
    onTabChange?.(tab)
  }, [tab, onTabChange])

  // Intake flows (drop / sample): outcomes are pushed into local UI state —
  // rejections as reason CODES, the latest import as the report. flushSync so
  // the DOM settles before awaiting callers resume (same contract as
  // useSnapshot's store binding).
  // unit-119 (FR-119.1): the in-flight queue lets the job-error effect hold
  // codes that land DURING handleFiles (a synchronous probe reply beats this
  // outcome flushSync); the flushSync merges the queue with the
  // classification rejections — a second rejection MERGES into the visible
  // toast, never steals it ([RULING] 1; the frozen CC-109.2 parity leg guards
  // exactly this ordering). The null branch keeps its frozen re-arm
  // semantics: a clean flight with nothing queued still clears the toast.
  // unit-119 F1 (#65): the queue is PER FLIGHT (token below) and the
  // outcome merge is additive — overlapping flights never evict an
  // announced code (see the effect's queue comment above).
  async function runIntake(files: readonly File[]): Promise<void> {
    intakeFlightSeqRef.current += 1
    const token = intakeFlightSeqRef.current
    intakeFlightStackRef.current.push(token)
    probeToastQueuesRef.current.set(token, [])
    try {
      const outcome = await intake.handleFiles(files)
      flushSync(() => {
        // Per-flight drain: ONLY this flight's queued codes — an
        // overlapping flight's queue is drained at ITS OWN flushSync.
        const queued = probeToastQueuesRef.current.get(token) ?? []
        probeToastQueuesRef.current.delete(token)
        const rejected = [...new Set(outcome.rejected.map((entry) => entry.reason))]
        const codes = rejected.length > 0 ? [...new Set([...rejected, ...queued])] : queued
        // Merge-never-steal (RULING 1, unit-119 F1): this flight's codes
        // MERGE into the visible toast — a later-completing flight can
        // never evict codes an earlier flight (or a late orphan error)
        // already announced. The FROZEN clean-flight semantics are
        // preserved: a flight with nothing of its own (no rejections,
        // nothing queued) still clears the toast (the null branch).
        setToastCodes((current) => {
          if (codes.length === 0) return null
          if (current === null) return codes
          const merged = [...current]
          for (const code of codes) {
            if (!merged.includes(code)) merged.push(code)
          }
          return merged
        })
        setImportReport(outcome.importedCaptions.at(-1)?.report ?? null)
      })
    } catch {
      // IN.9 (adversary adjudication, CC-101.2): a rejecting intake (seam or
      // engine) is announced honestly at the UI boundary — mirror of
      // loadSample's catch — and never escapes as an unhandled rejection.
      // The flight's OWN queue is drained (a queued code's surface stays
      // the frozen status-bar `job-error`; it never leaks into a later
      // flight).
      probeToastQueuesRef.current.delete(token)
      flushSync(() => {
        setToastCodes(['INTAKE_FAILED'])
      })
    } finally {
      // Pop ONLY this flight's token — an overlapping flight keeps its
      // own attribution (and its own queue) until IT completes.
      intakeFlightStackRef.current = intakeFlightStackRef.current.filter((entry) => entry !== token)
    }
  }

  // unit-109 (CC-109.1): the picker is an ENTRY that must land its project row
  // without waiting on a user edit — the launch-queue `consume()` doctrine:
  // clean-on-attach pins the createProject sighting as a baseline (never a
  // change), so a `setProjectName(self)` bump (updatedAt) makes the never-saved
  // project an accepted change and `saveNow` writes the row. Intake/validation/
  // persistence stay untouched — same handleFiles, same toasts, same codes;
  // the drop path keeps its byte-identical unit-101/106 behavior.
  async function runIntakeFromPicker(files: readonly File[]): Promise<void> {
    const before = project.getState().project
    const beforeId = before?.id ?? null
    // unit-113 (FR-113.3 #58): `fillProject` keeps the CURRENT (blank) row's
    // id — the settle also fires on the blank→media asset transition.
    const beforeBlank = before !== null && isBlankMediaAsset(before.asset)
    await runIntake(files)
    if (persistence === undefined) return
    await new Promise<void>((resolve) => {
      let unsubscribe: (() => void) | null = null
      const settle = (): void => {
        unsubscribe?.()
        resolve()
      }
      const deadline = setTimeout(settle, 10_000)
      unsubscribe = project.subscribe(() => {
        const landed = project.getState().project
        if (landed !== null && !isBlankMediaAsset(landed.asset) && (landed.id !== beforeId || beforeBlank)) {
          clearTimeout(deadline)
          unsubscribe?.()
          project.setProjectName(landed.name)
          void persistence.saveNow('manual').then(
            () => resolve(),
            () => resolve(),
          )
        }
      })
    })
  }

  // The last row opened through the Media-tab list this session (the
  // interrupted-banner owner switch — the list row banner covers it while the
  // list is mounted; the shell banner owns every other tab).
  const [lastListOpenedId, setLastListOpenedId] = useState<string | null>(null)

  // FR-113.3 (unit-113, #58): New project ACTIVATES the workspace — header,
  // asset card (blank → empty copy), stage (no previous <video>/<audio>),
  // playhead and selection all belong to the fresh row from click #1.
  function activateNewProject(id: string, loaded: LoadedProject): void {
    project.loadProject?.(loaded.project)
    if (transport !== undefined) {
      transport.app.history.clear()
      transport.app.editor.setPlayhead(0)
      transport.app.editor.setSelection({ anchorBlockId: null, focusBlockId: null })
      transport.stage.setMediaSource(null)
    }
    // A fresh workspace lands on its WORK panel (the frozen drop-on-New
    // contract observes the new project's rows — the Subtitles panel is the
    // intake destination, exactly like the first-run screen).
    setTab('subtitles')
    setLastListOpenedId(null)
    onNewProjectActivated?.(id, loaded)
  }

  function preheatExport(): void {
    if (exportDialog === null && exportPreheatRef.current === null) {
      exportPreheatRef.current = import('../export/ExportDialog')
    }
  }

  const exportEnabled = project.hasBlocks()
  useEffect(() => {
    // unit-114 (CC-114.4): once the Export affordance is enabled the dialog
    // chunk is near-certain (caption work just happened) — fetch it now, off
    // the click path, so a stale-chunk failure (and the recovery prompt)
    // arrives before the user presses, not under the click's own round-trip.
    if (exportEnabled) preheatExport()
  }, [exportEnabled, exportDialog])

  function openExport(): void {
    setExportOpen(true)
    if (exportDialog === null) {
      // unit-114 (CC-114.4, #50-C): a failed lazy chunk (stale hashed
      // post-deploy) used to leave the app a silent half-loaded zombie —
      // report it on the self-heal bus (the SW surface turns it into the
      // same user-confirmed unregister+reload prompt, never auto-reload).
      preheatExport()
      const pending = exportPreheatRef.current
      if (pending !== null) {
        void pending
          .then((m) => {
            setExportDialog(() => m.ExportDialog)
          })
          .catch(() => {
            if (exportPreheatRef.current === pending) exportPreheatRef.current = null
            reportChunkLoadFailure('CHUNK_LOAD_FAILED')
          })
      }
    }
  }

  function buildSnapshot(): ProjectSnapshot | null {
    if (currentProject === null) return null
    return { ...structuredClone(currentProject), snapshotVersion: currentProject.updatedAt }
  }

  async function onSidecarExport(opts: { format: SidecarFormat; track: SidecarTrack; speakerLabels: SpeakerLabelMode }): Promise<void> {
    const snapshot = buildSnapshot()
    if (snapshot === null) return
    const [{ exportSidecar }, { saveBlob }] = await Promise.all([import('../../state/services/export-sidecar'), import('../export/save-file')])
    const result = exportSidecar(snapshot, opts)
    const outcome = await saveBlob(result.blob, result.filename, result.mime)
    if (outcome.via === 'cancelled') return
    setExportToast({ primary: outcome.via === 'picker' ? `Saved to ${outcome.fileName}` : 'Download', code: null })
  }

  function dialogCapabilities(): Capabilities {
    if (exportCaps !== null) return exportCaps
    // probe pending: conservative requirements view until the flags exist
    return { tier: 'T4', webgpuAdapter: false, wasmSimd: false, audioDecoder: false, audioEncoder: false, videoEncoder: false, deviceMemGB: null, online: true, reasons: [] }
  }

  // unit-207 (FR-207.1–.4, #61): the burn-in click path is NEVER silent.
  // (1) The run row mounts synchronously on the click (provisional jobId) —
  //     the closed dialog hands off to it immediately, no "dialog closed →
  //     Idle" window while the source resolves. (2) The whole async body
  //     lands on progress, a save, or a coded error — every failure branch
  //     (source null / source THROW / start()-throw) surfaces on the
  //     export-toast and clears the row; the void-async has a .catch, so no
  //     unhandled rejection ever escapes (the #61 signature). (3) The
  //     stall watchdog (armExportWatchdog) bounds the "worker booted but
  //     never answers" family with the coded EXPORT_STALLED.
  function onBurnIn(settings: ExportSettings): void {
    const snapshot = buildSnapshot()
    if (snapshot === null || exportDeps === undefined || currentProject === null) return
    setExportOpen(false)
    const assetName = currentProject.asset.name
    const projectId = currentProject.id
    const container = currentProject.asset.container
    // FR-207.1: the row exists the INSTANT the click lands — before any
    // await. The provisional jobId is locally unique (never a worker jobId),
    // reconciled to handle.jobId once start() returns.
    exportRunSeqRef.current += 1
    const provisionalId = `burn-in-pending-${exportRunSeqRef.current}`
    const session = { id: provisionalId, cancelled: false }
    exportSessionRef.current = session
    exportHandleRef.current = null
    exportCancellingRef.current = false
    setExportToast(null)
    setExportRun({ jobId: provisionalId, snapshotVersion: snapshot.snapshotVersion, processedSec: 0, totalSec: snapshot.asset.duration, cancelling: false })
    armExportWatchdog(provisionalId)
    const failCoded = (code: string): void => {
      if (exportSessionRef.current !== session) return
      clearExportWatchdog()
      exportSessionRef.current = null
      exportHandleRef.current = null
      setExportToast({ primary: EXPORT_TOAST_COPY[code] ?? EXPORT_TOAST_GENERIC, code })
      setExportRun((prev) => (prev !== null && prev.jobId === provisionalId ? null : prev))
    }
    const abandoned = (): boolean => exportSessionRef.current !== session || session.cancelled
    void (async () => {
      let blob: Blob | null
      try {
        blob = await exportDeps.getSourceBlob(projectId)
      } catch (err) {
        // FR-207.2: the throw branch (context.ts NO_MEDIA_SOURCE /
        // MEDIA_FETCH_FAILED) — surfaced with its code, never unobserved.
        failCoded(exportFailureCode(err))
        return
      }
      if (abandoned()) return
      if (blob === null) {
        failCoded('MEDIA_UNAVAILABLE')
        return
      }
      let handle: ExportHandle
      try {
        const file = new File([blob], assetName, { type: `video/${container ?? 'mp4'}` })
        handle = exportDeps.exportService.start(snapshot, file, settings)
      } catch (err) {
        // FR-207.3: a synchronous start() failure (worker unavailable).
        failCoded(exportFailureCode(err))
        return
      }
      if (abandoned()) {
        // cancelled while the source resolved — abandon the job just started.
        void handle.cancel().catch(() => undefined)
        return
      }
      exportHandleRef.current = handle
      exportCancellingRef.current = false
      session.id = handle.jobId
      exportSessionRef.current = session
      setExportRun((prev) => (prev !== null && prev.jobId === provisionalId ? { ...prev, jobId: handle.jobId } : prev))
      armExportWatchdog(handle.jobId)
      handle.subscribe((event) => {
        if (event.t === 'job:progress') {
          setExportRun((prev) => (prev === null || prev.jobId !== event.jobId ? prev : { ...prev, processedSec: event.processedSec, totalSec: event.totalSec }))
          armExportWatchdog(event.jobId)
        } else if (event.t === 'export:result') {
          clearExportWatchdog()
          void (async () => {
            const { saveBlob } = await import('../export/save-file')
            try {
              const out = await saveBlob(event.blob, `${assetName.replace(/\.[^.]+$/, '')}.mp4`, 'video/mp4')
              setExportToast({ primary: out.via === 'cancelled' ? 'Download cancelled' : out.via === 'picker' ? `Saved to ${out.fileName}` : 'Download', code: null })
            } catch {
              setExportToast({ primary: EXPORT_TOAST_COPY.SAVE_FAILED ?? EXPORT_TOAST_GENERIC, code: 'SAVE_FAILED' })
            }
            if (exportSessionRef.current === session) exportSessionRef.current = null
            if (exportHandleRef.current?.jobId === event.jobId) exportHandleRef.current = null
            // FR-207.4: no spurious stall after success (watchdog already
            // cleared above). The row itself STAYS MOUNTED after the save
            // settles — the frozen CC-202.6 reader samples the final 100 %
            // tick from it (unit-202 contract, behaviour-identical).
          })().catch(() => undefined)
        } else if (event.t === 'job:error') {
          clearExportWatchdog()
          if (exportSessionRef.current === session) exportSessionRef.current = null
          setExportToast({ primary: EXPORT_TOAST_COPY[event.error.code] ?? EXPORT_TOAST_GENERIC, code: event.error.code })
          setExportRun(null)
          exportHandleRef.current = null
        } else if (event.t === 'job:done') {
          // terminal: the watchdog is satisfied by the worker answering; the
          // row stays mounted until the export:result save settles (CC-202.6).
          clearExportWatchdog()
        }
      })
    })().catch((err: unknown) => {
      // FR-207.2/3 belt-and-braces: nothing below the branches above may
      // reject unobserved either — a coded error, not silence.
      failCoded(exportFailureCode(err))
    })
  }

  // Always-on: the whole shell accepts drops (FR-2.0.3 Media-tab re-import
  // shares this intake); the first-run drop zone stops propagation so a drop
  // is never processed twice.
  // FR-104.9 (unit-104 slice D): on an OPEN project a caption-only drop opens
  // the import dialog instead of running intake (design.md § Bring-your-own
  // captions). Media anywhere in the drop — or an empty project — keeps the
  // unit-101 intake path byte-identically (media + captions together on an
  // empty project create the project with the imported source track).
  // unit-112 (FR-112.2): ONE selection router for the shell drop AND the
  // Media-tab caption-add control — byte-identical classification for both
  // entry points (unit-109's two-pipeline rule).
  function routeSelection(files: readonly File[]): void {
    if (currentProject !== null && transport?.captionImport !== undefined) {
      const hasMedia = files.some((file) => isMediaFileName(file.name) || file.type.startsWith('video/') || file.type.startsWith('audio/'))
      if (!hasMedia) {
        const captionFile = files.find((file) => isCaptionFileName(file.name))
        if (captionFile !== undefined) {
          // FR-106.6 (slice D): a caption-named drop first gets the app-owned
          // PROJECT sniff (`.zipscribe.json` envelope → import + open); not a
          // project (or no seam, or a throwing seam) lands on the untouched
          // FR-104.9 dialog.
          if (interceptProjectFile !== undefined) {
            void interceptProjectFile(captionFile)
              .then((handled) => {
                if (!handled) flushSync(() => setCaptionDrop(captionFile))
              })
              .catch(() => {
                flushSync(() => setCaptionDrop(captionFile))
              })
            return
          }
          setCaptionDrop(captionFile)
          return
        }
      }
    }
    // unit-113 (FR-113.2 #57, FR-113.3 #58): a plain SHELL drop is an ENTRY
    // too — it must settle into a saved row (HEAD left the indicator `idle`
    // and the created row only reached IDB on the next user edit; the #70
    // row-loss family). Same handleFiles, same toasts/codes.
    void runIntakeFromPicker(files)
  }

  const onShellDrop = (event: ReactDragEvent<HTMLDivElement>): void => {
    event.preventDefault()
    const files = Array.from(event.dataTransfer?.files ?? [])
    if (files.length === 0) return
    routeSelection(files)
  }

  const theme = resolveTheme(settingsState)
  // FR-2.0.5: the theme attribute lives on the document root so the design
  // tokens (:root[data-theme], design.md) resolve for ported overlays too.
  // (Hook order: this effect runs before the T4 early return as well.)
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  // FR-105.4: the always-live ⌘/ chord resolves through the registry
  // (useCommands is the only keydown consumer); this handler owns the mount.
  useEffect(() => registerCommandHandler('view.shortcuts-overlay', () => setShortcutsOpen(true)), [])

  if (jobsState.capability?.tier === 'T4') return <BlockedScreen reasons={jobsState.capability.reasons} />

  return (
    <div data-testid="workbench-shell" className="ws-shell" onDragOver={(event) => event.preventDefault()} onDrop={onShellDrop}>
      <header role="banner" className="ws-header">
        <span className="ws-brand">Zipscribe</span>
        {/* FR-1.0.8 deploy-smoke contract: the build identity stays visible.
            typeof-guarded because the vite `define` is absent under vitest. */}
        <span data-testid="build-info" className="ws-build-info">
          {typeof __ZIP_VERSION__ === 'string' ? __ZIP_VERSION__ : ''}
        </span>
        <input
          data-testid="project-name"
          className="ws-project-name"
          aria-label="Project name"
          value={currentProject?.name ?? ''}
          disabled={currentProject === null}
          onChange={(event) => {
            project.setProjectName(event.target.value)
          }}
        />
        <TierChip tier={jobsState.capability?.tier ?? null} notice={jobsState.tierNotice} />
        {/* FR-204 (unit-204): the chip/menu sit beside the tier chip per
            design.md; the panel + toast are fixed overlays so the header
            never gains height (frozen transcript layout budgets). */}
        {props.pwa !== undefined && (
          <PwaChrome
            jobs={jobs}
            persistence={props.persistence}
            modelCache={props.pwa.modelCache}
            persistenceDeps={props.pwa.persistenceDeps}
            panelOpen={modelsPanelOpen}
            onPanelOpen={setModelsPanelOpen}
            menuOpen={menuOpen}
            onMenuOpenChange={onMenuOpenChange}
          />
        )}
        <span className="ws-transcribe-wrap" ref={transcribeWrapRef}>
          <button
            ref={transcribeButtonRef}
            type="button"
            data-testid="transcribe-button"
            className="ws-button ws-button-primary"
            // unit-113 (FR-113.3): an activated BLANK row has no media — the
            // frozen NO_MEDIA_SOURCE path would only hang a job; the honest
            // affordance for a media-less workspace is the DropZone.
            disabled={currentProject === null || isBlankMediaAsset(currentProject.asset) || jobsState.running !== null}
            onClick={() => {
              togglePopover()
            }}
          >
            Transcribe
          </button>
          {popoverOpen && currentProject !== null && (
            <TranscribePopover jobs={jobs} jobsState={jobsState} hasCaptions={currentProject.blocks.length > 0} offlineSuggestion={props.pwa !== undefined ? { open: () => setModelsPanelOpen(true) } : undefined} />
          )}
          {/* FR-08.5 (US-08.1, #68): a job's > 100 MB `model:confirm-required`
              gate is answered with the SAME Transcribe download confirmation
              (same affordance, same `jobs.confirmModelDownload` flow) while
              the popover is closed — the toolbar Align-to-audio run must ask
              for the download exactly as Start does, never collapse into an
              instant fail. While the popover is OPEN its own confirmation is
              the single instance (identical markup, no duplicate surface). */}
          {!popoverOpen && jobsState.running !== null && pendingJobConfirm !== null && (
            <div data-testid="model-download-confirm" role="alertdialog" aria-label="Model download confirmation" className="ws-confirm ws-confirm-job">
              <p className="ws-confirm-copy">
                {pendingJobConfirm.model} is not cached yet — {Math.round(pendingJobConfirm.bytes / 1_000_000)} MB downloads on first use.
              </p>
              <button
                type="button"
                data-testid="model-download-confirm-button"
                className="ws-button ws-button-primary"
                onClick={() => {
                  jobs.confirmModelDownload(pendingJobConfirm.model)
                }}
              >
                Download and continue
              </button>
            </div>
          )}
        </span>
        <button
          type="button"
          data-testid="export-button"
          className="ws-button"
          disabled={!project.hasBlocks()}
          onPointerOver={preheatExport}
          onPointerDown={preheatExport}
          onClick={() => {
            openExport()
            void probeFullCapability()
              .then(setExportCaps)
              .catch(() => undefined)
          }}
        >
          Export
        </button>
      </header>
      {exportRun !== null && (
        <div className="ws-export-progress" data-testid="export-progress" role="status">
          {/* unit-119 (FR-119.3, [RULING] 3): the human version line KEEPS the
              version number (the frozen US-3.2.3 provenance leg reads it) and
              never prints the internal `snapshot v<digits>` stamp. */}
          <span data-testid="export-snapshot-version">Built from project snapshot version {exportRun.snapshotVersion}</span>
          {/* FR-207.2 (unit-207): a REAL determinate progressbar —
              aria-valuenow 0…100 from processedSec/totalSec (the unit-114
              doctrine, mirrors job-progressbar) — keeping the %/timecodes
              span text the frozen CC-202.6 reader parses. */}
          <span
            role="progressbar"
            aria-label="Export progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.max(0, Math.round((exportRun.processedSec / Math.max(exportRun.totalSec, 0.001)) * 100)))}
          >
            {Math.round((exportRun.processedSec / Math.max(exportRun.totalSec, 0.001)) * 100)}% · {exportRun.processedSec.toFixed(1)} s / {exportRun.totalSec.toFixed(1)} s
          </span>
          <button
            type="button"
            data-testid="export-cancel"
            className="ws-button"
            disabled={exportRun.cancelling}
            onClick={() => {
              // CC-202.6: the row stays mounted until the worker ACKS the
              // cancel with its terminal event (the service resolves the
              // cancel promise on job:done/job:error after the encoder
              // flush) — the e2e "cancel ≤ 2 s" measures that flush.
              if (exportCancellingRef.current) return
              const handle = exportHandleRef.current
              exportHandleRef.current = null
              exportCancellingRef.current = true
              // unit-207 (FR-207.4): a cancelled run is never stall-declared
              // afterwards; a pending source resolve abandons its job at the
              // session guard instead of mounting a ghost.
              if (exportSessionRef.current !== null) exportSessionRef.current.cancelled = true
              exportSessionRef.current = null
              clearExportWatchdog()
              setExportToast({ primary: EXPORT_TOAST_COPY.CANCELLED ?? EXPORT_TOAST_GENERIC, code: 'CANCELLED' })
              if (handle === null) {
                setExportRun(null)
                return
              }
              setExportRun((prev) => (prev === null ? null : { ...prev, cancelling: true }))
              void handle.cancel().finally(() => {
                setExportRun((prev) => (prev !== null && prev.jobId === handle.jobId ? null : prev))
              })
            }}
          >
            Cancel
          </button>
        </div>
      )}
      {exportToast !== null && (
        <div data-testid="export-toast" role="status" className="ws-toast">
          {exportToast.code === null ? (
            <span>{exportToast.primary}</span>
          ) : (
            <>
              <span className="ws-toast-primary">{exportToast.primary}</span>
              <span className="ws-toast-detail">{exportToast.code}</span>
            </>
          )}
        </div>
      )}
      {exportOpen && exportDialog !== null && currentProject !== null
        ? createElement(exportDialog, {
            snapshot: buildSnapshot() ?? { ...structuredClone(currentProject), snapshotVersion: currentProject.updatedAt },
            capabilities: dialogCapabilities(),
            onClose: () => {
              setExportOpen(false)
            },
            onSidecar: (opts: { format: SidecarFormat; track: SidecarTrack; speakerLabels: SpeakerLabelMode }) => {
              void onSidecarExport(opts)
            },
            onBurnIn,
          })
        : null}
      {importReport !== null && <ImportReportBanner report={importReport} />}
      <main className="ws-body">
        {!settingsState.collapsed.sidebar && (
          <>
            <section data-region="sidebar" data-testid="panel-sidebar" tabIndex={-1} role="region" aria-label="Sidebar" className="ws-sidebar" style={{ width: settingsState.panels.sidebarPx }}>
              <div role="tablist" aria-label="Sidebar panels" className="ws-tabs">
                {TABS.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="tab"
                    id={`tab-${entry.id}`}
                    data-testid={`tab-${entry.id}`}
                    aria-selected={tab === entry.id}
                    aria-controls={`tabpanel-${entry.id}`}
                    className="ws-tab"
                    onClick={() => {
                      setTab(entry.id)
                      // unit-116 (FR-116.2, #62 step 5): switching the sidebar
                      // tab dismisses the popover too (the outside-pointerdown
                      // path covers the mouse; this also covers keyboard tab
                      // activation, which never pointerdowns).
                      setPopoverOpen(false)
                    }}
                  >
                    {entry.label}
                    {entry.id === 'style' && !STYLE_TAB_ENABLED && <span className="ws-intent-badge">Intent 3</span>}
                  </button>
                ))}
              </div>
              {tab === 'subtitles' && (
                <div role="tabpanel" id="tabpanel-subtitles" data-testid="tabpanel-subtitles" aria-labelledby="tab-subtitles" className="ws-tabpanel">
                  {/* unit-110 CC-110.8 (#52): SINGLE transcript surface — the
                      unit-104 dual mount (unit-101 TranscriptPane + unit-104
                      Transcript, both role=list, mounted together) is collapsed
                      to ONE list at a time. With the editor app + rAF driver
                      present, `Transcript` IS the surface and streaming is a
                      MODE of it (it renders the frozen unit-101
                      `streaming-segment-row` rows + the FR-104.6 skeleton
                      itself). Without the transport the reserved unit-101
                      streaming-only pane renders alone, as before. */}
                  {transport !== undefined && transport.rafs !== undefined ? (
                    <Transcript app={transport.app} rafs={transport.rafs} jobs={jobs} settings={settings} onOpenTranscribe={() => setPopoverOpen(true)} />
                  ) : (
                    <TranscriptPane segments={jobsState.segments} />
                  )}
                  {transport !== undefined && (
                    <LanguagesSection
                      app={transport.app}
                      jobs={jobs}
                      onImportTranslation={
                        transport.captionImport !== undefined
                          ? () => {
                              translationImportRef.current?.click()
                            }
                          : undefined
                      }
                      onOpenTranscribe={() => setPopoverOpen(true)}
                    />
                  )}
                  {/* FR-204.2 (unit-204, offline.spec CC-204.2): with NO
                      project open, the persisted project rows are the
                      offline "open a project" affordance — mounted on the
                      default tab (an offline reload must not require tab
                      spelunking). Same ProjectList instance/behaviour as the
                      Media tab (opens through the onOpenProject seam). */}
                  {persistence !== undefined && currentProject === null && (
                    <ProjectList
                      persistence={persistence}
                      editor={transport?.app.editor}
                      onOpen={(projectId, loaded) => {
                        setLastListOpenedId(projectId)
                        onOpenProject?.(projectId, loaded)
                      }}
                      onNewProject={(id, loaded) => {
                        activateNewProject(id, loaded)
                      }}
                      onNewProjectPending={onNewProjectPending}
                      onRestartTranscription={(id) => {
                        onRestartTranscription?.(id)
                        openPopover()
                      }}
                      relinkMismatch={relinkMismatch}
                      onRelinkKeep={onRelinkKeep}
                      onRelinkReplace={onRelinkReplace}
                      onMediaFiles={(files) => {
                        void runIntakeFromPicker(files)
                      }}
                    />
                  )}
                </div>
              )}
              {tab === 'media' && (
                <div role="tabpanel" id="tabpanel-media" data-testid="tabpanel-media" aria-labelledby="tab-media" className="ws-tabpanel">
                  {/* unit-113 (FR-113.3 #58): an activated BLANK row renders the
                      media-tab empty copy — never a probed-looking asset card
                      for the previous project's fingerprint. */}
                  <MediaTab asset={currentProject !== null && !isBlankMediaAsset(currentProject.asset) ? currentProject.asset : null} />
                  {/* unit-112 (CC-112.2): media loaded ⇒ the caption-add affordance
                      stays on the Media tab (the DropZone picker is gone with the
                      first-run screen); no project ⇒ no affordance (empty copy). */}
                  {currentProject !== null && !isBlankMediaAsset(currentProject.asset) && transport?.captionImport !== undefined && <MediaCaptionAddButton onFiles={(files) => routeSelection(files)} />}
                  {/* unit-118 (#66, FR-118.6): the two EXPLICIT removal actions —
                      plain menu buttons on the Media tab, deliberately NOT keyboard
                      bindings — each non-undoable (applyWithoutHistory in the
                      service). Visibility reads the service truth (never a guess). */}
                  {transport?.removal !== undefined && (
                    <div className="ws-media-removal">
                      {transport.removal.hasMedia() && (
                        <button
                          type="button"
                          data-testid="remove-media"
                          className="ws-button"
                          onClick={() => {
                            transport.removal?.removeMedia()
                          }}
                        >
                          Remove media
                        </button>
                      )}
                      {transport.removal.hasImportedCaptions() && (
                        <button type="button" data-testid="remove-imported-captions" className="ws-button" onClick={() => transport.removal?.removeImportedCaptions()}>
                          Remove imported captions
                        </button>
                      )}
                    </div>
                  )}
                  {/* Unit-106 slice C (FR-106.5): the project list mounts BELOW the asset card when the persistence seam is injected — absent, the Media tab renders byte-identically to unit-101. The editor seam restores the reopen context (FR-106.5); project content loading is the caller's (slice D wires onOpenProject through src/app/context.ts). */}
                  {persistence !== undefined && (
                    <ProjectList
                      persistence={persistence}
                      editor={transport?.app.editor}
                      onOpen={(projectId, loaded) => {
                        setLastListOpenedId(projectId)
                        onOpenProject?.(projectId, loaded)
                      }}
                      onNewProject={(id, loaded) => {
                        activateNewProject(id, loaded)
                      }}
                      onNewProjectPending={onNewProjectPending}
                      onRestartTranscription={(id) => {
                        onRestartTranscription?.(id)
                        openPopover()
                      }}
                      relinkMismatch={relinkMismatch}
                      onRelinkKeep={onRelinkKeep}
                      onRelinkReplace={onRelinkReplace}
                      onMediaFiles={(files) => {
                        void runIntakeFromPicker(files)
                      }}
                    />
                  )}
                </div>
              )}
              {tab === 'style' && (
                <div role="tabpanel" id="tabpanel-style" data-testid="tabpanel-style" aria-labelledby="tab-style" className="ws-tabpanel">
                  {STYLE_TAB_ENABLED && transport !== undefined ? <StyleTab app={transport.app} /> : <p className="ws-empty">Styling arrives in Intent 3.</p>}
                </div>
              )}
            </section>
            <ResizeHandle
              region="sidebar"
              value={settingsState.panels.sidebarPx}
              onResize={(px) => {
                settings.setPanelSize('sidebar', px)
              }}
            />
          </>
        )}
        <div className="ws-center">
          {/* FR-113.5 (unit-113, #70): coded interrupted status for the ACTIVE project
              (count only — SECURITY-03) + resume affordance. While the Media-tab list is
              mounted with that row opened, the LIST's banner owns the status (frozen
              CC-106.2) — this shell copy never double-renders. */}
          {currentProject !== null && currentProject.transcription === 'partial' && !(tab === 'media' && lastListOpenedId === currentProject.id) && (
            <div data-testid="interrupted-transcription" role="status" className="ws-interrupted-transcription">
              {`Transcription was interrupted — ${String(currentProject.blocks.length)} blocks kept.`}
              <button
                type="button"
                data-testid="interrupted-restart-button"
                className="ws-button"
                onClick={() => {
                  onRestartTranscription?.(currentProject.id)
                  openPopover()
                }}
              >
                Re-run transcription
              </button>
            </div>
          )}
          {/* FR-113.2 (unit-113, #57): bytes gone and no handle to relink from —
              the honest locate-media prompt (testid family `relink-`) instead of a
              silently blank stage. */}
          {mediaUnattached !== null && (
            <div data-testid="relink-unattached-prompt" role="alert" className="ws-relink-warning">
              <p className="ws-relink-headline">Media file not available — locate it to restore the preview.</p>
              <button type="button" data-testid="relink-locate-button" className="ws-button" onClick={onLocateMedia}>
                Locate media file…
              </button>
            </div>
          )}
          <section data-region="stage" data-testid="panel-stage" tabIndex={-1} role="region" aria-label="Preview stage" className="ws-stage">
            <div data-testid="preview-canvas-layer" ref={canvasHostRef} className="ws-canvas-layer" aria-hidden="true" />
            {(currentProject === null || isBlankMediaAsset(currentProject.asset)) && (
              <DropZone
                jobsState={jobsState}
                onFiles={(files) => {
                  void runIntakeFromPicker(files)
                }}
                onIntakeFiles={(files) => {
                  void runIntakeFromPicker(files)
                }}
                onSample={() => {
                  void intake.loadSample().catch(() => {
                    flushSync(() => {
                      setToastCodes(['SAMPLE_FAILED'])
                    })
                  })
                }}
              />
            )}
            {currentProject !== null && !isBlankMediaAsset(currentProject.asset) && transport !== undefined && (
              <StageMedia app={transport.app} stage={transport.stage} asset={currentProject.asset} canvasHostRef={canvasHostRef} overlayRenderer={transport.overlayRenderer} visualizer={transport.visualizer} />
            )}
          </section>
          {!settingsState.collapsed.timeline && (
            <>
              <ResizeHandle
                region="timeline"
                value={settingsState.panels.timelinePx}
                onResize={(px) => {
                  settings.setPanelSize('timeline', px)
                }}
              />
              {/* Unit-103: the canvas timeline mounts INSIDE the unit-101 section (the d.ts-sanctioned region-nesting pattern — timeline-root carries its own data-region="timeline" + tabindex=0). The section itself stays present always (101 frozen); the panel needs the editor app + the rAF driver + a project, else the reserved placeholder renders. */}
              <section data-region="timeline" data-testid="panel-timeline" tabIndex={-1} role="region" aria-label="Timeline" className="ws-timeline" style={{ height: settingsState.panels.timelinePx }}>
                {transport !== undefined && transport.rafs !== undefined && currentProject !== null ? (
                  <Timeline app={transport.app} rafs={transport.rafs} dpr={typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1} />
                ) : (
                  <p className="ws-empty">Timeline arrives with unit-103.</p>
                )}
              </section>
            </>
          )}
        </div>
      </main>
      {toastCodes !== null && <Toast codes={toastCodes} />}
      <StatusBar jobsState={jobsState} persistence={persistence} />
      {shortcutsOpen && (
        <ShortcutsOverlay
          onClose={() => {
            setShortcutsOpen(false)
          }}
        />
      )}
      {captionDrop !== null && transport !== undefined && transport.captionImport !== undefined && (
        <CaptionImportDialog
          file={captionDrop}
          port={transport.captionImport}
          app={transport.app}
          onClose={() => {
            setCaptionDrop(null)
          }}
          onImported={() => {
            // unit-112 (CC-112.2/.3, #53): after a SUCCESSFUL import the
            // sidebar lands on Subtitles — the imported rows (and, for a
            // translation import, the Languages section) are visible without
            // a hunt. Cancel/reject never reach this callback.
            setTab('subtitles')
          }}
          commit={transport.removal !== undefined ? (payload) => transport.removal?.applyCaptionsImport(payload) ?? null : undefined}
        />
      )}
      <input
        ref={translationImportRef}
        type="file"
        accept=".srt,.vtt,.ass,.ssa"
        data-testid="translation-file-input"
        style={{ display: 'none' }}
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file !== undefined) setCaptionDrop(file)
          event.target.value = ''
        }}
      />
    </div>
  )
}
