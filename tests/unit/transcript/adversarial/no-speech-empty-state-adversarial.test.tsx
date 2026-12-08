// ADVERSARY unit-120 — the honest empty transcript under hostile states
// (#50-B, FR-120.3). The builder's ORIGINAL predicate was
// `jobPhase === 'completed' && segments.length === 0 && blocks.length === 0`
// — a PHASE-PRIMITIVE key with no project identity, no run-kind key and no
// sticky completion marker. These legs attack exactly those three absences:
//
//   FINDINGS (FIXED 2026-12-08 — the legs are RE-POINTED: the test.fails
//   flags are removed and each leg now PINS the FR-120.3 contract as a
//   green test. The fix is a STICKY per-project completion signal in the
//   jobs slice — `noSpeechProjectId`, stamped ONLY for replace-kind
//   completions with 0 streamed segments, keyed on the project identity the
//   pane feeds via `setActiveProjectId`, cleared by the next dispatch or a
//   project switch):
//   - F-1: the unit-114 completed→idle dwell (jobs.ts COMPLETED_TO_IDLE_MS,
//     20 s) EXPIRED the transient key — a zero-speech project returned to
//     the #50-B blank pane 20 s after completion. FIX: the signal is
//     separate state from the phase primitive and outlives the dwell until
//     the next run starts or the project switches.
//   - F-2: an ALIGN completion on a 0-block project rendered the state — the
//     predicate was kind-blind (the store accepts
//     `startTranscribe({ mode:'align' })` with no blocks validation; the UI
//     gates the two align entry points today, so this was LATENT). FIX: the
//     store stamps only replace-kind ('transcribe') completions — an align
//     run never sets the signal, UI gates or not.
//   - F-3: a project switch (the production reopen path, `loadProject`) onto
//     a never-transcribed project rendered the state for the whole dwell
//     window — the jobs store is app-global and nothing reset on switch, so
//     the PREVIOUS project's zero-segment completion labeled the NEW one.
//     FIX: the signal carries the project identity; a switch never carries
//     the previous project's completion.
//   The fixed predicate keys the sticky per-project signal + the 0-blocks
//   leg (Transcript.tsx) — never the transient phase.
//
//   PINS (green, mutation-detecting): the frozen late-flush correlation
//   (jobs.ts) keeps the state stable against a post-done segment flush;
//   SECURITY-03 — a canary FILE NAME on the asset never reaches the new
//   surface, the console stays clean, the testid is single-instance; a new
//   run's completed→downloading transition clears the state and a content
//   completion never brings it back.
//
// Every leg here is a green contract pin. Every leg is additive — no
// existing file is touched.
// SECURITY-03: every asserted string is canned copy, a code or a number — no
// transcript text reaches a surface; the canary rides as a FILE NAME and a
// console spy only.
// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createTestApp } from '../../editor/helpers/editor-app'
import type { TestApp } from '../../editor/helpers/editor-app'
import { createFakeModelCache, createProbingEngine, makeSegments, type FakeEnginePort } from '../../workbench/helpers/fake-engine'
import { createJobsStore } from '@state/jobs'
import { createRedactionSpy, CANARY_MARKER } from '../../../../src/test-support/redaction'
import { transcriptProject, SAMPLE_ASSET } from '../helpers/transcript-fixture'
import { installDomStubs } from '../helpers/dom-stubs'
import { Transcript } from '@ui/transcript/Transcript'

/** The CI tiny row (models/eval-registry.json) — a real registry id. */
const TINY_ID = 'whisper-tiny_timestamped@51724429'

/** The pinned canned vocabulary (the W6 seed sentence). */
const NO_SPEECH_COPY = 'No speech detected'

/** The unit-114 completed→idle dwell (jobs.ts COMPLETED_TO_IDLE_MS). */
const COMPLETED_TO_IDLE_MS = 20_000

let currentDom: ReturnType<typeof installDomStubs> | null = null

afterEach(() => {
  cleanup()
  currentDom?.restore()
  currentDom = null
  vi.useRealTimers()
})

/** A media-only project that has NEVER been transcribed (honest metadata). */
function mediaOnlyProject(id = 'proj_104', name = 'Transcript fixture project', assetName = 'speech-2min.mp4') {
  return {
    ...transcriptProject([]),
    id,
    name,
    asset: { ...SAMPLE_ASSET, id: `ASSET_${id}`, name, fingerprint: { ...SAMPLE_ASSET.fingerprint, name: assetName } },
    captionOrigin: 'none' as const,
    transcription: 'none' as const,
  }
}

function mountTranscript(t: TestApp, jobs: ReturnType<typeof createJobsStore>): void {
  act(() => {
    render(<Transcript app={t.app} rafs={t.rafs} jobs={jobs} heightPx={480} />)
  })
}

interface ZeroSegmentRig {
  t: TestApp
  jobs: ReturnType<typeof createJobsStore>
  engine: FakeEnginePort
  jobId: string
}

