// ADVERSARY unit-123 — the transcript empty states under hostile timing
// (#49 failure-3, FR-123.5). The frozen suite (transcript-empty-states.test
// .tsx) pins the three-way discrimination on STABLE projects; these legs
// attack the two gates a plausible wrong implementation would drop:
//   - the `running === null` gate: jobs.ts:1196 stamps `project.language`
//     at Start — BEFORE any block exists. While a fresh run is in flight a
//     language-stamped zero-block project must NOT flash the "lost" state
//     ("the last transcription didn't produce any" is a lie mid-run — the
//     run owns the pane with its streaming rows);
//   - the `blocks.length === 0` gate: a project WITH rows must never carry
//     either sibling state;
//   - the omitted-prop contract: frozen mounts (no `onOpenTranscribe`) click
//     the CTA — the optional-call must not throw;
//   - project identity: the language signal rides the LOADED project, so a
//     `loadProject` switch retires one state and raises the other — a
//     mount-time snapshot of `project.language` would leak the previous
//     project's state across the switch.
// Every leg is a green contract pin; every leg is additive — no existing
// file is touched. SECURITY-03: canary + redaction spy, canned copy only.
// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createTestApp } from '../../editor/helpers/editor-app'
import type { TestApp } from '../../editor/helpers/editor-app'
import { createFakeModelCache, createProbingEngine } from '../../workbench/helpers/fake-engine'
import { createJobsStore } from '@state/jobs'
import { createRedactionSpy } from '../../../../src/test-support/redaction'
import { transcriptProject, transcriptBlocks } from '../helpers/transcript-fixture'
import { installDomStubs } from '../helpers/dom-stubs'
import { Transcript } from '@ui/transcript/Transcript'
import type { TranscriptProps } from '@ui/transcript/Transcript'
import type { Project } from '@engine/model@104'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'

/** The CI tiny row (models/eval-registry.json) — the frozen suites' choice. */
const TINY_ID = 'whisper-tiny_timestamped@51724429'

let currentDom: ReturnType<typeof installDomStubs> | null = null

afterEach(() => {
  cleanup()
  currentDom?.restore()
  currentDom = null
})

/** Never-run shape (language null) — the projects.ts buildProjectFromAsset shape. */
function noTranscriptProject(overrides: Partial<Project> = {}): Project {
  return { ...transcriptProject([]), language: null, captionOrigin: 'none' as const, transcription: 'none' as const, ...overrides }
}

function mountTranscript(t: TestApp, jobs: ReturnType<typeof createJobsStore>, onOpenTranscribe?: () => void): void {
  const props = { app: t.app, rafs: t.rafs, jobs, heightPx: 480, onOpenTranscribe } as unknown as TranscriptProps
  act(() => {
    render(<Transcript {...props} />)
  })
}

describe('CC-123.4 adversarial: the sibling states never lie about timing or identity', () => {
  test('CC-123.4 adversarial: mid-flight — the Start-time language stamp (jobs.ts:1196) must NOT flash the lost state while the run streams (the running gate)', async () => {
    if (CHILD) return
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: noTranscriptProject() })
      const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache(), editorApp: t.app })
      mountTranscript(t, jobs)
      expect(screen.queryByTestId('transcript-no-transcript'), 'precondition: the never-run state owns the pane before Start').not.toBeNull()
      act(() => {
        jobs.startTranscribe({ language: 'en', modelId: TINY_ID, diarize: false, mode: 'replace' })
      })
      expect(jobs.getState().running, 'the run is in flight').not.toBeNull()
      expect(t.app.project.getState().project?.language, 'Start stamped the language BEFORE any block exists (jobs.ts:1196)').toBe('en')
      expect(screen.queryByTestId('transcript-lost'), 'a run in flight is not "the last transcription produced nothing" — no lost-state flash').toBeNull()
      expect(screen.queryByTestId('transcript-no-transcript'), 'the in-flight run retires the never-run state too — the streaming rows own the pane').toBeNull()
      expect(redaction.settle().clean, 'canned copy only').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-123.4 adversarial: a project WITH committed rows renders neither sibling state (the zero-blocks gate)', async () => {
    if (CHILD) return
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: transcriptProject(transcriptBlocks()) })
      const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache() })
      mountTranscript(t, jobs)
      expect(screen.queryByTestId('transcript-lost'), 'rows exist — the lost state must not render beside them').toBeNull()
      expect(screen.queryByTestId('transcript-no-transcript'), 'rows exist — the never-run state must not render beside them').toBeNull()
      const t2 = createTestApp({ project: noTranscriptProject({ blocks: transcriptBlocks(), captionOrigin: 'none' as const }) })
      const jobs2 = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache() })
      mountTranscript(t2, jobs2)
      expect(screen.queryByTestId('transcript-no-transcript'), 'language null WITH rows is not "never run" — the pane shows rows').toBeNull()
      expect(screen.queryByTestId('transcript-lost'), 'language null never renders the lost state').toBeNull()
      expect(redaction.settle().clean, 'canned copy only — the canary stays out of logs').toBe(true)
      t.app.dispose()
      t2.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-123.4 adversarial: the omitted-prop contract — a frozen mount (no onOpenTranscribe) clicking the CTA does not throw', async () => {
    if (CHILD) return
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: noTranscriptProject() })
      const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache() })
      mountTranscript(t, jobs, undefined)
      const cta = screen.queryByTestId('transcript-open-transcribe')
      expect(cta, 'the CTA renders in the never-run state').not.toBeNull()
      // React re-throws event-handler errors via reportError → an `error`
      // event on window, NOT the act() call stack — capture both channels.
      const windowErrors: unknown[] = []
      const onError = (event: Event): void => windowErrors.push(event)
      window.addEventListener('error', onError)
      let threw: unknown = null
      try {
        act(() => cta?.click())
      } catch (error) {
        threw = error
      }
      window.removeEventListener('error', onError)
      expect(threw, 'the optional call never throws on the frozen mounts that omit the prop').toBeNull()
      expect(windowErrors, 'and no error event escapes to window (a missing ?. would surface here)').toEqual([])
      expect(screen.queryByTestId('transcript-no-transcript'), 'the state survives the no-op click').not.toBeNull()
      expect(redaction.settle().clean, 'canned copy only').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

  test('CC-123.4 adversarial: a loadProject switch retires one state and raises the other — the language signal rides the project, never a mount-time snapshot', async () => {
    if (CHILD) return
    const redaction = createRedactionSpy()
    currentDom = installDomStubs()
    try {
      const t = createTestApp({ project: transcriptProject([]) })
      const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache() })
      mountTranscript(t, jobs)
      expect(screen.queryByTestId('transcript-lost'), 'precondition: the language-stamped project shows lost').not.toBeNull()
      act(() => {
        t.app.project.loadProject(noTranscriptProject({ id: 'proj_switch_target' }))
      })
      expect(screen.queryByTestId('transcript-lost'), 'the previous project\'s stamp must not leak across the switch').toBeNull()
      expect(screen.queryByTestId('transcript-no-transcript'), 'the new never-run project raises its own state').not.toBeNull()
      act(() => {
        t.app.project.loadProject({ ...transcriptProject([]), id: 'proj_switch_back' })
      })
      expect(screen.queryByTestId('transcript-no-transcript'), 'switching back retires the never-run state').toBeNull()
      expect(screen.queryByTestId('transcript-lost'), 'the stamped project shows lost again').not.toBeNull()
      expect(redaction.settle().clean, 'canned copy only').toBe(true)
      t.app.dispose()
    } finally {
      redaction.restore()
    }
  })

})