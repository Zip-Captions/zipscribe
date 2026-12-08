// CC-120.3 (L2, jsdom): the honest empty transcript (#50-B) — a replace-mode
// transcribe that COMPLETES with 0 segments and 0 committed blocks renders
// the explicit canned "No speech detected" state on a stable testid, NEVER a
// blank pane that looks like a dead run. The state is completion-specific:
// a not-yet-transcribed project, an align-mode run and a run with ≥ 1
// committed block never render it; the unit-09 diar "no speech" chip
// (transcript-diar-error / DIAR_NO_SPEECH) stays an independent surface —
// one never masks the other.
//
// RED (before the builder): the pane is blank with NO notice — the frozen
// streaming-skeleton pattern proves the mount renders rows when segments
// exist; with 0 segments nothing renders and nothing names the state.
//
// SECURITY-03: the empty state is canned copy (never transcript-derived);
// the canary-bearing fixture blocks ride the redaction spy like every
// transcript suite (conventions § Principles 4).
// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createTestApp } from '../editor/helpers/editor-app'
import type { TestApp } from '../editor/helpers/editor-app'
import { createFakeModelCache, createProbingEngine, makeSegments, type FakeEnginePort } from '../workbench/helpers/fake-engine'
import { createJobsStore } from '@state/jobs'
import type { EnginePort } from '@state/jobs'
import { createRedactionSpy } from '../../../src/test-support/redaction'
import { transcriptBlocksProject, transcriptProject } from './helpers/transcript-fixture'
import { installDomStubs } from './helpers/dom-stubs'
import { Transcript } from '@ui/transcript/Transcript'

/** The CI tiny row (models/eval-registry.json) — a real registry id. */
const TINY_ID = 'whisper-tiny_timestamped@51724429'

/** The pinned canned vocabulary — W6 builds on this exact sentence. */
const NO_SPEECH_COPY = 'No speech detected'

let currentDom: ReturnType<typeof installDomStubs> | null = null

afterEach(() => {
  cleanup()
  currentDom?.restore()
  currentDom = null
})

/** A media-only project that has NEVER been transcribed (the unit-104
 *  fixture shape, honest metadata: no origin, no transcription). */
function mediaOnlyProject() {
  return { ...transcriptProject([]), captionOrigin: 'none' as const, transcription: 'none' as const }
}

function mountTranscript(t: TestApp, jobs: ReturnType<typeof createJobsStore>): void {
  // Direct mount — the frozen unit-104 pattern (the shell's dual mount renders
  // this component only with transport wired; the empty state lives HERE, in
  // the transcript pane the criterion names).
  act(() => {
    render(<Transcript app={t.app} rafs={t.rafs} jobs={jobs} heightPx={480} />)
  })
}

