// ADVERSARY unit-120 — the accepted-Start close effect under hostile
// orderings ([RULING] 1/2, FR-120.1/.2). The effect (Workbench.tsx:939-964)
// keys on the `running` transition with a frame-deferred close, a jobId
// marker ref, a download-confirm gate exemption and an owned-failure
// re-open path. The contract suite pins the static contract; these legs
// attack the RACES and the guard seams it does not cover:
//
//   R-1: the >100 MB gate fires AFTER the close frame was scheduled but
//   BEFORE it lands — the gate is NOT an acceptance in either race ordering;
//   the popover must survive to host the confirmation.
//   R-2: the gate is ANSWERED — the effect must RE-ARM and close again while
//   the job runs (a builder that never re-arms after the gate leaves the
//   popover open forever = #50's inert-silent look).
//   R-3: an OWNED failure (job:error correlating the running job) AFTER the
//   accepted close RE-OPENS the popover with the CODE inline — without the
//   re-open path the close would be final and the failure inert-silent.
//   R-4: an ORPHAN/LATE error (running already null → errorKind null) never
//   re-opens — the discriminator is errorKind, not `error !== null`.
//   R-5: an ALIGN run owns NO dismissal — the kind guard keeps the popover
//   mounted through an align acceptance (the FR-2.0.2/US-2.0.4 pins).
//   R-6: displacement BEFORE the frame lands (a second startTranscribe while
//   job A's close frame is pending) — the close tracks the NEW job; the stale
//   frame must not decide anything.
//   R-7: SECURITY-03 on the re-open surface — the code slot carries the CODE
//   only (never the `detail` token), no canary on the console, the status bar
//   carries codes/numbers only.
//
// Red tests here are FINDINGS; green tests are honest passes. Every leg is
// additive — no existing file is touched.
// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { act } from 'react'
import { mountWorkbench } from '../helpers/mount'
import { CANARY_MARKER, createRedactionSpy } from '../../../../src/test-support/redaction'

/** The CI tiny row (models/eval-registry.json) — the popover's real option. */
const TINY_ID = 'whisper-tiny_timestamped@51724429'
const CONFIRM_BYTES = 125_000_000

/** Coded, codes-only copy (SECURITY-03): an uppercase code token, no prose. */
const CODE_ONLY = /^[A-Z][A-Z0-9_]*$/u

/** A unique, content-free detail token — it must NEVER reach a surface. */
const DETAIL_TOKEN = 'ZZ_DETAIL_TOKEN_7q'

/** Let the frame-deferred close window elapse (jsdom rAF rides ~16 ms timers). */
async function settleFrames(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 60))
  })
}

afterEach(cleanup)

describe('ADVERSARY unit-120 — the close effect vs the download-confirm gate races', () => {
  test('R-1: the gate fires AFTER the close frame was scheduled — the popover survives it in either race ordering ([RULING] 1: the gate is NOT an acceptance)', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    fireEvent.click(screen.getByTestId('transcribe-button'))
    // Start with NO scripted loadModel reply: `running` goes null→non-null
    // with no gate → the effect schedules the frame-deferred close.
    fireEvent.click(screen.getByTestId('transcribe-start-button'))
    const jobId = jobs.getState().running?.jobId
    expect(jobId, 'precondition: the Start was accepted (running set, no gate yet)').not.toBeNull()
    // The gate lands LATE — after the schedule, inside/before the frame's
    // landing. The effect must cancel the pending close (dep change + cleanup)
    // and keep the popover open to host the confirmation.
    act(() => {
      engine.emitAsr({ t: 'model:confirm-required', model: TINY_ID, bytes: CONFIRM_BYTES })
    })
    await settleFrames()
    expect(jobs.getState().pendingConfirmDownload?.bytes, 'the gate is folded into the store').toBe(CONFIRM_BYTES)
    expect(screen.getByTestId('transcribe-popover'), 'R-1: the gate is NOT an acceptance — the popover survives the race and hosts the confirmation ([RULING] 1)').toBeTruthy()
    expect(screen.getByTestId('model-download-confirm'), 'the confirmation renders inside the surviving popover').toBeTruthy()
    expect(jobs.getState().running?.jobId, 'the job is still the accepted one — the gate never started it').toBe(jobId)
  })

  test('R-2: the gate is ANSWERED — the effect re-arms and closes again while the job runs (a stale gate handling would leave the popover open forever)', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    engine.respondToAsr('loadModel', (request) => [{ t: 'model:confirm-required', model: request.t === 'loadModel' ? request.model : TINY_ID, bytes: CONFIRM_BYTES }])
    fireEvent.click(screen.getByTestId('transcribe-button'))
    fireEvent.click(screen.getByTestId('transcribe-start-button'))
    expect(jobs.getState().pendingConfirmDownload?.bytes, 'precondition: the scripted gate folded at dispatch').toBe(CONFIRM_BYTES)
    expect(screen.getByTestId('transcribe-popover'), 'precondition: the popover survives the gate').toBeTruthy()
    // Answer the gate — acceptance is now complete; the close must re-arm.
    fireEvent.click(screen.getByTestId('model-download-confirm-button'))
    expect(jobs.getState().pendingConfirmDownload, 'precondition: the gate cleared').toBeNull()
    await waitFor(() => expect(screen.queryByTestId('transcribe-popover'), 'R-2: confirming an accepted Start closes the popover — [RULING] 1').toBeNull(), { timeout: 2_000 })
    expect(jobs.getState().running?.jobId, 'the job is RUNNING — the close was the acceptance, not a run-end').not.toBeNull()
    expect(jobs.getState().statusPhase?.phase, 'the status bar carries the run (the phase machine, unchanged)').not.toBe('idle')
  })
})

