// Jobs slice — engine-backed job state for the shell (tier chip, popover,
// progress, streaming segments).
//
// Shapes are the unit-101 frozen contract
// (tests/unit/workbench/unit101-api-contract.d.ts § @state/jobs); the canonical
// store shape is unit-102's, which extends — never breaks — these members.
// The engine is the FR-2.0.6 injectable seam: production wires the real
// workers behind `EnginePort`, tests script a double.
//
// SECURITY-03: this slice stores protocol objects verbatim; nothing here ever
// logs or derives strings from segment/caption content.

import { createStore } from 'zustand/vanilla'
import { immer } from 'zustand/middleware/immer'
import type { AsrEvent, AsrRequest, Device, DiarizeEvent, DiarizeRequest, EngineError, MediaEvent, MediaRequest, ModelId, Notice, PcmSource, RawSegment, Tier } from '../engine/protocol'
import { MODEL_REGISTRY, TIER_DEFAULT_MODEL } from '../engine/model/registry'
import { isAsrEngineImplemented, isPhantomAsrRow } from '../engine/model/asr-adapter-support'
import { LARGE_DOWNLOAD_CONFIRM_BYTES } from '../engine/model/manager'
import { newJobId } from './ids'
import type { EditorApp } from '@state/history'
import type { TranslationEngine } from '../engine/translate/engine'
import { translateError } from '../engine/translate/engine'
import { createTranslationApplyService } from './services/translation-apply'
import type { RunStats, SessionRunOptions } from '../engine/translate/session'
import type { Project } from '../engine/model'

/**
 * FR-2.0.6 injectable fake-engine seam: the app-side adapter over the real
 * workers in production, a scripted double in tests
 * (`tests/unit/workbench/helpers/fake-engine.ts`).
 */
export interface EnginePort {
  postMedia(request: MediaRequest): void
  postAsr(request: AsrRequest): void
  postDiarize(request: DiarizeRequest): void
  onMediaEvent(listener: (event: MediaEvent) => void): () => void
  onAsrEvent(listener: (event: AsrEvent) => void): () => void
  /**
   * unit-114 (FR-114.3, #60 "worker boot failure → silent hang") EXTENDS,
   * optional: fired when a worker lane died at boot (module script error)
   * or a request is posted to a dead lane. The slice turns it into the
   * coded `WORKER_BOOT` failure surface (status bar + popover), codes only
   * (SECURITY-03). Absent on test doubles — the frozen fakes are unaffected.
   */
  onBootFailure?(listener: (source: string) => void): () => void
  /**
   * unit-09 (FR-09.1, #69) EXTENDS, optional: the third channel of the
   * per-channel fan-out — `diar:frames` and the diarize lane's coded
   * `job:error`/`model:*` reach the state layer ONLY through here (before
   * unit-09 the diarize worker had no listener wiring at all). Absent on the
   * frozen doubles — their runs never dispatch a diar lane.
   */
  onDiarizeEvent?(listener: (event: DiarizeEvent) => void): () => void
  /**
   * unit-09 (FR-09.4) EXTENDS, optional: true once the diarize lane resolved
   * to the null (ziptest scripted) worker — the slice then never awaits a
   * diar terminal event before ending a run (the frozen [108-ADJ] injection
   * flows stay byte-identical).
   */
  isDiarLaneQuiet?(): boolean
  dispose(): void
}

/** Offline-readiness source for the popover badges (Cache API in production, a Set in tests). */
export interface ModelCachePort {
  listCached(): Promise<ModelId[]>
  /**
   * FR-204.2 (unit-204 EXTENDS, optional): live presence of one row's
   * verified cache entries (presence-only — the load path re-hashes). The
   * offline fast-fail preflight consults it (async, before the worker is
   * ever posted to); absent, the preflight falls back to the hydrated
   * `modelOptions` offlineReady flag.
   */
  isOfflineReady?(id: ModelId): Promise<boolean>
}

/** Capability probe result as the UI consumes it (codes/strings only — never content, SECURITY-03). */
export interface CapabilitySnapshot {
  tier: Tier
  /** Blocked reasons (T4). Empty on a working tier. */
  reasons: string[]
}

export interface ModelOptionView {
  id: ModelId
  /** Human size label, e.g. '39 MB' (derived from registry `approxBytes`). */
  sizeLabel: string
  offlineReady: boolean
  /** BCP-47 primary tags this model supports ('*' = multilingual auto-detect). */
  languages: readonly string[]
}

export type JobKind = 'transcribe' | 'align'

/** unit-114 (FR-114.1, #60) additive phase machine — the status bar renders
 *  ONE truthful label from this, never an `Idle · transcribing` co-occurrence.
 *  Labels are the spec-pinned set; `code` carries the failure code only
 *  (SECURITY-03). */
export type JobPhase = 'idle' | 'downloading' | 'warming' | 'transcribing' | 'aligning' | 'completed' | 'failed'

export interface JobPhaseView {
  phase: JobPhase
  /** Monotonic per-phase display percent (0..100, pre-derived so the
   *  printed % and the `role=progressbar[aria-valuenow]` are one value). */
  percent: number
  code: string | null
}

export interface ActiveJob {
  kind: JobKind
  jobId: string
}

/** unit-09 (FR-09.4, #69) additive: the observable state of the diarize
 *  SUB-job riding a transcribe run. The UI derives human copy from `phase`
 *  and renders `code` only on the secondary coded detail line — codes and
 *  numbers, never content (SECURITY-03). */
export type DiarPhase = 'idle' | 'loading' | 'ready' | 'running' | 'assigned' | 'failed'

export interface DiarView {
  phase: DiarPhase
  code: string | null
}

/** unit-03 `model:confirm-required` gate (> 100 MB) surfaced to the popover. */
export interface PendingModelDownload {
  model: ModelId
  bytes: number
}

/** FR-302.1 (unit-302 EXTENDS, additive): per-language translation job state
 *  for the Languages section (`jobs.translation[lang]`). Codes/numbers only —
 *  never caption/translation text (SECURITY-03). */
export type TranslationStatus = 'idle' | 'downloading' | 'translating' | 'done' | 'partial' | 'cancelled' | 'failed'
export type TranslationAvailability = 'unknown' | 'ready' | 'download' | 'downloading' | 'unavailable'
export interface TranslationJobState {
  language: string
  status: TranslationStatus
  availability: TranslationAvailability
  progress: { done: number; total: number } | null
  error: EngineError | null
}

export interface JobsState {
  capability: CapabilitySnapshot | null
  /** US-2.0.3: chip tooltip copy source; UI maps `code` → copy (never the code alone as the whole tooltip). */
  tierNotice: Notice | null
  /**
   * Popover model list: derived by the store from the model registry rows
   * (unit-03) with `offlineReady` computed from `modelCache.listCached()`
   * (async — consumers render options as they arrive).
   */
  modelOptions: ModelOptionView[]
  running: ActiveJob | null
  progress: { processedSec: number; totalSec: number } | null
  /** Latest accumulated `job:segments` (sorted by start) — drives the streaming rows + status %. */
  segments: RawSegment[]
  error: EngineError | null
  notices: Notice[]
  /**
   * Extension beyond the frozen minimal shape (unit-102 may keep/extend it):
   * the unit-03 `model:confirm-required` gate the popover renders as the
   * download confirmation — codes/numbers only (SECURITY-03).
   */
  pendingConfirmDownload: PendingModelDownload | null
  /** FR-302.1: per-language translation job state, keyed by BCP-47 target. */
  translation: Record<string, TranslationJobState>
  /** FR-302.1: whether the built-in Translator is usable here — drives the
   *  Languages-section gating copy. Set by `refreshAvailability`. */
  translationSupport: 'unknown' | 'supported' | 'unsupported'
  /**
   * unit-114 (FR-114.1, #60) additive: the single truthful phase the status
   * bar renders (never an `Idle · transcribing` co-occurrence, never the
   * audio-clock % artifact — the slice derives a monotonic per-phase display
   * percent capped by the committed-segments frontier). Absent on frozen
   * hand-built fixtures → the status bar falls back to the legacy copy.
   */
  statusPhase?: JobPhaseView
  /**
   * unit-114 (FR-114.3) additive: the coded worker/boot failure
   * (`WORKER_BOOT`) surfaced by the EnginePort seam. Rendered codes-only;
   * cleared by the next `startTranscribe` retry.
   */
  bootError?: string | null
  /**
   * unit-08 (FR-08.3, #68) additive: the job kind that OWNED the current
   * `error` slot — an `align` failure keeps the raw `EngineErrorCode` out of
   * the status-bar user copy (the in-panel align chip owns the human copy +
   * the secondary coded detail, US-08.1). `null` (frozen hand-built
   * fixtures, no-running-job/late errors, transcribe failures) keeps the
   * frozen unit-108 `job-error` rendering byte-identical.
   */
  errorKind?: JobKind | null
  /**
   * unit-09 (FR-09.4, #69) additive: the diarize SUB-job's state for the last
   * run dispatched with `diarize: true` (the in-panel chip renders human copy
   * from `phase` + the code on its secondary line). Absent (frozen fixtures
   * and non-diarize runs) → no chip, no status copy.
   */
  diar?: DiarView
  /**
   * unit-120 (FR-120.3, #50-B — adversary F-1/F-2/F-3) additive: the STICKY
   * per-project zero-speech completion signal — the id of the project whose
   * replace-mode run completed with 0 streamed segments (the transcript
   * pane's "No speech detected" state). Separate state from the transient
   * `statusPhase` primitive: it outlives the unit-114 completed→idle dwell
   * (F-1 — never a blank pane), is stamped ONLY for replace-kind completions
   * (F-2 — an align run never sets it) and never crosses a project switch
   * (F-3 — the pane feeds the identity via `setActiveProjectId`). Absent
   * (frozen hand-built fixtures) → the empty state never renders.
   */
  noSpeechProjectId?: string | null
}