/** Drive a fresh store + pane to a COMPLETED terminal with 0 segments. */
function rigZeroSegmentCompletion(mode: 'replace' | 'align' = 'replace', project = mediaOnlyProject()): ZeroSegmentRig {
  const t = createTestApp({ project })
  const engine = createProbingEngine()
  const jobs = createJobsStore({ engine, modelCache: createFakeModelCache() })
  mountTranscript(t, jobs)
  act(() => {
    jobs.startTranscribe({ language: null, modelId: TINY_ID, diarize: false, mode })
  })
  const jobId = jobs.getState().running?.jobId
  expect(jobId, `precondition: the ${mode} job is running`).not.toBeNull()
  act(() => {
    engine.emitAsr({ t: 'job:done', jobId: jobId!, stats: { language: 'en' } })
  })
  expect(jobs.getState().statusPhase?.phase, `precondition: the ${mode} run reached the completed terminal`).toBe('completed')
  expect(jobs.getState().segments, 'precondition: zero segments streamed').toHaveLength(0)
  return { t, jobs, engine, jobId: jobId! }
}

describe('ADVERSARY unit-120 FINDINGS — the phase-primitive key has no identity, no kind, no stickiness', () => {
  test('F-1: the completed→idle dwell EXPIRES the empty state — a zero-speech project returns to the #50-B blank pane 20 s after completion (FR-120.3: never a blank pane)', () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    vi.useFakeTimers()
    try {
      const { t, jobs } = rigZeroSegmentCompletion()
      expect(screen.getByTestId('transcript-no-speech'), 'precondition: the state owns the pane inside the completed dwell').toBeTruthy()
      // Advance past the unit-114 completed→idle dwell (jobs.ts:864-867).
      act(() => {
        vi.advanceTimersByTime(COMPLETED_TO_IDLE_MS + 1)
      })
      expect(jobs.getState().statusPhase?.phase, 'precondition: the dwell expired into the idle copy').toBe('idle')
      // CONTRACT (FR-120.3 / #50-B): a zero-speech project must NEVER present
      // the blank pane — the state names a persistent fact about the project,
      // not a 20-second window. OBSERVED (the finding): the phase-primitive
      // key (Transcript.tsx:329) unmounts it with the dwell; nothing else on
      // the pane replaces it (0 blocks, 0 segments — the project looks exactly
      // like a never-transcribed one).
      expect(screen.queryByTestId('transcript-no-speech'), 'F-1: the empty state must survive the completed→idle dwell — a blank zero-speech pane IS #50-B').not.toBeNull()
      expect(screen.queryByText(NO_SPEECH_COPY), 'the canned sentence must not vanish from a pane that still has no transcript').not.toBeNull()
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('F-2: an ALIGN completion on a 0-block project renders the empty state — FR-120.3 excludes align runs, the predicate cannot tell (store accepts align@0-blocks; the UI gates both entry points today)', () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const { t, jobs } = rigZeroSegmentCompletion('align')
      expect(jobs.getState().running, 'precondition: the align run ended').toBeNull()
      expect(jobs.getState().statusPhase?.phase).toBe('completed')
      // CONTRACT (FR-120.3): "Not rendered for: … an align-mode run" — the
      // state is replace-mode specific. OBSERVED (the finding): the predicate
      // (Transcript.tsx:329) is kind-blind — an align completion on a 0-block
      // project satisfies it verbatim. LATENT: jobs.ts validates nothing
      // (startTranscribe, jobs.ts:1037-1062), and the two UI entry points
      // gate it (Transcript.tsx:954 disabled at 0 blocks;
      // TranscribePopover.tsx:130-152 offers align only with captions).
      expect(screen.queryByTestId('transcript-no-speech'), 'F-2: an align-mode run must never carry the replace-mode empty state').toBeNull()
      expect(screen.queryByText(NO_SPEECH_COPY), 'the canned sentence never rides an align completion').toBeNull()
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('F-3: a project switch onto a never-transcribed project renders the empty state for the whole dwell window — the jobs store is app-global and nothing resets statusPhase/segments on switch', () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const { t } = rigZeroSegmentCompletion()
      expect(screen.getByTestId('transcript-no-speech'), 'precondition: project A owns the completed state').toBeTruthy()
      // The PRODUCTION switch path (context.ts:654 applyLoadedProject →
      // editorApp.project.loadProject, history.ts:192) — the new project has
      // never been transcribed (0 blocks, media-only).
      const switchTarget = mediaOnlyProject('proj_switch_b', 'Switch target project')
      expect(typeof t.app.project.loadProject, 'precondition: the editor app implements the reopen path').toBe('function')
      act(() => {
        t.app.project.loadProject?.(switchTarget)
      })
      expect(t.app.project.getState().project?.id, 'precondition: the new project is active').toBe('proj_switch_b')
      expect(t.app.project.getState().project?.blocks, 'precondition: the new project has zero committed blocks').toHaveLength(0)
      // CONTRACT (FR-120.3): a not-yet-transcribed project renders NO state —
      // project B was never transcribed; labelling it "No speech detected" is
      // a false claim about a DIFFERENT project. OBSERVED (the finding): the
      // predicate reads the app-global phase (context.ts:440 — one store, no
      // reset on switch), so A's completion labels B for the whole dwell.
      expect(screen.queryByTestId('transcript-no-speech'), 'F-3: a never-transcribed project must never carry the previous project completion').toBeNull()
      expect(screen.queryByText(NO_SPEECH_COPY), 'the canned sentence never labels a project that has not been transcribed').toBeNull()
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })
})

describe('ADVERSARY unit-120 PINS — the frozen machinery protects the new surface', () => {
  test('P-1: a late job:segments flush AFTER the terminal is dropped by the frozen correlation (jobs.ts:905) — the state stays, segments stay 0, the testid is single-instance', () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const { t, jobs, engine, jobId } = rigZeroSegmentCompletion()
      expect(screen.getByTestId('transcript-no-speech'), 'precondition: the state owns the pane').toBeTruthy()
      // A late flush of the SAME job — the frozen SM.1/SM.2 correlation
      // (jobs.ts:905: running is null here, so the flush correlates out) must
      // keep dropping it: the state must not flip under a post-terminal flush,
      // and a loosened correlation reddens this leg (segments would land →
      // the predicate's 0-segment leg fails → the state unmounts).
      act(() => {
        engine.emitAsr({ t: 'job:segments', jobId, segments: makeSegments(1) })
      })
      expect(jobs.getState().segments, 'the late flush correlates out (frozen doctrine) — segments stay empty').toHaveLength(0)
      expect(screen.getByTestId('transcript-no-speech'), 'the state survives a post-terminal flush').toBeTruthy()
      expect(screen.queryAllByTestId('transcript-no-speech'), 'the empty state is single-instance (the shell dual-mount collapses to ONE pane, Workbench.tsx:1808)').toHaveLength(1)
      expect(redaction.settle().clean, 'no content leaks (SECURITY-03)').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('P-2: SECURITY-03 — a canary FILE NAME on the asset never reaches the empty state, the pane or the console; the state is the exact canned sentence', () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      // The asset NAME carries the canary — the leak vector a builder would
      // hit by rendering "No speech detected for <file>" or the asset card
      // into the pane.
      const project = mediaOnlyProject('proj_canary', `canary-${CANARY_MARKER}`, `secret-${CANARY_MARKER}.wav`)
      const { t } = rigZeroSegmentCompletion('replace', project)
      const emptyState = screen.getByTestId('transcript-no-speech')
      expect(emptyState.textContent?.trim(), 'the empty state is the EXACT canned sentence — never file-name-flavoured').toBe(NO_SPEECH_COPY)
      const panel = screen.getByTestId('transcript-panel')
      expect(panel.textContent ?? '', 'no canary file name anywhere in the pane').not.toContain(CANARY_MARKER)
      expect(screen.queryAllByTestId('transcript-no-speech'), 'single instance').toHaveLength(1)
      expect(redaction.settle().clean, 'canary never reaches a console channel (SECURITY-03)').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('P-3: a new run clears the state through the completed→downloading transition, and a CONTENT completion never brings it back', () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const { t, jobs, engine, jobId } = rigZeroSegmentCompletion()
      expect(screen.getByTestId('transcript-no-speech'), 'precondition: the state owns the pane').toBeTruthy()
      // A second dispatch — startTranscribe resets the phase to `downloading`
      // (jobs.ts:1051): a RUNNING job must never show the empty state.
      act(() => {
        jobs.startTranscribe({ language: null, modelId: TINY_ID, diarize: false, mode: 'replace' })
      })
      expect(jobs.getState().statusPhase?.phase, 'precondition: the fresh run starts at downloading').toBe('downloading')
      expect(screen.queryByTestId('transcript-no-speech'), 'a run IN PROGRESS never shows the empty state').toBeNull()
      const secondJobId = jobs.getState().running?.jobId
      expect(secondJobId, 'precondition: the second job is running').not.toBeNull()
      expect(secondJobId, 'precondition: a fresh job id').not.toBe(jobId)
      // The second run completes WITH content — the state must never return.
      act(() => {
        engine.emitAsr({ t: 'job:segments', jobId: secondJobId!, segments: makeSegments(2) })
      })
      act(() => {
        engine.emitAsr({ t: 'job:done', jobId: secondJobId!, stats: { language: 'en' } })
      })
      expect(jobs.getState().statusPhase?.phase, 'precondition: the second run completed').toBe('completed')
      expect(screen.queryByTestId('transcript-no-speech'), 'a content completion never carries the empty state').toBeNull()
      expect(screen.queryByText(NO_SPEECH_COPY)).toBeNull()
      expect(redaction.settle().clean, 'no content leaks (SECURITY-03)').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })
})