describe('ADVERSARY unit-120 — the owned-failure re-open path and its discriminator', () => {
  test('R-3: an OWNED failure AFTER the accepted close re-opens the popover with the CODE inline — the close is never final', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    fireEvent.click(screen.getByTestId('transcribe-button'))
    fireEvent.click(screen.getByTestId('transcribe-start-button'))
    const jobId = jobs.getState().running?.jobId
    expect(jobId, 'precondition: the job is running').not.toBeNull()
    await waitFor(() => expect(screen.queryByTestId('transcribe-popover'), 'precondition: the accepted close landed').toBeNull(), { timeout: 2_000 })
    // The owned failure: a job:error correlating the RUNNING job (the store
    // stamps errorKind from `running` — this is the owned shape).
    act(() => {
      engine.emitAsr({ t: 'job:error', jobId: jobId!, error: { code: 'SESSION_LOST', retryable: true, detail: `lane died ${DETAIL_TOKEN}` } })
    })
    await settleFrames()
    expect(jobs.getState().running, 'precondition: the owned failure freed the run').toBeNull()
    expect(jobs.getState().error?.code, 'precondition: the coded error folded').toBe('SESSION_LOST')
    expect(screen.getByTestId('transcribe-popover'), 'R-3: an owned failure after the accepted close RE-OPENS the popover — the close is never final (#50: never inert-silent)').toBeTruthy()
    expect(screen.getByTestId('popover-error').textContent?.trim(), 'the code slot carries the CODE only').toBe('SESSION_LOST')
    expect(screen.getByTestId('status-bar').textContent ?? '', 'the status bar carries the failed terminal').toMatch(/failed|SESSION_LOST/u)
  })

  test('R-4: an ORPHAN/LATE error (running already null → errorKind null) never re-opens — the discriminator is errorKind, not error presence', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    fireEvent.click(screen.getByTestId('transcribe-button'))
    fireEvent.click(screen.getByTestId('transcribe-start-button'))
    const jobId = jobs.getState().running?.jobId
    expect(jobId, 'precondition: the job is running').not.toBeNull()
    await waitFor(() => expect(screen.queryByTestId('transcribe-popover'), 'precondition: the accepted close landed').toBeNull(), { timeout: 2_000 })
    // The run ends CLEANLY first — the completion-dismiss posture.
    act(() => {
      engine.emitAsr({ t: 'job:done', jobId: jobId!, stats: { language: 'en' } })
    })
    // THEN a late error for the SAME job arrives with running already null:
    // the store records it but stamps errorKind null (jobs.ts:886
    // `state.running?.kind ?? null`) — the orphan discriminator.
    act(() => {
      engine.emitAsr({ t: 'job:error', jobId: jobId!, error: { code: 'ENGINE_INTERNAL', retryable: false, detail: DETAIL_TOKEN } })
    })
    await settleFrames()
    expect(jobs.getState().error?.code, 'precondition: the late error recorded (the contract: job:error updates state)').toBe('ENGINE_INTERNAL')
    expect(jobs.getState().errorKind, 'precondition: the orphan discriminator — no running job, no kind').toBeNull()
    expect(screen.queryByTestId('transcribe-popover'), 'R-4: an orphan/late error never re-opens the popover — the close stands').toBeNull()
  })
})