export interface StartTranscribeOptions {
  language: string | null
  modelId: ModelId
  diarize: boolean
  /** US-2.0.4: 'replace' overwrites the source track; 'align' keeps imported captions. */
  mode: 'replace' | 'align'
}

export interface JobsStore {
  getState(): JobsState
  subscribe(listener: () => void): () => void
  /**
   * FR-108.1 EXTENDS (additive — the frozen unit-101 members are untouched):
   * a raw engine-event tap fired BEFORE the slice folds the event, so
   * state-layer bridges (the stream-commit service) correlate against the
   * same pre-event `running` the slice itself filters on. Protocol objects
   * verbatim — never logged, never content-derived (SECURITY-03).
   */
  onEngineEvent(listener: (event: MediaEvent | AsrEvent) => void): () => void
  /**
   * unit-09 (FR-09.1/FR-09.2, #69) EXTENDS, optional: raw diarize-lane event
   * tap (mirrors onEngineEvent — protocol objects verbatim, never content,
   * SECURITY-03). The transcribe-commit service consumes `diar:frames` here.
   */
  onDiarizeEvent?(listener: (event: DiarizeEvent) => void): () => void
  /**
   * unit-09 (CC-09.2): the commit service reports the frames were APPLIED to
   * the project (per-word speakers + auto-beta badge). No-op outside an armed
   * diar lane.
   */
  setDiarAssigned?(): void
  /**
   * unit-09 (CC-09.4): the commit service reports a DEGENERATE diar result
   * (no speech / a single cluster — protocol-silent worker cases) so the
   * failure surfaces instead of a silent all-Speaker-1 success. Codes only.
   */
  setDiarFailure?(code: string): void
  /**
   * unit-120 (FR-120.3) EXTENDS, optional: the transcript pane feeds the
   * project it renders — the jobs store is app-global, so the sticky
   * zero-speech signal is stamped with this identity at a replace completion
   * and DROPPED when the identity moves (F-3: a project switch must never
   * carry the previous project's completion). Idempotent; frozen doubles
   * that predate it simply never feed an identity (no signal, no state).
   */
  setActiveProjectId?(projectId: string | null): void
  setCapability(capability: CapabilitySnapshot): void
  setTierNotice(notice: Notice | null): void
  startTranscribe(options: StartTranscribeOptions): void
  cancel(): void
  /** User accepted the `model:confirm-required` gate → post `confirmDownload` (unit-03). */
  confirmModelDownload(model: ModelId): void
  /** FR-302.1: start/continue a machine translation run for one language (creates the machine track). Resolves with the run stats; rejects with the coded EngineError (SECURITY-03). */
  runTranslation(project: Project, language: string, options?: RunTranslationOptions): Promise<RunStats>
  /** FR-302.1: cancel an in-flight run ≤ 500 ms (completed entries kept). */
  cancelTranslation(language: string): void
  /** FR-302.1: hydrate the picker availability badges (a background probe — never downloads). */
  refreshAvailability(source: string, languages: readonly string[]): Promise<void>
}

export interface RunTranslationOptions {
  /** 'stale' re-translates stale entries (US-302.2); default only missing/failed. */
  mode?: 'missing' | 'stale'
  /** Transcript viewport — visible-first ordering (US-302.1). */
  visibleIds?: ReadonlySet<string>
}

/** Registry default for a tier (unit-02 CC-02.11 spike recommendation); T4/unknown → the T1 row. */
// unit-114 (FR-114.3 / FR-114.5, #50-C broken shell): the PWA layer marks
// when the app's installed service worker goes REDUNDANT without ever
// controlling (failed precache install — the stale/chunk-poisoned shell).
// Chromium deletes such a registration outright, so the only page-visible
// signal is workbox-window's `redundant` event; `startTranscribe` consults
// this flag to surface a coded WORKER_BOOT instead of an inert-silent Start.
let serviceWorkerInstallBroken = false

/** Mark the installed SW as definitively broken (failed install). Called by
 *  the PWA layer's workbox-window `redundant` listener when no worker ever
 *  controlled. Idempotent. */
export function markServiceWorkerInstallBroken(): void {
  serviceWorkerInstallBroken = true
}

/** True once a failed install was observed this document (fresh per reload). */
export function isServiceWorkerInstallBroken(): boolean {
  return serviceWorkerInstallBroken
}

// The PWA boot (PROD build) registers the SW; without that expectation the
// Start-time `ready` probe below is a no-op (dev has no SW by contract).
let serviceWorkerRegistrationExpected = false

/** Called once by the PWA layer when the production SW registration ran. */
export function expectServiceWorkerRegistration(): void {
  serviceWorkerRegistrationExpected = true
}

export function defaultModelForTier(tier: Tier | null | undefined): ModelId {
  return TIER_DEFAULT_MODEL[tier === 'T1' || tier === 'T2' || tier === 'T3' ? tier : 'T1']
}

/**
 * unit-08 (FR-08.2 route (a), #68): the align run's model resolution — the
 * SAME worker-compatible chain the working Transcribe popover Start path uses
 * (`TranscribePopover.resolveModel`: offline-ready row → first offered row →
 * tier default), filtered to rows the ASR worker can actually load. The
 * worker builds ONLY the transformers.js/whisper pipeline for every id
 * (`asr.worker handleLoadModel` — asr-adapter-support.ts is the loadability
 * truth), so a non-whisper tier default (T2 sherpa / T3 cactus) would throw
 * `model_load_failed` and apply nothing: the #68 defect. NEVER a row the
 * worker cannot load; when every candidate is phantom, the worker-compatible
 * registry row answers (work-or-be-unavailable — the honest load-failure leg
 * fires only for a genuinely unloadable resolution, CC-08.3/CC-08.4).
 * `preferredModelId` (the remembered transcribe pref) participates only if
 * the registry proves it worker-loadable — prefs have zero production
 * callers today (`settings.setTranscribePrefs`), so the cache/options legs
 * normally decide.
 */
export function resolveAlignModel(options: readonly ModelOptionView[], tier: Tier | null | undefined, preferredModelId?: ModelId | null): ModelId {
  if (preferredModelId !== undefined && preferredModelId !== null) {
    const preferred = MODEL_REGISTRY[preferredModelId]
    if (preferred !== undefined && isAsrEngineImplemented(preferred.engine)) return preferredModelId
  }
  const loadable = options.filter((option) => !isPhantomAsrRow(option.id, option.sizeLabel))
  const ready = loadable.find((option) => option.offlineReady)
  if (ready !== undefined) return ready.id
  const offered = loadable[0]
  if (offered !== undefined) return offered.id
  const tierDefault = defaultModelForTier(tier)
  const tierSpec = MODEL_REGISTRY[tierDefault]
  if (tierSpec !== undefined && isAsrEngineImplemented(tierSpec.engine)) return tierDefault
  for (const spec of Object.values(MODEL_REGISTRY)) {
    if (isAsrEngineImplemented(spec.engine)) return spec.id
  }
  return tierDefault
}

