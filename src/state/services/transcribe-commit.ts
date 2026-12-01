// FR-108.1 (unit-108): the stream-commit service — the state-layer bridge
// that turns a running transcribe job's streamed `job:segments` into
// committed project blocks under a PROGRESS FRONTIER rule:
//
//   • a segment commits once `job:progress.processedSec` has reached its end
//     (no progress ⇒ no commits — the frozen FR-104.6 streaming contract:
//     ahead-of-frontier rows stay skeleton-only in the Transcript);
//   • `job:done` flushes every remaining received segment;
//   • `job:error` and cancel NEVER flush — committed blocks hold (US-108.2),
//     late events of a dead job commit nothing;
//   • kind-'align' jobs never commit here (the frozen panel
//     `captions-align-apply` path owns them).
//
// It lives in the state layer, NOT in `Transcript` (frozen unit-104: the
// component never commits) and is wired once by the composition root. Each
// commit batch is ONE `captions-import` dispatch (one undo step per batch);
// a validator rejection stops that batch — codes only, nothing logged
// (SECURITY-03: this module never reads or derives from segment text).
//
// Correlation: the service taps RAW engine events through the jobs store's
// `onEngineEvent` (fired BEFORE the store folds them), so the live-job check
// (`running.jobId === event.jobId`) reads the same pre-event state the store
// itself filters on — a cancelled/displaced job's late events are ignored
// exactly like the store ignores them, and a `job:done` still sees its own
// running entry when the flush decision is made. Cancel (a bare
// `running → null` with no terminal event) is caught by the store
// subscription, which drops the active job without flushing.

import { newUuid } from '../ids'
import type { JobsStore } from '../jobs'
import type { EditorApp } from '../history'
import type { DiarFrames, DiarizeEvent, RawSegment } from '../../engine/protocol'
import type { CaptionBlock, Speaker } from '../../engine/model'
import { assignSpeakers, speakersFromClusters } from '../../engine/diarize/assign'

export interface TranscribeCommitService {
  dispose(): void
}

/**
 * EXTENDS (unit-113, additive/optional — FR-113.5): `onCommit` is notified
 * with the block count of EVERY frontier/flush batch that actually committed,
 * so the composition root can drive the autosave through the existing
 * persistence contract (the 2 s debounce alone starves under a continuous
 * commit stream — the measured #70 loss). Absent, the service is byte-
 * identical to the frozen unit-108 surface.
 */
export interface TranscribeCommitDeps {
  jobs: JobsStore
  editorApp: EditorApp
  onCommit?: (committedBlocks: number) => void
}

/** The single speaker ASR-committed blocks get until diarize frames land (unit-108 Boundaries). */
const ASR_SPEAKER: Speaker = { id: 'SPK_1', label: 'Speaker 1', color: '#4c8dff' }

function segmentKey(segment: RawSegment): string {
  return `${segment.start}|${segment.end}|${segment.text}`
}

function toBlock(segment: RawSegment): CaptionBlock {
  return {
    id: newUuid('blk'),
    start: segment.start,
    end: segment.end,
    text: segment.text,
    words: segment.words.map((word) => ({ ...word, timing: 'asr' as const })),
    speakerId: ASR_SPEAKER.id,
  }
}

interface ActiveCommit {
  jobId: string
  kind: 'transcribe' | 'align'
  /** Highest `job:progress.processedSec` seen; segments commit at end <= frontier. */
  frontier: number
  /** Every segment received for THIS job (taps), sorted by start. */
  received: RawSegment[]
  /** Segment keys already committed (dedupe across batches/flush). */
  committed: Set<string>
  /** The replace-mode track replacement happened (later batches append). */
  replaced: boolean
}

