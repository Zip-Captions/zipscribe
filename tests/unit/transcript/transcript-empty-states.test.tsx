// CC-123.4 (L2, jsdom): the transcript empty states distinguish #49
// failure-3 (FR-123.5) — three-way discrimination on a loaded project with
// ZERO committed blocks: (a) the unit-120 sticky no-speech signal stays
// frozen and takes precedence ("No speech detected" — the [RULING] sibling
// rule, byte-untouchable; the frozen assertions live in
// no-speech-empty-state.test.tsx and are NOT rewritten here, only pinned
// against the new siblings); (b) `project.language !== null` →
// `transcript-lost` with honest canned copy offering the re-run action (the
// copy must stay true for BOTH readings: run never completed / blocks later
// deleted — no irreversible-loss claim); (c) `project.language === null` →
// `transcript-no-transcript` + the pinned copy + the
// `transcript-open-transcribe` CTA firing the additive `onOpenTranscribe`
// prop; (d) `project === null` renders NONE of the new states (pane contract
// unchanged). Harness mirrors the frozen no-speech-empty-state.test.tsx
// (direct mount, heightPx test viewport, redaction spy). RED until the
// builder ships the two sibling states + the prop. Self-skips under the
// gates-scaffold child run.
// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createTestApp } from '../editor/helpers/editor-app'
import type { TestApp } from '../editor/helpers/editor-app'
import { createFakeRafs } from '../editor/helpers/fake-rafs'
import { createProbingEngine, createFakeModelCache } from '../workbench/helpers/fake-engine'
import { createJobsStore } from '@state/jobs'
import type { JobsStore } from '@state/jobs'
import { createEditorApp } from '@state/history'
import { createFakeClock } from '../../../src/test-support/fake-clock'
import { createRedactionSpy } from '../../../src/test-support/redaction'
import { transcriptProject } from './helpers/transcript-fixture'
import { installDomStubs } from './helpers/dom-stubs'
import { Transcript } from '@ui/transcript/Transcript'
import type { TranscriptProps } from '@ui/transcript/Transcript'
import type { Project } from '@engine/model@104'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'

/** The CI tiny row (models/eval-registry.json) — the frozen suites' choice. */
const TINY_ID = 'whisper-tiny_timestamped@51724429'

/** The frozen unit-120 vocabulary (W6 builds on this exact sentence). */
const NO_SPEECH_COPY = 'No speech detected'
/** The FR-123.5 pinned canned copy for the never-run state. */
const NO_TRANSCRIPT_COPY = 'No transcript yet — open Transcribe'

let currentDom: ReturnType<typeof installDomStubs> | null = null

afterEach(() => {
  cleanup()
  currentDom?.restore()
  currentDom = null
})

/** #49 failure-3 shape: a past session stamped the language (detection
 *  completion — jobs.ts:915 — or an explicit run start — jobs.ts:1196),
 *  zero committed blocks, and NO unit-120 sticky signal. */
function lostProject(): Project {
  return transcriptProject([])
}

/** Never-run shape: nothing was ever run — `project.language === null`. */
function noTranscriptProject(): Project {
  return { ...transcriptProject([]), language: null, captionOrigin: 'none' as const, transcription: 'none' as const }
}

/** The frozen suite's media-only fixture (language 'en' inherited from
 *  transcriptProject — the sticky-signal precedence target). */
function mediaOnlyProject(): Project {
  return { ...transcriptProject([]), captionOrigin: 'none' as const, transcription: 'none' as const }
}

// unit-123 (FR-123.5): `onOpenTranscribe` is the ADDITIVE prop the builder
// adds to TranscriptProps (wired at Workbench.tsx:1808 to
// setPopoverOpen(true)). The cast keeps this file honest while the prop is
// not yet declared on the interface.
function mountTranscript(t: TestApp, jobs: JobsStore, onOpenTranscribe?: () => void): void {
  const props = { app: t.app, rafs: t.rafs, jobs, heightPx: 480, onOpenTranscribe } as unknown as TranscriptProps
  act(() => {
    render(<Transcript {...props} />)
  })
}