const INITIAL_STATE: JobsState = {
  capability: null,
  tierNotice: null,
  modelOptions: [],
  running: null,
  progress: null,
  segments: [],
  error: null,
  notices: [],
  pendingConfirmDownload: null,
  translation: {},
  translationSupport: 'unknown',
  statusPhase: { phase: 'idle', percent: 0, code: null },
  bootError: null,
  errorKind: null,
  noSpeechProjectId: null,
}

// unit-114 (FR-114.1): the announced `completed` terminal state is sticky —
// it reverts to the legacy idle copy only after a bounded dwell so late
// samplers still see the announcement (#60: completion was never announced;
// the frozen e2e completion pins poll the legacy `no model` copy up to
// 300 s, so the dwell stays far inside both envelopes: ≥ the L5 settle
// window ≈ 11 s, ≪ the frozen 300 s poll).
const COMPLETED_TO_IDLE_MS = 20_000

// unit-114 (FR-114.1 cache truth, #60 vs #71): bounded re-query offsets
// after a completed download (`job:done` / `model:ready`) so the status bar
// consumes unit-206's single-source cache state without polling forever.
const CACHE_REQUERY_DELAYS_MS: readonly number[] = [0, 300, 1_200]

function sizeLabel(approxBytes: number): string {
  if (approxBytes >= 1_000_000_000) return `${(approxBytes / 1_000_000_000).toFixed(1)} GB`
  if (approxBytes >= 1_000_000) return `${Math.round(approxBytes / 1_000_000)} MB`
  return `${approxBytes} B`
}

// FR-108.2 (unit-108): the real stream. With the composition root's
// `mediaSource` dep wired, startTranscribe posts `transcribe` with a
// MessagePort stream source and follows (after the blob resolves) with a
// `decode` request carrying the tee ports — the media worker's decode tee
// (protocol.ts) delivers 16 kHz PcmChunks to the ASR (and diarize) workers.
// WITHOUT the dep (every frozen jsdom/node suite, the ziptest harness) the
// frozen contract's empty transfer buffer is posted byte-identically.
function placeholderPcm(): PcmSource {
  return { kind: 'transfer', buffer: new ArrayBuffer(0) }
}

function sortByStart(segments: RawSegment[]): RawSegment[] {
  return [...segments].sort((a, b) => a.start - b.start)
}

/**
 * Subscribes to the engine at creation: `job:progress`/`job:done`/`job:error`
 * /`notice`/`job:segments` update state per protocol.ts. `startTranscribe`
 * posts `loadModel` ({device: tier==='T1' ? 'webgpu' : 'wasm'}) then
 * `transcribe` (sampleRate 16000, language as given) and — when `diarize` —
 * one `diarize` request with the SAME jobId.
 */