export function createTranscribeCommitService(deps: TranscribeCommitDeps): TranscribeCommitService {
  const { jobs, editorApp } = deps
  let active: ActiveCommit | null = null

  /** The frozen store correlation rule re-applied at tap time. */
  const isLive = (jobId: string): boolean => jobs.getState().running?.jobId === jobId

  // ── unit-09 (FR-09.2/FR-09.4, #69) the `diar:frames` assignment consumer ─
  // The frames refine the SPK_1 blocks the frozen ASR path committed — ONE
  // applyWithoutHistory step (job output, never an undo step — the unit-304
  // M6/#66 doctrine): `assignSpeakers` gives per-word truth + block majority
  // (word-run splits included), `speakersFromClusters` registers the cluster
  // roster, `speakerSource: 'auto-beta'` opens the Beta badge (CC-09.6).
  // Degenerate lanes (no speech / one cluster — worker-silent per protocol)
  // surface through `jobs.setDiarFailure` instead of a silent all-Speaker-1.
  // Correlation mirrors the ASR taps: live active, OR the last started
  // transcribe (frames legitimately trail `job:done` on the real lane — the
  // diar sub-job holds the run's terminal). Cancel clears `live`.
  let lastTranscribeJobId: string | null = null
  let lastTranscribeLive = false
  let pendingFrames: DiarFrames | null = null
  // A terminal (`job:done`/`job:error`) that consumed `active`. On a LIVE diar
  // lane the ASR `job:done` holds `running` set (FR-09.2/FR-09.5) — the store
  // subscription would otherwise reopen a fresh `active` for that consumed job
  // (wiping `pendingFrames`/`committed` and re-committing a finished stream)
  // every time the diar fold fires a `setState`. Guarded against below.
  let consumedJobId: string | null = null

  function applyFrames(frames: DiarFrames): void {
    const project = editorApp.project.getState().project
    if (project === null) return
    if (project.blocks.length === 0) {
      // The stream hasn't committed rows yet — apply after the next batch.
      pendingFrames = frames
      return
    }
    if (frames.frames.length === 0) {
      pendingFrames = null
      jobs.setDiarFailure?.('DIAR_NO_SPEECH')
      return
    }
    if (frames.speakers < 2) {
      pendingFrames = null
      jobs.setDiarFailure?.('DIAR_SINGLE_CLUSTER')
      return
    }
    const assigned = assignSpeakers(project.blocks, frames)
    const distinct = new Set(assigned.filter((block) => block.words.length > 0).map((block) => block.speakerId))
    if (distinct.size < 2) {
      // The frames never split anything (everything below the activity
      // threshold): an honest failure, never a cosmetic auto-beta.
      pendingFrames = null
      jobs.setDiarFailure?.('DIAR_SINGLE_CLUSTER')
      return
    }
    editorApp.applyWithoutHistory((draft) => {
      if (draft.project === null) return
      draft.project.blocks = assigned
      draft.project.speakers = speakersFromClusters(frames.speakers)
      draft.project.speakerSource = 'auto-beta'
    })
    pendingFrames = null
    jobs.setDiarAssigned?.()
  }

  const unsubscribeDiar = jobs.onDiarizeEvent?.((event: DiarizeEvent): void => {
    if (event.t !== 'diar:frames') return
    const matchesActive = active !== null && active.kind === 'transcribe' && active.jobId === event.jobId
    const matchesLast = active === null && lastTranscribeLive && event.jobId === lastTranscribeJobId
    if (!matchesActive && !matchesLast) return
    applyFrames(event.frames)
  })

  function commitSegments(segments: readonly RawSegment[]): number {
    if (active === null) return 0
    let committedCount = 0
    const dispatchBatch = (batch: readonly RawSegment[]): boolean => {
      if (active === null) return false
      const blocks = batch.map(toBlock)
      const reject = editorApp.dispatch('captions-import', active.replaced ? { blocks, replace: false } : { blocks, replace: true, speakers: [ASR_SPEAKER] })
      if (reject === null) active.replaced = true
      return reject === null
    }
    if (dispatchBatch(segments)) {
      for (const segment of segments) active.committed.add(segmentKey(segment))
      return segments.length
    }
    // A poisoned batch (e.g. one malformed segment): commit one by one,
    // skipping rejects — a single bad row never blocks the stream.
    for (const segment of segments) {
      if (dispatchBatch([segment])) {
        active.committed.add(segmentKey(segment))
        committedCount += 1
      }
    }
    return committedCount
  }

  function commitEligible(flush: boolean): void {
    if (active === null) return
    const frontier = flush ? Number.POSITIVE_INFINITY : active.frontier
    const committed = active.committed
    const fresh = active.received.filter((segment) => segment.end <= frontier && !committed.has(segmentKey(segment)))
    const committedCount = commitSegments(fresh)
    // FR-113.5 (unit-113, additive): a progress-frontier commit IS a durable
    // change — the host may persist it (the internal autosave debounce alone
    // starves under a continuous commit stream; the save itself rides the
    // existing FR-106.2 machine, invoked externally by the host).
    if (committedCount > 0) deps.onCommit?.(committedCount)
    // unit-09: frames that arrived before any rows existed apply now.
    if (committedCount > 0 && pendingFrames !== null) {
      const frames = pendingFrames
      pendingFrames = null
      applyFrames(frames)
    }
  }

  const unsubscribeTap = jobs.onEngineEvent((event) => {
    switch (event.t) {
      case 'job:progress': {
        if (active === null || event.jobId !== active.jobId || active.kind !== 'transcribe' || !isLive(event.jobId)) return
        active.frontier = Math.max(active.frontier, event.processedSec)
        commitEligible(false)
        return
      }
      case 'job:segments': {
        if (active === null || event.jobId !== active.jobId || active.kind !== 'transcribe' || !isLive(event.jobId)) return
        active.received = [...active.received, ...event.segments].sort((a, b) => a.start - b.start)
        commitEligible(false)
        return
      }
      case 'job:done': {
        if (active === null || event.jobId !== active.jobId) return
        if (active.kind === 'transcribe' && isLive(event.jobId)) commitEligible(true)
        active = null
        // unit-09: on a diar hold `running` stays set after this tap — the
        // store subscription must not reopen a fresh active for a consumed job.
        consumedJobId = event.jobId
        return
      }
      case 'job:error': {
        // US-108.2: hold what committed, never flush, drop the job.
        if (active !== null && event.jobId === active.jobId) active = null
        consumedJobId = event.jobId
        return
      }
      default:
        return
    }
  })

  const unsubscribeStore = jobs.subscribe(() => {
    const running = jobs.getState().running
    if (running === null) {
      // Cancel (or displacement away): no terminal tap consumed `active` —
      // the job dies here, WITHOUT a flush. A done/error tap already cleared
      // it synchronously before this fires, making this a no-op. unit-09: a
      // cancel (active still set) also ends any frames eligibility — a late
      // diar reply for a cancelled run assigns nothing.
      if (active !== null) lastTranscribeLive = false
      active = null
      // The held run released (finalizeHeldRun / cancel): the consumed-job
      // guard was only for the hold window, so drop it for the next start.
      consumedJobId = null
      return
    }
    if (active !== null && active.jobId === running.jobId) return
    // A terminal already consumed this job while the diar lane holds `running`
    // set — never reopen a fresh `active` for it (the ASR stream is finished;
    // re-opening would wipe `pendingFrames`/`committed` and re-commit).
    if (consumedJobId !== null && running.jobId === consumedJobId) return
    // Start (or displacement onto a fresh job): the ONLY place a new active
    // opens — never after a terminal, since done/error clear before a start
    // could observe their nulls (the start itself flips running non-null).
    active = { jobId: running.jobId, kind: running.kind, frontier: 0, received: [], committed: new Set<string>(), replaced: false }
    consumedJobId = null
    // unit-09: frames correlate on the last STARTED transcribe (the diar
    // sub-job holds the terminal, so `active` may be gone when frames land);
    // an align/other job replaces the correlation.
    lastTranscribeJobId = running.kind === 'transcribe' ? running.jobId : null
    lastTranscribeLive = running.kind === 'transcribe'
    pendingFrames = null
  })

  return {
    dispose(): void {
      unsubscribeTap()
      unsubscribeDiar?.()
      unsubscribeStore()
      active = null
      pendingFrames = null
    },
  }
}