describe('CC-123.4: three-way empty-state discrimination (#49 failure-3)', () => {
  test('CC-123.4: the unit-120 sticky no-speech signal takes precedence — the frozen "No speech detected" copy wins and NEITHER new state renders', async () => {
    if (CHILD) return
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
      const noSpeech = screen.queryByTestId('transcript-no-speech')
      expect(noSpeech, 'the frozen sticky state still owns the pane').not.toBeNull()
      expect(noSpeech?.textContent?.trim(), 'the frozen canned sentence stays exact').toBe(NO_SPEECH_COPY)
      expect(screen.queryByTestId('transcript-lost'), 'the language-stamped signal must NOT fork the frozen state (precedence — a zero-segment completion stamped the language)').toBeNull()
      expect(screen.queryByTestId('transcript-no-transcript'), 'a completion is never the never-run state').toBeNull()
      expect(screen.queryAllByTestId('transcript-row'), '0 segments → 0 rows').toHaveLength(0)
      expect(redaction.settle().clean, 'canned copy only — nothing content-derived renders or logs').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-123.4: a language-stamped project with zero blocks renders `transcript-lost` — honest canned copy offering the re-run action, never the never-run state', async () => {
    if (CHILD) return
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: lostProject() })
      const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache() })
      mountTranscript(t, jobs)
      const lost = screen.queryByTestId('transcript-lost')
      expect(lost, '#49 failure-3: the lost state must exist on a stable testid — "not transcribed yet" is indistinguishable from "transcript lost"').not.toBeNull()
      expect(lost?.closest('[data-testid=transcript-panel]'), 'the state lives in the transcript pane').not.toBeNull()
      const copy = lost?.textContent?.trim() ?? ''
      expect(copy.length, 'the lost state carries canned copy').toBeGreaterThan(0)
      expect(copy, 'the copy offers the re-run action (FR-123.5 — honest for BOTH readings: run never completed / blocks later deleted; builder pins the final wording)').toMatch(/again|re-?run/i)
      expect(screen.queryByTestId('transcript-no-transcript'), 'lost ≠ never-run — the two states never co-render').toBeNull()
      expect(screen.queryByTestId('transcript-no-speech'), 'no completion signal — the frozen state stays out').toBeNull()
      expect(screen.queryAllByTestId('transcript-row'), '0 committed blocks').toHaveLength(0)
      expect(redaction.settle().clean, 'canned copy only, never project-derived strings (SECURITY-03)').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-123.4: a never-run project (language null) renders `transcript-no-transcript` with the pinned copy, and the CTA fires the open-transcribe callback', async () => {
    if (CHILD) return
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: noTranscriptProject() })
      const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache() })
      let opened = 0
      mountTranscript(
        t,
        jobs,
        () => {
          opened += 1
        },
      )
      const state = screen.queryByTestId('transcript-no-transcript')
      expect(state, 'the never-run state must exist on a stable testid').not.toBeNull()
      expect(state?.closest('[data-testid=transcript-panel]'), 'the state lives in the transcript pane').not.toBeNull()
      expect(state?.textContent ?? '', 'the pinned canned copy (FR-123.5)').toContain(NO_TRANSCRIPT_COPY)
      const ctaButton = screen.queryByTestId('transcript-open-transcribe')
      expect(ctaButton, 'the actionable CTA renders in the never-run state').not.toBeNull()
      expect(ctaButton?.tagName, 'the CTA is a button').toBe('BUTTON')
      act(() => ctaButton?.click())
      expect(opened, 'the click reaches the Workbench popover wiring (setPopoverOpen(true) at L5)').toBe(1)
      expect(screen.queryByTestId('transcript-lost'), 'never-run ≠ lost').toBeNull()
      expect(screen.queryAllByTestId('transcript-row'), '0 committed blocks').toHaveLength(0)
      expect(redaction.settle().clean, 'canned copy only (SECURITY-03)').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-123.4: no project open renders NONE of the new states — the pane contract is unchanged', async () => {
    if (CHILD) return
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      // The production composition root omits `initialProject` — a fresh app
      // carries NO project (history.ts:138), exactly the null-project pane.
      const rafs = createFakeRafs(0)
      const app = createEditorApp({ clock: createFakeClock(1_730_000_000_000), rafs })
      const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache() })
      mountTranscript({ app, rafs } as unknown as TestApp, jobs)
      expect(screen.queryByTestId('transcript-lost'), 'no project → no lost state').toBeNull()
      expect(screen.queryByTestId('transcript-no-transcript'), 'no project → no never-run state').toBeNull()
      expect(screen.queryByTestId('transcript-no-speech'), 'no project → no frozen state either').toBeNull()
      expect(redaction.settle().clean, 'nothing renders, nothing logs').toBe(true)
      app.dispose()
    } finally {
      redaction.restore()
    }
  })
})