export function createJobsStore(deps: {
  engine: EnginePort
  modelCache: ModelCachePort
  mediaSource?: () => Promise<File>
  warmModelCache?: (modelId: string) => void
  /**
   * unit-09 (FR-09.3, #69): fire-and-forget offline warming of the two diar
   * registry rows through the SAME main-thread verified-cache flow as the ASR
   * warm (fetch + sha256 verify + all-or-nothing put). Invoked at dispatch of
   * a `diarize: true` run; absent on test harnesses (the worker still loads
   * its own rows — the warm only makes them offline-ready).
   */
  warmDiarModels?: () => void
  translation?: { editorApp: EditorApp; engine: TranslationEngine }
  /**
   * unit-304 (FR-304.1, #51): the job-output seam `project.language` rides —
   * the SAME `EditorApp` the transcribe-commit/translation services use.
   * `applyWithoutHistory` only (M6/#66 ruling: job artifacts never enter the
   * undo chain), never a command. Absent (frozen harnesses without an editor
   * app), the language plumbing is inert. Defaults to `translation.editorApp`.
   */
  editorApp?: EditorApp
}): JobsStore {
  const store = createStore<JobsState>()(immer(() => structuredClone(INITIAL_STATE)))

  // The one editor-app the language plumbing writes through (the top-level
  // dep wins; the translation wiring shares the same instance in production).
  const editorApp = deps.editorApp ?? deps.translation?.editorApp ?? null

  /** Record `project.language` as JOB OUTPUT (the transcribe-commit seam —
   *  no history step, no undo surprise; M6/#66 ruling). */
  function recordProjectLanguage(language: string): void {
    if (editorApp === null) return
    editorApp.applyWithoutHistory((draft) => {
      if (draft.project !== null) draft.project.language = language
    })
  }

  // FR-302.1: one apply service (unit-301) + a per-language cancel registry.
  // The apply service adds the machine track and folds session batches as JOB
  // OUTPUT (applyWithoutHistory) — entries are never undo steps. The engine is
  // phase-wrapped so the `ensurePair`/`translate` seams drive the status badge
  // (downloading vs translating) at the moment each actually runs.
  const translationService = deps.translation === undefined ? null : createTranslationApplyService({ ...deps.translation, engine: phaseEngine(deps.translation.engine, setTranslationPhase) })
  const translationControllers = new Map<string, AbortController>()

  function setTranslationPhase(language: string, status: TranslationStatus): void {
    store.setState((state) => {
      const slot = state.translation[language]
      if (slot !== undefined) slot.status = status
    })
  }

  // jobId of the most recent startTranscribe, sticky across done/cancel. The
  // streaming/error correlation below filters by it once the store has ever
  // started a job; before the first start the slice folds events verbatim
  // (frozen L1 `job:segments accumulate` + L2 streaming pins).
  let lastStartedJobId: string | null = null

  // unit-304 (CC-304.2): jobId of the last start dispatched in AUTO-DETECT
  // (no explicit language). A `job:done` stores `stats.language` as job
  // output only when the jobId-correlation AND this Auto-detect tag both
  // match — foreign/superseded jobIds never store (the existing done-filter
  // doctrine), and an explicit selection is never overwritten by detection.
  let autoDetectJobId: string | null = null

  // unit-120 (FR-120.3, #50-B — adversary F-1/F-2/F-3): the identity feed
  // and dispatch-kind bookkeeping for the STICKY per-project zero-speech
  // signal (`noSpeechProjectId`). The transcript pane feeds the project it
  // renders via `setActiveProjectId` (the jobs store is app-global — the
  // completion fact must never cross a project switch, F-3); `lastStartedKind`
  // gates the done/finalize stamps so an align run never sets the signal
  // (F-2). The signal is separate state from the transient `statusPhase`,
  // so it outlives the completed→idle dwell (F-1).
  let activeProjectId: string | null = null
  let lastStartedKind: JobKind | null = null

  /**
   * Review r1 (finding 3): models whose > 100 MB `model:confirm-required`
   * gate the USER accepted this page session (via `confirmModelDownload`).
   * This is the main-thread record of that acceptance only — the worker's
   * `preConfirmed` set (src/workers/asr.worker.ts) stays the SINGLE gate
   * owner for the load path; the FR-204.2 warm consults this so it never
   * fetches gated bytes ahead of an acceptance.
   */
  const confirmedDownloads = new Set<ModelId>()

  /** Warm deferred at dispatch because the confirm gate had not resolved
   *  yet (uncached > 100 MB, no acceptance on record); released by the user's
   *  own `confirmModelDownload`, or by the gate owner's completed load
   *  (`model:ready` — the load path already moved the bytes through the
   *  develop streaming profile, so the warm only MATERIALIZES the verified
   *  cache — "used once → offline-ready", never pre-empts the gate). */
  const deferredWarms = new Set<ModelId>()

  /** FR-204.2 warm disposition (review r1, finding 3): a run warms the ONE
   *  verified cache only when (a) the row is NOT already offline-ready —
   *  `ensureOffline` fetches+re-verifies the FULL row every call, so an
   *  ungated warm re-downloaded every cached model on every run — and
   *  (b) the row is small, or carries an acceptance / completed gate-owner
   *  load. Uncached + > 100 MB + unconfirmed → DEFER (zero warm bytes before
   *  `model:confirm-required` resolves — unit-03 on the transcribe path). */
  async function warmDisposition(modelId: ModelId): Promise<'warm' | 'cached' | 'defer'> {
    if (deps.warmModelCache === undefined) return 'cached'
    const spec = MODEL_REGISTRY[modelId]
    if (spec === undefined) return 'cached'
    try {
      if ((await deps.modelCache.isOfflineReady?.(modelId)) === true) return 'cached'
    } catch {
      // Presence unknown — the confirm-cost gate below still holds.
    }
    return spec.approxBytes <= LARGE_DOWNLOAD_CONFIRM_BYTES || confirmedDownloads.has(modelId) ? 'warm' : 'defer'
  }

  /** Release a warm deferred for `modelId`. Triggered only by an authorized
   *  gate resolution — the user's `confirmModelDownload`, or the gate owner's
   *  completed load (`model:ready`) — so the confirm threshold is NOT
   *  re-imposed here; only the presence short-circuit still applies (a
   *  row that became offline-ready in the meantime never re-fetches). */
  function releaseDeferredWarm(modelId: ModelId): void {
    if (!deferredWarms.delete(modelId)) return
    if (deps.warmModelCache === undefined || MODEL_REGISTRY[modelId] === undefined) return
    void (async () => {
      try {
        if ((await deps.modelCache.isOfflineReady?.(modelId)) === true) return
      } catch {
        // Presence unknown — the gate already resolved; warm.
      }
      deps.warmModelCache?.(modelId)
    })()
  }

  // FR-108.2: the decode job riding each transcribe job (media-worker tee).
  // Tracked so cancel/displacement stops the decode alongside the ASR job.
  const decodeJobIdByJobId = new Map<string, string>()

  /**
   * FR-108.2: open the stream tee for a job: one MessageChannel for the ASR
   * consumer and (when diarize) a second for the diarize consumer; port1s go
   * to the media worker's `decode` tee (own decode jobId — its progress/done
   * never correlates with the running ASR job), port2s ride the worker
   * requests. The `transcribe` post happens immediately (the worker buffers
   * chunks until decode delivers them); `decode` follows the blob resolution.
   * Returns the stream sources to post, or null without the mediaSource dep
   * (frozen placeholder path).
   */
  function openPcmStream(jobId: string, diarize: boolean): { asr: PcmSource; diarizePcm: PcmSource } | null {
    if (deps.mediaSource === undefined) return null
    const asrChannel = new MessageChannel()
    const ports: MessagePort[] = [asrChannel.port1]
    let diarizePcm: PcmSource = placeholderPcm()
    if (diarize) {
      const diarizeChannel = new MessageChannel()
      ports.push(diarizeChannel.port1)
      diarizePcm = { kind: 'stream', port: diarizeChannel.port2 }
    }
    const decodeJobId = newJobId()
    decodeJobIdByJobId.set(jobId, decodeJobId)
    void deps
      .mediaSource()
      .then((file) => {
        deps.engine.postMedia({ t: 'decode', jobId: decodeJobId, file, ports })
      })
      .catch(() => {
        // No preview blob (relink pending): the stream simply never delivers —
        // the job stays cancellable, nothing logs (SECURITY-03).
      })
    return { asr: { kind: 'stream', port: asrChannel.port2 }, diarizePcm }
  }

  function cancelDecodeFor(jobId: string): void {
    const decodeJobId = decodeJobIdByJobId.get(jobId)
    if (decodeJobId === undefined) return
    decodeJobIdByJobId.delete(jobId)
    deps.engine.postMedia({ t: 'cancel', jobId: decodeJobId })
  }

  // FR-108.1: raw-event taps (the stream-commit bridge) — notified BEFORE the
  // fold so they correlate on the same pre-event `running` the slice uses.
  const engineTaps: ((event: MediaEvent | AsrEvent) => void)[] = []

  // ── unit-09 (FR-09.1/FR-09.4, #69) the diarize SUB-job ─────────────────
  // The diarize lane is a THIRD worker channel whose replies used to be
  // dropped on the floor (#69's silent all-Speaker-1). The slice now folds
  // its coded failures, holds the run's terminal `running = null` until the
  // lane is done (never a completed status while the diar lane is still
  // speaking), and re-posts a diarize that raced the model load (the
  // back-to-back {loadModels} → {diarize} posts land in one worker turn, so
  // worker-core's sessions-null branch can answer MODEL_UNLOADED before the
  // load completes — worker-core.ts:143-148; a single honest re-post after
  // the load's model:ready pair follows, exactly the harness self-post
  // pattern, e2e/diarization/fixtures/harness.ts:146).
  let diarJobId: string | null = null
  let diarReadyCount = 0
  let diarRetryArmed = false
  let diarRetryUsed = false
  let diarTransientError = false
  let diarAwaitingFinalize = false
  let retryDecodeJobId: string | null = null
  const diarTaps: ((event: DiarizeEvent) => void)[] = []

  /** A diar terminal is AWAITED only for a live (non-null, listener-capable)
   *  lane — ziptest's scripted runs end on the ASR terminal exactly as before. */
  function diarLaneLive(): boolean {
    return deps.engine.onDiarizeEvent !== undefined && deps.engine.isDiarLaneQuiet?.() !== true
  }

  function setDiar(phase: DiarPhase, code: string | null): void {
    store.setState((state) => {
      state.diar = { phase, code }
    })
  }

  /** Release the hold: the run's announced completed terminal (idempotent —
   *  only the ASR-done that took the hold finalizes). A diar failure that
   *  already painted `failed` keeps that phase — never a completed lie. */
  function finalizeHeldRun(): void {
    if (!diarAwaitingFinalize) return
    diarAwaitingFinalize = false
    const jobId = lastStartedJobId
    store.setState((state) => {
      if (jobId !== null && state.running?.jobId === jobId) state.running = null
    })
    if (phaseLabel === 'failed') return
    setPhase('completed', 100)
    // unit-120 (FR-120.3): the held run's terminal stamps the sticky
    // zero-speech signal exactly like the un-held done path below — the
    // kind gate rides `lastStartedKind` (the held job's own dispatch kind).
    stampNoSpeechCompletion(lastStartedKind)
    completedTimer = setTimeout(() => {
      completedTimer = undefined
      setPhase('idle', 0)
    }, COMPLETED_TO_IDLE_MS)
    scheduleCacheRequery()
  }

  /** The ONE diar-failure surface (FR-09.4): coded error + chip phase, and
   *  the held run is released (a failed diar never hangs the terminal). */
  function surfaceDiarFailure(error: EngineError): void {
    diarJobId = null
    diarRetryArmed = false
    diarTransientError = false
    store.setState((state) => {
      state.error = error
      state.errorKind = state.running?.kind ?? null
    })
    setPhase('failed', 0, error.code)
    setDiar('failed', error.code)
    finalizeHeldRun()
  }

  /** Re-post the diarize that raced the load, on a FRESH decode tee (the
   *  first stream is already drained into the failed attempt). The original
   *  ASR decode is left running (cancel would kill the ASR feed); the retry
   *  decode is tracked so cancel/next-start stops it. Without a mediaSource
   *  the frozen placeholder transfer rides again. */
  function retryDiarize(): void {
    const jobId = lastStartedJobId
    if (jobId === null) return
    diarTransientError = false
    if (store.getState().running !== null && phaseLabel === 'failed') setPhase('transcribing', 0)
    setDiar('running', null)
    let pcm: PcmSource = placeholderPcm()
    if (deps.mediaSource !== undefined) {
      const channel = new MessageChannel()
      const decodeJobId = newJobId()
      retryDecodeJobId = decodeJobId
      const port = channel.port2
      void deps
        .mediaSource()
        .then((file) => {
          deps.engine.postMedia({ t: 'decode', jobId: decodeJobId, file, ports: [channel.port1] })
        })
        .catch(() => {
          // No blob — the stream simply never delivers (same doctrine as openPcmStream).
        })
      pcm = { kind: 'stream', port }
    }
    deps.engine.postDiarize({ t: 'diarize', jobId, pcm, sampleRate: 16000 })
  }

  const handleDiarizeEvent = (event: DiarizeEvent): void => {
    for (const tap of [...diarTaps]) tap(event)
    // job-scoped correlation matches the ASR fold: a foreign jobId (orphaned
    // lane reply) never touches the state. model:* events carry no jobId and
    // belong to the armed diar load only.
    if ('jobId' in event && event.jobId !== undefined && lastStartedJobId !== null && event.jobId !== lastStartedJobId) return
    switch (event.t) {
      case 'model:ready': {
        if (diarJobId === null) return
        diarReadyCount += 1
        if (diarRetryArmed && diarReadyCount >= 2) {
          diarRetryArmed = false
          retryDiarize()
        } else if (!diarRetryUsed) {
          setDiar('ready', null)
        }
        return
      }
      case 'model:error': {
        if (diarJobId === null) return
        surfaceDiarFailure(event.error)
        return
      }
      case 'job:error': {
        if (diarJobId === null) return
        if (event.error.code === 'MODEL_UNLOADED' && !diarRetryUsed && diarReadyCount < 2) {
          // The dispatch race (see the block comment): keep the coded error
          // observable (never silent), wait for the load, re-post once.
          diarRetryUsed = true
          diarRetryArmed = true
          diarTransientError = true
          store.setState((state) => {
            state.error = event.error
            state.errorKind = state.running?.kind ?? null
          })
          setPhase('failed', 0, event.error.code)
          setDiar('loading', null)
          return
        }
        surfaceDiarFailure(event.error)
        return
      }
      case 'diar:frames': {
        if (diarJobId === null) return
        setDiar('running', null)
        return
      }
      case 'job:done': {
        if (diarJobId === null) return
        diarJobId = null
        diarRetryArmed = false
        finalizeHeldRun()
        return
      }
      default:
        // job:progress / notice / model:progress / model:confirm-required —
        // the ASR lane owns the status phase; the diar lane stays silent here.
        return
    }
  }

  /** Clear the diar SUB-job lifecycle for a new dispatch / cancel. */
  function resetDiarLifecycle(): void {
    diarJobId = null
    diarReadyCount = 0
    diarRetryArmed = false
    diarRetryUsed = false
    diarTransientError = false
    diarAwaitingFinalize = false
    if (retryDecodeJobId !== null) {
      deps.engine.postMedia({ t: 'cancel', jobId: retryDecodeJobId })
      retryDecodeJobId = null
    }
  }

  // ── unit-114 (FR-114.1, #60) phase machine ─────────────────────────────
  // One truthful label + one display percent, derived HERE so the printed %
  // and the status bar's `role=progressbar[aria-valuenow]` are the same
  // value (FR-114.1 status/aria alignment). The raw worker % (an audio-clock
  // artifact on the real lane — #60's "98 % with 1/20 rows") is clamped
  // monotonic per phase and additionally capped by the committed-segments
  // frontier: with segments on screen the % never claims more of the audio
  // than has actually streamed into rows.
  let phaseLabel: JobPhase = 'idle'
  let phaseCeiling = 0
  let maxTotalSec = 0
  let completedTimer: ReturnType<typeof setTimeout> | undefined
  const cacheRequeryTimers: ReturnType<typeof setTimeout>[] = []

  function clearCompletedTimer(): void {
    if (completedTimer !== undefined) {
      clearTimeout(completedTimer)
      completedTimer = undefined
    }
  }

  function setPhase(phase: JobPhase, percent: number, code: string | null = null): void {
    clearCompletedTimer()
    let next = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0))
    if (phase === phaseLabel) next = Math.max(phaseCeiling, next)
    else phaseCeiling = 0
    phaseLabel = phase
    phaseCeiling = next
    const view: JobPhaseView = { phase, percent: Math.round(next), code }
    store.setState((state) => {
      state.statusPhase = view
    })
  }

  /**
   * unit-120 (FR-120.3, #50-B — adversary F-1/F-2/F-3): stamp the STICKY
   * per-project zero-speech signal. Set ONLY when ALL hold: the terminal
   * run was replace-kind (`transcribe` — F-2: an align completion never
   * sets it, even if a future caller bypasses the UI gates), zero segments
   * streamed, and the pane's project identity is known (the
   * `setActiveProjectId` feed). The signal is separate state from the
   * transient `statusPhase` primitive, so it SURVIVES the unit-114
   * completed→idle dwell (F-1 — never a blank pane) until the next dispatch
   * or a project switch clears it (F-3). SECURITY-03: an id and a boolean
   * fact — never content.
   */
  function stampNoSpeechCompletion(kind: JobKind | null): void {
    if (kind === null || kind === 'align') return
    if (activeProjectId === null) return
    if (store.getState().segments.length > 0) return
    const projectId = activeProjectId
    store.setState((state) => {
      state.noSpeechProjectId = projectId
    })
  }

  /** Re-query the single-source model cache (unit-206) after a completed
   *  download — bounded, code-only (SECURITY-03). */
  function refreshCacheTruth(): void {
    void deps.modelCache
      .listCached()
      .then((cached) => {
        const cachedSet = new Set(cached)
        const options: ModelOptionView[] = Object.values(MODEL_REGISTRY).map((spec) => ({
          id: spec.id,
          sizeLabel: sizeLabel(spec.approxBytes),
          offlineReady: cachedSet.has(spec.id),
          languages: spec.languages,
        }))
        store.setState((state) => {
          // Immer's draft widens `readonly string[]` to mutable; the view
          // object is freshly built per hydration, so the widening is inert.
          state.modelOptions = options as typeof state.modelOptions
        })
      })
      .catch(() => {
        // Cache unreadable — keep the last hydrated truth.
      })
  }

  function scheduleCacheRequery(): void {
    for (const delay of CACHE_REQUERY_DELAYS_MS) {
      cacheRequeryTimers.push(setTimeout(refreshCacheTruth, delay))
    }
  }

  /** unit-114 (FR-114.1): display percent for one `job:progress` event —
   *  the raw ratio, capped at the committed-segments frontier. */
  function progressPercent(processedSec: number, totalSec: number): number {
    if (totalSec > 0) maxTotalSec = Math.max(maxTotalSec, totalSec)
    let percent = totalSec > 0 ? (processedSec / totalSec) * 100 : 0
    const segments = store.getState().segments
    if (segments.length > 0 && maxTotalSec > 0) {
      let frontier = 0
      for (const segment of segments) frontier = Math.max(frontier, segment.end)
      percent = Math.min(percent, (frontier / maxTotalSec) * 100)
    }
    return percent
  }

  const handleEvent = (event: MediaEvent | AsrEvent): void => {
    for (const tap of [...engineTaps]) tap(event)
    switch (event.t) {
      case 'job:progress': {
        // MAJOR-1 (review R2): correlate by the running jobId exactly as
        // job:segments (:198), job:error and job:done do — a stale or late
        // progress event from an orphaned/finished job must never overwrite
        // the displayed %. Before the store ever started a job there is no
        // correlation target to filter against (frozen pre-start progress
        // pins fold verbatim — same never-started exception as segments).
        const correlated = lastStartedJobId === null || store.getState().running?.jobId === event.jobId
        store.setState((state) => {
          if (lastStartedJobId !== null && state.running?.jobId !== event.jobId) return
          state.progress = { processedSec: event.processedSec, totalSec: event.totalSec }
        })
        if (correlated && store.getState().running !== null) {
          // unit-114 (FR-114.1): the phase follows the RUNNING job's kind —
          // a progress event never flips a completed/failed terminal state
          // (running is null there, so it is dropped above: sticky terminal).
          setPhase(store.getState().running?.kind === 'align' ? 'aligning' : 'transcribing', progressPercent(event.processedSec, event.totalSec))
        }
        return
      }
      case 'job:done': {
        // unit-304 (CC-304.2): an Auto-detect run's reported language rides
        // in as JOB OUTPUT. Correlation is EXACTLY the running-jobId filter
        // the handler already applies — a foreign jobId (stale worker flush)
        // or a superseded job's late done matches neither `running` nor the
        // Auto-detect tag and stores nothing; `stats.language` absent stores
        // nothing (the engine never spoke). An explicit-start job is not
        // Auto-detect-tagged, so its differing detection never overwrites.
        const detected = store.getState().running?.jobId === event.jobId && autoDetectJobId === event.jobId ? (event.stats?.language ?? null) : null
        const completed = store.getState().running?.jobId === event.jobId
        // unit-120 (FR-120.3): the kind THIS terminal belongs to — the
        // sticky zero-speech stamp gates on it (an align completion never
        // stamps, F-2).
        const completedKind = store.getState().running?.kind ?? null
        // unit-09 (FR-09.2/FR-09.5): on a LIVE diar lane the run's terminal
        // is the diarize sub-job's terminal too — `running` stays set (the
        // Start affordance never frees while the lane still works) until the
        // lane's done/error releases the hold (finalizeHeldRun). Quiet/absent
        // lanes (ziptest, non-diarize runs) end exactly as before.
        const holdForDiar = completed && diarJobId !== null
        if (!holdForDiar) {
          store.setState((state) => {
            if (state.running?.jobId === event.jobId) state.running = null
          })
        }
        if (detected !== null) recordProjectLanguage(detected)
        if (holdForDiar) {
          diarAwaitingFinalize = true
          return
        }
        if (completed) {
          // unit-114 (FR-114.1): completion is an ANNOUNCED sticky terminal
          // state (never a silent fall back to the idle copy); the timed
          // revert to the legacy idle copy happens only after the dwell, and
          // the cache truth re-query consumes the completed download
          // (unit-206 single source — #60's `no model · cache empty` lie).
          setPhase('completed', 100)
          // unit-120 (FR-120.3): the sticky per-project zero-speech stamp —
          // replace-kind + 0 segments + a known pane identity (F-1/F-2/F-3).
          stampNoSpeechCompletion(completedKind)
          completedTimer = setTimeout(() => {
            completedTimer = undefined
            setPhase('idle', 0)
          }, COMPLETED_TO_IDLE_MS)
          scheduleCacheRequery()
        }
        return
      }
      case 'job:error': {
        const runningBefore = store.getState().running
        const applies = runningBefore === null || runningBefore.jobId === event.jobId
        store.setState((state) => {
          // SM.3 (adversary adjudication): only the running job may own the
          // error slot — a stale job:error from an orphaned job is ignored
          // exactly like job:done/job:error already filters by jobId. With no job
          // running the error still records (contract: job:error updates
          // state — the late error-after-done pin, SM.5).
          if (state.running !== null && state.running.jobId !== event.jobId) return
          state.error = event.error
          // unit-08 (FR-08.3): the error slot remembers WHO failed — an align
          // failure surfaces through the in-panel chip (human copy primary,
          // code secondary), never as a raw status-bar code token.
          state.errorKind = state.running?.kind ?? null
          if (state.running?.jobId === event.jobId) state.running = null
        })
        if (applies) setPhase('failed', 0, event.error.code)
        return
      }
      case 'notice':
        store.setState((state) => {
          state.notices.push(event.notice)
        })
        return
      case 'job:segments':
        store.setState((state) => {
          // SM.1/SM.2 (adversary adjudication): correlate by jobId exactly as
          // job:done/job:error do — a foreign jobId (stale worker flush) or a
          // late flush of a replaced/cancelled job must never contaminate the
          // streaming rows. Before the store ever started a job there is no
          // correlation target to filter against (frozen accumulate/streaming
          // pins fold verbatim).
          if (lastStartedJobId !== null && state.running?.jobId !== event.jobId) return
          state.segments = sortByStart([...state.segments, ...event.segments])
        })
        return
      case 'model:confirm-required':
        // unit-03 > 100 MB gate — the popover renders the confirmation
        // (FR-2.0.2: never a disabled Start for an uncached model).
        store.setState((state) => {
          state.pendingConfirmDownload = { model: event.model, bytes: event.bytes }
        })
        return
      case 'model:progress': {
        // unit-114 (FR-114.1): the job's own model load moves the label —
        // download bytes → `downloading`, warm-up → `warming`. Honored only
        // once a job has been dispatched (a panel download on an idle app
        // is the panel's own surface, never a job lie) and never over a
        // terminal state.
        if (lastStartedJobId === null) return
        if (phaseLabel === 'completed' || phaseLabel === 'failed') return
        const percent = event.total !== undefined && event.total > 0 ? (event.received / event.total) * 100 : phaseCeiling
        setPhase(event.phase === 'download' ? 'downloading' : 'warming', percent)
        return
      }
      case 'model:ready':
        // #134 (option 2): the gate-owner load COMPLETED — the armed
        // confirmation's question ("this model is not cached — download?") is
        // ANSWERED for this model. Owner repro 2026-12-13: with a serving
        // same-origin mirror the dialog stayed on screen for the whole run
        // because nothing but start/cancel ever cleared it. Clear on ready
        // only (a `model:error` retry is still owed the confirm), and only
        // for the ARMED model — a foreign load completing answers nothing.
        store.setState((state) => {
          if (state.pendingConfirmDownload?.model === event.model) state.pendingConfirmDownload = null
        })
        // Review r1 (finding 3): the gate-owner load for this model COMPLETED
        // (the worker already moved the bytes on develop's streaming profile)
        // — a warm deferred at dispatch materializes the verified cache now
        // ("used once → offline-ready"). model:* events otherwise stay owned
        // by the popover/intake slices (default case).
        releaseDeferredWarm(event.model)
        if (store.getState().running !== null && phaseLabel !== 'completed' && phaseLabel !== 'failed') {
          // unit-114 (FR-114.1): bytes landed, warm-up done — the first
          // `job:progress` flips the label to transcribing.
          setPhase('warming', 100)
        }
        // unit-114 (cache truth): the verified cache changed — bounded re-query.
        scheduleCacheRequery()
        return
      default:
        // media:probed / peaks:chunk / decode:support / vad:segments /
        // model:* are consumed by the intake seam and the popover (unit-102
        // owns their slices) — the jobs slice ignores them here.
        return
    }
  }

  deps.engine.onMediaEvent(handleEvent)
  deps.engine.onAsrEvent(handleEvent)
  // unit-09 (FR-09.1, #69): the third channel. Absent on frozen doubles →
  // no diar lane exists on those harnesses, nothing to fold.
  deps.engine.onDiarizeEvent?.(handleDiarizeEvent)

  // unit-114 (FR-114.3, #60 "worker boot failure → silent hang"): the port
  // seam reports a dead worker lane; the slice turns it into the coded
  // WORKER_BOOT failure (status bar + popover render it codes-only,
  // SECURITY-03) and frees the Start affordance for an honest retry. The
  // code STAYS until the next start (a doomed retry re-sets it).
  deps.engine.onBootFailure?.((source) => {
    // unit-09 (FR-09.4): a DEAD diarize lane mid-run is a diar failure (the
    // chip + code own it, the run's ASR result is unaffected) — never the
    // WORKER_BOOT status surface, and never silence (the #69 shape).
    if (source === 'diarize') {
      if (diarJobId === null) return
      diarJobId = null
      diarRetryArmed = false
      diarTransientError = false
      setDiar('failed', 'WORKER_BOOT')
      finalizeHeldRun()
      return
    }
    if (source !== 'asr') return
    store.setState((state) => {
      state.bootError = 'WORKER_BOOT'
      state.running = null
    })
    setPhase('failed', 0, 'WORKER_BOOT')
  })

  refreshCacheTruth()

  return {
    getState: store.getState,
    subscribe: store.subscribe,
    onEngineEvent(listener: (event: MediaEvent | AsrEvent) => void): () => void {
      engineTaps.push(listener)
      return () => {
        const index = engineTaps.indexOf(listener)
        if (index >= 0) engineTaps.splice(index, 1)
      }
    },
    onDiarizeEvent(listener: (event: DiarizeEvent) => void): () => void {
      diarTaps.push(listener)
      return () => {
        const index = diarTaps.indexOf(listener)
        if (index >= 0) diarTaps.splice(index, 1)
      }
    },
    setDiarAssigned(): void {
      // CC-09.2: frames applied by the commit service. A raced MODEL_UNLOADED
      // this sub-job transiently carried is now disproven — clear it (the
      // retry re-post is what produced these frames).
      if (diarJobId === null) return
      setDiar('assigned', null)
      if (diarTransientError) {
        diarTransientError = false
        store.setState((state) => {
          if (state.error?.code === 'MODEL_UNLOADED') {
            state.error = null
            state.errorKind = null
          }
        })
      }
    },
    setDiarFailure(code: string): void {
      // CC-09.4 (worker-silent degenerate results): failure without a worker
      // error event — chip owns the human copy + this code.
      if (diarJobId === null) return
      diarJobId = null
      diarRetryArmed = false
      setDiar('failed', code)
      finalizeHeldRun()
    },
    setCapability(capability: CapabilitySnapshot): void {
      store.setState((state) => {
        state.capability = capability
      })
    },
    setTierNotice(notice: Notice | null): void {
      store.setState((state) => {
        state.tierNotice = notice
      })
    },
    setActiveProjectId(projectId: string | null): void {
      if (activeProjectId === projectId) return
      activeProjectId = projectId
      // unit-120 (FR-120.3, F-3): the jobs store is app-global — when the
      // rendered project identity moves, a stamped signal belonging to
      // another project is dropped; a never-transcribed project never
      // renders the previous project's completion.
      const stamped = store.getState().noSpeechProjectId
      if (stamped !== undefined && stamped !== null && stamped !== projectId) {
        store.setState((state) => {
          state.noSpeechProjectId = null
        })
      }
    },
    startTranscribe(options: StartTranscribeOptions): void {
      const displaced = store.getState().running
      const jobId = newJobId()
      const device: Device = store.getState().capability?.tier === 'T1' ? 'webgpu' : 'wasm'
      lastStartedJobId = jobId
      autoDetectJobId = options.language === null ? jobId : null
      // unit-120 (FR-120.3): the kind the sticky zero-speech stamp gates on
      // (an align completion never stamps — F-2).
      lastStartedKind = options.mode === 'align' ? 'align' : 'transcribe'
      // unit-09 (FR-09.4): a fresh dispatch owns a fresh diar sub-job (the
      // previous run's chip/error phase never rides over — retry starts clean).
      resetDiarLifecycle()
      // unit-114 (FR-114.1): the job's truth starts at `downloading` 0 % —
      // the co-occurrence window (running set, no progress yet) never reads
      // `Idle` (#60). unit-114 (FR-114.3): a retry clears the boot-failure
      // code (re-set by the port if the lane is still dead).
      maxTotalSec = 0
      setPhase('downloading', 0)
      store.setState((state) => {
        state.running = { kind: options.mode === 'align' ? 'align' : 'transcribe', jobId }
        state.segments = []
        state.progress = null
        state.error = null
        state.errorKind = null
        state.pendingConfirmDownload = null
        state.bootError = null
        // unit-09 (FR-09.4): no chip until THIS run's lane says otherwise.
        state.diar = undefined
        // unit-120 (FR-120.3): a fresh dispatch clears the sticky zero-
        // speech signal — a run IN PROGRESS (or any outcome of it) never
        // carries the previous completion (the P-3 pin).
        state.noSpeechProjectId = null
      })
      // unit-114 (FR-114.3 / FR-114.5, #50-C broken shell): the app's
      // installed service worker definitively FAILED its install (a worker
      // existed at some point — this is the PROD registration — but none
      // survives: no active, no installing, no waiting). That is the exact
      // stale/chunk-poisoned precache state behind "0.0 kB asr.worker →
      // Start does nothing, silently": the installed shell cannot boot its
      // lanes reliably. Surface it as a coded WORKER_BOOT at Start (≤ 2 s —
      // a single async read), never a silent inert Start. A still-installing
      // worker (slow first visit) is NOT a failure and is skipped; with no
      // SW at all (dev, or the PROD registration never ran) the probe is a
      // no-op like every other pwa surface.
      const surfaceBrokenShell = (): void => {
        if (store.getState().running !== null && store.getState().running?.jobId !== jobId) return
        store.setState((state) => {
          state.bootError = 'WORKER_BOOT'
          if (state.running?.jobId === jobId) state.running = null
        })
        setPhase('failed', 0, 'WORKER_BOOT')
      }
      if (isServiceWorkerInstallBroken()) {
        surfaceBrokenShell()
      } else if (serviceWorkerRegistrationExpected && typeof navigator !== 'undefined' && navigator.serviceWorker?.ready !== undefined) {
        // The deterministic witness: a healthy PROD install resolves `ready`
        // (an activated worker) long before Start — intake always outlasts a
        // localhost precache install. A failed install NEVER resolves it.
        // Only "still unresolved 1.2 s into Start" AND "no worker anywhere"
        // is a broken shell; a still-pending install shows installing or
        // waiting and is honestly not a failure.
        void Promise.race([
          navigator.serviceWorker.ready.then(() => 'ready' as const),
          new Promise<'timeout'>((resolve) => {
            setTimeout(() => resolve('timeout'), 1200)
          }),
        ])
          .then(async (outcome) => {
            if (outcome === 'ready') return
            const registration = (await navigator.serviceWorker.getRegistration?.()) ?? null
            if (registration !== null && (registration.active !== null || registration.installing !== null || registration.waiting !== null)) return
            markServiceWorkerInstallBroken()
            surfaceBrokenShell()
          })
          .catch(() => undefined)
      }
      // CC-304.1 (#51): an explicit Language selection is recorded at Start —
      // before any worker event — through the job-output seam (applyWithout-
      // History, the transcribe-commit pattern). Never an undoable command.
      if (options.language !== null) recordProjectLanguage(options.language)
      if (displaced !== null) {
        // SM.4 (adversary adjudication, FR-2.0.6): a displaced job must not
        // keep running on the worker uncancellable — post the same cancel
        // triple cancel() posts before replacing the running job.
        deps.engine.postAsr({ t: 'cancel', jobId: displaced.jobId })
        deps.engine.postDiarize({ t: 'cancel', jobId: displaced.jobId })
        deps.engine.postMedia({ t: 'cancel', jobId: displaced.jobId })
        cancelDecodeFor(displaced.jobId)
      }
      const postJob = (): void => {
        deps.engine.postAsr({ t: 'loadModel', model: options.modelId, device })
        // FR-108.2: stream pcm when the composition root wired a media source;
        // the frozen placeholder transfer otherwise.
        const stream = openPcmStream(jobId, options.diarize)
        deps.engine.postAsr({ t: 'transcribe', jobId, pcm: stream?.asr ?? placeholderPcm(), sampleRate: 16000, language: options.language })
        if (options.diarize) {
          // FR-09.1 (#69 root cause 2): the protocol's `{ t: 'loadModels' }`
          // precedes the diarize — without it worker-core answers
          // MODEL_UNLOADED into the unwired lane and the run silently
          // degrades to all-Speaker 1. Both posts stay back-to-back (the
          // race they cause is folded honestly, see handleDiarizeEvent).
          deps.engine.postDiarize({ t: 'loadModels' })
          deps.engine.postDiarize({ t: 'diarize', jobId, pcm: stream?.diarizePcm ?? placeholderPcm(), sampleRate: 16000 })
          // FR-09.3: same-flow main-thread warm so a diar run makes the two
          // diar rows offline-ready (verified cache), like the ASR warm.
          deps.warmDiarModels?.()
          // Arm the sub-job ONLY for a live lane — ziptest's null lane never
          // replies, and the frozen injection doctrine's run-end stays the
          // ASR terminal. Checked after the posts so lane creation has run.
          diarJobId = diarLaneLive() ? jobId : null
        }
      }
      // FR-204.2 (unit-204 EXTENDS): offline + model NOT cached →
      // OFFLINE_MODEL_MISSING notice + coded NETWORK fast-fail BEFORE the
      // worker is ever posted to (domain App lifecycle: "never a hang"; no
      // spinner, no fetch attempt — the worker never sees this job). Offline
      // + cached, and every online run, take the byte-identical path.
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        const preflight: Promise<boolean> =
          deps.modelCache.isOfflineReady !== undefined
            ? deps.modelCache.isOfflineReady(options.modelId).catch(() => false)
            : Promise.resolve(store.getState().modelOptions.find((option) => option.id === options.modelId)?.offlineReady ?? true)
        void preflight.then((ready) => {
          if (ready) {
            postJob()
            return
          }
          store.setState((state) => {
            state.notices.push({ code: 'OFFLINE_MODEL_MISSING', params: { model: options.modelId } })
            if (state.running !== null && state.running.jobId !== jobId) return
            state.error = { code: 'NETWORK', retryable: true, detail: 'offline_model_missing' }
            // unit-08 (FR-08.3): the offline fast-fail of an ALIGN run rides
            // the align chip too (kind-owned error slot).
            state.errorKind = state.running?.kind ?? null
            if (state.running?.jobId === jobId) state.running = null
          })
          // unit-114 (FR-114.1): the coded fast-fail is a failed terminal
          // state — never a job that stays visibly 'downloading' forever.
          if (store.getState().running === null || store.getState().running?.jobId === jobId) setPhase('failed', 0, 'NETWORK')
        })
        return
      }
      // FR-204.2 "used once → offline-ready" (unit-204): the ONLINE real-lane
      // dispatch warms the ONE verified cache on the main thread (fetch +
      // verify + all-or-nothing put) so a model used once is offline-ready —
      // without materializing model bytes on the worker heap (the worker
      // keeps develop's streaming profile; CC-05.2 memory gate). Review r1
      // (finding 3): the warm is eligibility-gated — cached rows are never
      // re-fetched, and an uncached > 100 MB row DEFERS until the gate
      // resolves (confirm or completed gate-owner load); `postJob` never
      // waits on any of it.
      void warmDisposition(options.modelId).then((disposition) => {
        if (disposition === 'warm') {
          deferredWarms.delete(options.modelId)
          deps.warmModelCache?.(options.modelId)
        } else if (disposition === 'defer') {
          deferredWarms.add(options.modelId)
        }
      })
      postJob()
    },
    cancel(): void {
      const running = store.getState().running
      if (running === null) return
      deps.engine.postAsr({ t: 'cancel', jobId: running.jobId })
      deps.engine.postDiarize({ t: 'cancel', jobId: running.jobId })
      deps.engine.postMedia({ t: 'cancel', jobId: running.jobId })
      cancelDecodeFor(running.jobId)
      // unit-09: the diar sub-job dies with the run (a late diar terminal
      // after cancel correlates out; the retry decode stops too).
      resetDiarLifecycle()
      store.setState((state) => {
        state.running = null
        state.diar = undefined
      })
      // unit-114 (FR-114.1): a cancelled job leaves no active phase behind.
      setPhase('idle', 0)
    },
    confirmModelDownload(model: ModelId): void {
      // Review r1 (finding 3): record the user's acceptance of the > 100 MB
      // gate for this session (the worker's `preConfirmed` stays the load
      // gate owner) and release any warm this run deferred on it.
      confirmedDownloads.add(model)
      releaseDeferredWarm(model)
      deps.engine.postAsr({ t: 'confirmDownload', model })
      store.setState((state) => {
        state.pendingConfirmDownload = null
      })
    },
    async runTranslation(project, language, options = {}): Promise<RunStats> {
      if (translationService === null) throw translateError('PAIR_UNAVAILABLE', false, 'TRANSLATION_NOT_WIRED')
      const engine = deps.translation?.engine
      if (engine === undefined) throw translateError('PAIR_UNAVAILABLE', false, 'TRANSLATION_NOT_WIRED')
      const gate = engine.isAvailable()
      if (!gate.available) {
        const error: EngineError = { code: 'PAIR_UNAVAILABLE', retryable: false, detail: `ENGINE:${gate.reason ?? 'unavailable'}` }
        store.setState((state) => {
          state.translation[language] = { language, status: 'failed', availability: 'unavailable', progress: null, error }
        })
        throw translateError('PAIR_UNAVAILABLE', false, `ENGINE:${gate.reason ?? 'unavailable'}`)
      }
      const controller = new AbortController()
      translationControllers.set(language, controller)
      store.setState((state) => {
        state.translation[language] = { language, status: 'downloading', availability: 'ready', progress: null, error: null }
      })
      const sessionOptions: SessionRunOptions = {
        retranslateStale: options.mode === 'stale',
        signal: controller.signal,
        onProgress: (done, total) => {
          store.setState((state) => {
            const slot = state.translation[language]
            if (slot === undefined) return
            slot.status = 'translating'
            slot.progress = { done, total }
          })
        },
        ...(options.visibleIds === undefined ? {} : { visibleIds: options.visibleIds }),
      }
      try {
        const stats = await translationService.run(project, language, sessionOptions)
        const cancelled = stats.cancelled || controller.signal.aborted
        store.setState((state) => {
          const slot = state.translation[language]
          if (slot === undefined) return
          slot.status = cancelled ? 'cancelled' : stats.failed > 0 ? 'partial' : 'done'
          if (stats.planned > 0 && slot.progress === null) slot.progress = { done: stats.translated, total: stats.planned }
        })
        return stats
      } catch (error) {
        const engineError = asEngineError(error)
        store.setState((state) => {
          state.translation[language] = { language, status: 'failed', availability: 'unavailable', progress: null, error: engineError }
        })
        throw error
      } finally {
        translationControllers.delete(language)
      }
    },
    cancelTranslation(language): void {
      translationControllers.get(language)?.abort()
    },
    async refreshAvailability(source, languages): Promise<void> {
      const engine = deps.translation?.engine
      const supported = engine !== undefined && engine.isAvailable().available
      store.setState((state) => {
        state.translationSupport = engine === undefined ? 'unknown' : supported ? 'supported' : 'unsupported'
      })
      if (!supported || engine === undefined) {
        // Gating path: no built-in Translator — every picker option is honest
        // "Unavailable" and the section renders the gating copy instead.
        store.setState((state) => {
          for (const target of languages) {
            const slot = state.translation[target]
            if (slot === undefined) state.translation[target] = { language: target, status: 'idle', availability: 'unavailable', progress: null, error: null }
            else slot.availability = 'unavailable'
          }
        })
        return
      }
      const results = await Promise.all(
        languages.map(async (target) => {
          const availability = await engine.availability(source, target)
          const badge: TranslationAvailability =
            availability === 'available' ? 'ready' : availability === 'downloadable' || availability === 'downloading' ? 'download' : availability === 'unavailable' ? 'unavailable' : 'unknown'
          return { target, badge }
        }),
      )
      store.setState((state) => {
        for (const { target, badge } of results) {
          const slot = state.translation[target]
          if (slot === undefined) state.translation[target] = { language: target, status: 'idle', availability: badge, progress: null, error: null }
          else slot.availability = badge
        }
      })
    },
  }
}