describe('ADVERSARY unit-120 — the kind guard and displacement', () => {
  test('R-5: an ALIGN run owns NO dismissal — the popover stays mounted through an align acceptance (the kind guard)', async () => {
    const { jobs } = await mountWorkbench({ project: {} })
    fireEvent.click(screen.getByTestId('transcribe-button'))
    expect(screen.getByTestId('transcribe-popover'), 'precondition: the popover is open').toBeTruthy()
    // Store-level align dispatch (the in-panel Align button is the production
    // caller; the effect keys on the store, so the dispatch is the seam).
    act(() => {
      jobs.startTranscribe({ language: null, modelId: TINY_ID, diarize: false, mode: 'align' })
    })
    expect(jobs.getState().running?.kind, 'precondition: the align job is running').toBe('align')
    await settleFrames()
    expect(screen.getByTestId('transcribe-popover'), 'R-5: an align acceptance owns NO dismissal — the popover stays mounted (FR-2.0.2/US-2.0.4 pins)').toBeTruthy()
    expect(jobs.getState().running?.kind, 'the align run is untouched by the close machinery').toBe('align')
  })

  test('R-6: displacement BEFORE the frame lands — the close tracks the NEW job; the stale frame decides nothing', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    fireEvent.click(screen.getByTestId('transcribe-button'))
    fireEvent.click(screen.getByTestId('transcribe-start-button'))
    const firstJobId = jobs.getState().running?.jobId
    expect(firstJobId, 'precondition: job A is running with its close frame pending').not.toBeNull()
    // Displace A BEFORE the frame lands — startTranscribe posts the SM.4
    // cancel triple and swaps `running` to a fresh job B in one dispatch.
    act(() => {
      jobs.startTranscribe({ language: null, modelId: TINY_ID, diarize: false, mode: 'replace' })
    })
    const secondJobId = jobs.getState().running?.jobId
    expect(secondJobId, 'precondition: job B displaced A').not.toBeNull()
    expect(secondJobId).not.toBe(firstJobId)
    await settleFrames()
    expect(screen.queryByTestId('transcribe-popover'), 'R-6: the accepted close lands for the NEW job — the displaced job A\'s stale frame never decides').toBeNull()
    expect(jobs.getState().running?.jobId, 'the running job is B — the displacement held').toBe(secondJobId)
    // SM.4 (frozen): the displaced job was cancelled on the wire.
    expect(engine.asrRequests.some((request) => request.t === 'cancel' && request.jobId === firstJobId), 'the displaced job A received its cancel (SM.4)').toBe(true)
  })
})

describe('ADVERSARY unit-120 — SECURITY-03 on the re-open surface', () => {
  test('R-7: the re-opened popover carries the CODE only — never the detail token, no canary on the console, the status bar carries codes/numbers only', async () => {
    const spy = createRedactionSpy()
    try {
      const { engine, jobs } = await mountWorkbench({ project: {} })
      fireEvent.click(screen.getByTestId('transcribe-button'))
      fireEvent.click(screen.getByTestId('transcribe-start-button'))
      const jobId = jobs.getState().running?.jobId
      expect(jobId, 'precondition: the job is running').not.toBeNull()
      await waitFor(() => expect(screen.queryByTestId('transcribe-popover'), 'precondition: the accepted close landed').toBeNull(), { timeout: 2_000 })
      // The owned failure carries a canary-flavoured detail string — it must
      // never reach any surface; the code slot is codes-only.
      act(() => {
        engine.emitAsr({ t: 'job:error', jobId: jobId!, error: { code: 'SESSION_LOST', retryable: true, detail: `transcript said ${CANARY_MARKER}` } })
      })
      await settleFrames()
      expect(screen.getByTestId('transcribe-popover'), 'precondition: the owned failure re-opened the popover').toBeTruthy()
      const codeSlot = screen.getByTestId('popover-error').textContent?.trim() ?? ''
      expect(codeSlot, 'the code slot carries the CODE only').toMatch(CODE_ONLY)
      expect(codeSlot, 'never the detail string (SECURITY-03)').not.toContain(DETAIL_TOKEN)
      const surfaces: string[] = [screen.getByTestId('status-bar').textContent ?? '', codeSlot]
      for (const text of surfaces) {
        expect(text, 'no canary transcript text on any feedback surface').not.toContain(CANARY_MARKER)
        expect(text, 'no detail strings on any feedback surface').not.toContain(DETAIL_TOKEN)
        expect(text, 'no file name on any feedback surface').not.toMatch(/\.(mp4|m4a|wav|mp3|mov|mka|flac)\b/iu)
      }
      expect(spy.settle().leaks, 'canary never reaches a console channel (SECURITY-03)').toEqual([])
    } finally {
      spy.restore()
    }
  })
})