describe('CC-120.3: a replace-mode completion with 0 segments renders the explicit "No speech detected" state', () => {
  test('CC-120.3: a replace-mode transcribe COMPLETING with 0 segments and 0 committed blocks renders the explicit "No speech detected" state on a stable testid — never a blank pane (#50-B)', async () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: mediaOnlyProject() })
      const engine = createProbingEngine()
      const jobs = createJobsStore({ engine, modelCache: createFakeModelCache() })
      mountTranscript(t, jobs)
      act(() => {
        jobs.startTranscribe({ language: null, modelId: TINY_ID, diarize: false, mode: 'replace' })
      })
      const jobId = jobs.getState().running?.jobId
      expect(jobId, 'the replace job is running through the scripted engine port').not.toBeNull()
      act(() => {
        engine.emitAsr({ t: 'job:done', jobId: jobId!, stats: { language: 'en' } })
      })
      expect(jobs.getState().statusPhase?.phase, 'precondition: the run reached the completed terminal').toBe('completed')
      expect(jobs.getState().segments, 'precondition: zero segments streamed').toHaveLength(0)
      const emptyState = screen.queryByTestId('transcript-no-speech')
      expect(emptyState, '#50-B: the explicit empty state must exist on a stable testid — a blank pane is the defect').not.toBeNull()
      expect(emptyState?.textContent?.trim(), 'the canned sentence is the exact pinned vocabulary (W6 builds on it)').toBe(NO_SPEECH_COPY)
      expect(emptyState?.closest('[data-testid=transcript-panel]'), 'the state lives in the transcript pane').not.toBeNull()
      expect(screen.queryAllByTestId('transcript-row'), '0 segments → 0 rows — the state owns the pane').toHaveLength(0)
      expect(redaction.settle().clean, 'canned copy only — nothing content-derived renders or logs').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-120.3: a not-yet-transcribed project renders NO "No speech detected" — the state is completion-specific', async () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: mediaOnlyProject() })
      const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache() })
      mountTranscript(t, jobs)
      expect(screen.queryByTestId('transcript-no-speech'), 'no job has run — no completion, no empty state').toBeNull()
      expect(screen.queryByText(NO_SPEECH_COPY), 'the canned sentence never appears before a completion').toBeNull()
      expect(redaction.settle().clean, 'no content leaks (SECURITY-03)').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-120.3: an align-mode completion never renders the empty state — the state is replace-mode specific', async () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: transcriptBlocksProject() })
      const engine = createProbingEngine()
      const jobs = createJobsStore({ engine, modelCache: createFakeModelCache() })
      mountTranscript(t, jobs)
      act(() => {
        jobs.startTranscribe({ language: null, modelId: TINY_ID, diarize: false, mode: 'align' })
      })
      const jobId = jobs.getState().running?.jobId
      expect(jobId, 'the align job is running').not.toBeNull()
      act(() => {
        engine.emitAsr({ t: 'job:done', jobId: jobId!, stats: { language: 'en' } })
      })
      expect(jobs.getState().statusPhase?.phase, 'precondition: the align run reached the completed terminal').toBe('completed')
      expect(screen.queryByTestId('transcript-no-speech'), 'align-mode completion is unaffected by the replace-mode empty state').toBeNull()
      expect(screen.queryByText(NO_SPEECH_COPY), 'the canned sentence never rides an align completion').toBeNull()
      expect(screen.getAllByTestId('transcript-row').length, 'the committed rows keep rendering').toBeGreaterThanOrEqual(1)
      expect(redaction.settle().clean, 'no content leaks (SECURITY-03)').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-120.3: a run that streamed ≥ 1 segment on a project with ≥ 1 committed block never renders the empty state', async () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: transcriptBlocksProject() })
      const engine = createProbingEngine()
      const jobs = createJobsStore({ engine, modelCache: createFakeModelCache() })
      mountTranscript(t, jobs)
      act(() => {
        jobs.startTranscribe({ language: null, modelId: TINY_ID, diarize: false, mode: 'replace' })
      })
      const jobId = jobs.getState().running?.jobId
      expect(jobId, 'the replace job is running').not.toBeNull()
      act(() => {
        engine.emitAsr({ t: 'job:segments', jobId: jobId!, segments: makeSegments(1) })
      })
      act(() => {
        engine.emitAsr({ t: 'job:done', jobId: jobId!, stats: { language: 'en' } })
      })
      expect(jobs.getState().statusPhase?.phase, 'precondition: the run reached the completed terminal').toBe('completed')
      expect(screen.queryByTestId('transcript-no-speech'), 'a run with content committed never shows the empty state').toBeNull()
      expect(screen.queryByText(NO_SPEECH_COPY)).toBeNull()
      expect(screen.getAllByTestId('transcript-row').length, 'the committed rows keep rendering').toBeGreaterThanOrEqual(1)
      expect(redaction.settle().clean, 'no content leaks (SECURITY-03)').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-120.3: the diar "no speech" chip and the ASR empty state are independent surfaces — a degenerate diar + a 0-segment completion render BOTH, one never masking the other', async () => {
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: mediaOnlyProject() })
      // Arm a diar lane on the scripted port — the frozen jobs.test pattern
      // (the optional EnginePort members are assigned test-side; the fake is
      // never mocked away, only extended).
      const engine: FakeEnginePort & Partial<EnginePort> = createProbingEngine()
      engine.onDiarizeEvent = () => () => {}
      engine.isDiarLaneQuiet = () => false
      const jobs = createJobsStore({ engine, modelCache: createFakeModelCache() })
      mountTranscript(t, jobs)
      act(() => {
        jobs.startTranscribe({ language: null, modelId: TINY_ID, diarize: true, mode: 'replace' })
      })
      const jobId = jobs.getState().running?.jobId
      expect(jobId, 'the diarize run is running with an armed sub-job').not.toBeNull()
      act(() => {
        jobs.setDiarFailure?.('DIAR_NO_SPEECH')
      })
      expect(jobs.getState().diar, 'the degenerate diar failure is armed (CC-09.4 seam)').toEqual({ phase: 'failed', code: 'DIAR_NO_SPEECH' })
      act(() => {
        engine.emitAsr({ t: 'job:done', jobId: jobId!, stats: { language: 'en' } })
      })
      expect(jobs.getState().statusPhase?.phase, 'precondition: the ASR run reached the completed terminal').toBe('completed')
      expect(screen.queryByTestId('transcript-diar-error'), 'the unit-09 diar chip owns its own surface (frozen — never rebuilt)').not.toBeNull()
      expect(screen.getByTestId('transcript-diar-error-detail').textContent?.trim(), 'the chip carries its code on the secondary detail leaf').toBe('DIAR_NO_SPEECH')
      const emptyState = screen.queryByTestId('transcript-no-speech')
      expect(emptyState, 'the ASR empty state is never masked by the diar chip').not.toBeNull()
      expect(emptyState?.textContent?.trim(), 'the canned sentence stays exact beside the chip').toBe(NO_SPEECH_COPY)
      expect(redaction.settle().clean, 'no content leaks (SECURITY-03)').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })
})