/** One apply service per jobs store (the unit-301 FR-301.5 bridge): the
 *  machine track add + the job-output application run through it, so the
 *  history rules (entries are NOT undo steps) hold at the source. */
function asEngineError(error: unknown): EngineError {
  if (error instanceof Object && 'code' in error && typeof (error as { code: unknown }).code === 'string') {
    const e = error as { code: string; retryable?: boolean; detail?: string }
    return { code: e.code as EngineError['code'], retryable: e.retryable ?? false, ...(e.detail === undefined ? {} : { detail: e.detail }) }
  }
  return { code: 'ENGINE_INTERNAL', retryable: true }
}

/** FR-302.1: pass-through engine wrapper whose `ensurePair`/`translate` seams
 *  drive the per-language status badge (download vs translate) at the moment
 *  each runs. No text crosses this boundary (SECURITY-03). */
function phaseEngine(raw: TranslationEngine, onPhase: (language: string, status: TranslationStatus) => void): TranslationEngine {
  return {
    isAvailable: () => raw.isAvailable(),
    availability: (source, target) => raw.availability(source, target),
    ensurePair: (source, target, options) => {
      onPhase(target, 'downloading')
      return raw.ensurePair(source, target, options)
    },
    translate: (source, target, text, signal) => {
      onPhase(target, 'translating')
      return raw.translate(source, target, text, signal)
    },
    detectLanguage: (text) => raw.detectLanguage(text),
    dispose: () => raw.dispose(),
  }
}

export type { Device }
