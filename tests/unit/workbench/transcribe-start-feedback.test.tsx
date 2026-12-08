// CC-120.1/.2/.4/.5 (L2, jsdom): the [RULING] Start-feedback contract of
// unit-120 (#50 residual b) — an ACCEPTED Start (running null→non-null, no
// pending download-confirm gate) closes the Transcribe popover and the status
// bar carries the run; a FAILED Start (broken shell → WORKER_BOOT, offline +
// uncached model → the coded fast-fail) keeps the popover open with the CODE
// inline (codes-only, never `detail` — SECURITY-03); the >100 MB confirm gate
// is NOT an acceptance. The frozen unit-101 mount (fake engine port — the
// FR-2.0.6 injectable seam) runs the REAL Workbench + jobs slice, so the
// close-on-accepted effect is exercised against the real store transitions.
//
// RED (before the builder): the popover stays open on an accepted Start —
// #50's "popup does not close". The failure-side legs pin the contract the
// close-on-accepted change must not regress (req 1–2 surfaces, verified
// 2026-12-06 — do NOT rebuild them).
//
// SECURITY-03: every asserted string is a code, a number or canned copy — no
// transcript/caption text, no file names, no `detail` strings.
// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { act } from 'react'
import { mountWorkbench } from './helpers/mount'
import { markServiceWorkerInstallBroken } from '@state/jobs'
import { CANARY_MARKER, createRedactionSpy } from '../../../src/test-support/redaction'

/** The CI tiny row (models/eval-registry.json) — the popover's real option. */
const TINY_ID = 'whisper-tiny_timestamped@51724429'
const CONFIRM_BYTES = 125_000_000

/** Coded, codes-only copy (SECURITY-03): an uppercase code token, no prose. */
const CODE_ONLY = /^[A-Z][A-Z0-9_]*$/u

afterEach(cleanup)

describe('CC-120.1: an accepted Start closes the Transcribe popover; the status bar carries the run', () => {
  test('CC-120.1: Start with no pending download-confirm gate is ACCEPTED → the popover closes (#50 residual b — RED before the builder: the popover stays open)', async () => {
    const { jobs } = await mountWorkbench({ project: {} })
    fireEvent.click(screen.getByTestId('transcribe-button'))
    expect(screen.getByTestId('transcribe-popover'), 'precondition: the popover is open').toBeTruthy()
    fireEvent.click(screen.getByTestId('transcribe-start-button'))
    // [RULING] 1: acceptance = `running` null→non-null with no pending confirm.
    // The observable contract is fixed: after an accepted Start the popover
    // is GONE (the mechanism — effect or close callback — is the builder's).
    await waitFor(() => expect(screen.queryByTestId('transcribe-popover'), 'an accepted Start closes the popover — #50: Start never stays inert-silent').toBeNull(), { timeout: 2_000 })
    expect(jobs.getState().running, 'the job is running after acceptance').not.toBeNull()
  })

  test('CC-120.1: the accepted run is carried by the status bar — phase label + printed percent + mirrored progressbar (unit-114 machine, unchanged by this unit)', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    fireEvent.click(screen.getByTestId('transcribe-button'))
    fireEvent.click(screen.getByTestId('transcribe-start-button'))
    const jobId = jobs.getState().running?.jobId
    expect(jobId, 'precondition: the job is running after acceptance').not.toBeNull()
    act(() => {
      engine.emitAsr({ t: 'job:progress', jobId: jobId!, processedSec: 60, totalSec: 120 })
    })
    const status = screen.getByTestId('status-bar')
    expect(status.textContent, 'the status bar carries the phase label (unit-114 phase machine — unchanged by this unit)').toMatch(/transcribing/u)
    expect(status.textContent, 'the status bar carries the printed percent').toMatch(/50\s?%/u)
    expect(screen.getByTestId('job-progressbar').getAttribute('aria-valuenow'), 'the progressbar mirrors the printed percent (unit-114 status/aria alignment)').toBe('50')
  })

  test('CC-120.1: the >100 MB model-download-confirm gate is NOT an acceptance — the popover stays open through the gate ([RULING] 1)', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    // The scripted worker answers the load with the unit-03 gate — folded
    // synchronously by the fake port during the Start dispatch, exactly the
    // store state a pending gate produces.
    engine.respondToAsr('loadModel', (request) => [{ t: 'model:confirm-required', model: request.t === 'loadModel' ? request.model : TINY_ID, bytes: CONFIRM_BYTES }])
    fireEvent.click(screen.getByTestId('transcribe-button'))
    fireEvent.click(screen.getByTestId('transcribe-start-button'))
    expect(jobs.getState().pendingConfirmDownload?.bytes, 'the scripted gate folded into the store').toBe(CONFIRM_BYTES)
    expect(screen.getByTestId('model-download-confirm'), 'the confirm gate renders').toBeTruthy()
    // Give any close-on-accepted effect its render/effect cycles — with the
    // gate pending the job has NOT started, so the popover MUST survive.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(screen.getByTestId('transcribe-popover'), 'the confirm gate is NOT an acceptance — the job has not started ([RULING] 1)').toBeTruthy()
  })
})

describe('CC-120.2: a failed Start keeps the popover open with the coded reason inline', () => {
  test('CC-120.2: offline + uncached model → Start fast-fails coded: the popover stays open and popover-error carries the CODE only (never detail), within 2 s', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false })
    try {
      const { jobs } = await mountWorkbench({ project: {}, cachedModels: [] })
      // The preflight reads the hydrated `modelOptions.offlineReady` fallback —
      // wait for hydration so the fast-fail is deterministic, not a race.
      await waitFor(() => expect(jobs.getState().modelOptions.length, 'the registry rows hydrated (offlineReady truth)').toBeGreaterThan(0))
      fireEvent.click(screen.getByTestId('transcribe-button'))
      fireEvent.click(screen.getByTestId('transcribe-start-button'))
      await waitFor(() => expect(jobs.getState().running, 'the fast-fail frees the Start affordance — never a hang').toBeNull(), { timeout: 2_000 })
      await waitFor(() => expect(jobs.getState().error, 'the coded fast-fail folded').not.toBeNull(), { timeout: 2_000 })
      expect(jobs.getState().notices.some((notice) => notice.code === 'OFFLINE_MODEL_MISSING'), 'the honest offline fast-fail notice fired (FR-204.2)').toBe(true)
      expect(jobs.getState().statusPhase?.phase, 'the fast-fail is a failed terminal state — never a visibly downloading hang').toBe('failed')
      expect(screen.getByTestId('transcribe-popover'), 'a failed Start keeps the popover open ([RULING] 2)').toBeTruthy()
      const codeSlot = screen.getByTestId('popover-error')
      expect(codeSlot.textContent?.trim(), 'the code slot carries the EngineError CODE').toMatch(CODE_ONLY)
      expect(codeSlot.textContent, 'never the detail string (SECURITY-03)').not.toMatch(/offline_model_missing/iu)
    } finally {
      Object.defineProperty(navigator, 'onLine', { configurable: true, value: true })
    }
  })
})

describe('CC-120.5: SECURITY-03 across the feedback surfaces — codes, numbers and canned copy only', () => {
  test('CC-120.5: accepted → streaming → completed carries no transcript text, no file names and no detail strings on the status bar, the popover code slots or the console', async () => {
    const spy = createRedactionSpy()
    try {
      const { engine, jobs } = await mountWorkbench({ project: {} })
      fireEvent.click(screen.getByTestId('transcribe-button'))
      fireEvent.click(screen.getByTestId('transcribe-start-button'))
      const jobId = jobs.getState().running?.jobId
      expect(jobId, 'precondition: the job is running').not.toBeNull()
      act(() => {
        engine.emitAsr({ t: 'job:progress', jobId: jobId!, processedSec: 30, totalSec: 120 })
      })
      // The canary rides the engine seam exactly like the frozen streaming
      // pins — content flows through the store, but it must NEVER reach a
      // feedback surface or a console channel.
      act(() => {
        engine.emitAsr({
          t: 'job:segments',
          jobId: jobId!,
          segments: [{ start: 0, end: 1.5, text: CANARY_MARKER, words: [{ text: CANARY_MARKER, start: 0, end: 1.5 }] }],
        })
      })
      act(() => {
        engine.emitAsr({ t: 'job:done', jobId: jobId!, stats: { language: 'en' } })
      })
      expect(jobs.getState().statusPhase?.phase, 'the completion is the announced sticky terminal').toBe('completed')
      const surfaces: string[] = [screen.getByTestId('status-bar').textContent ?? '']
      const popoverError = screen.queryByTestId('popover-error')
      if (popoverError !== null) surfaces.push(popoverError.textContent ?? '')
      const jobError = screen.queryByTestId('job-error')
      if (jobError !== null) surfaces.push(jobError.textContent ?? '')
      for (const text of surfaces) {
        expect(text, 'no canary transcript text on any feedback surface').not.toContain(CANARY_MARKER)
        expect(text, 'no file name on any feedback surface').not.toMatch(/\.(mp4|m4a|wav|mp3|mov|mka|flac)\b/iu)
        expect(text, 'no detail strings on any feedback surface').not.toMatch(/offline_model_missing|language_required/iu)
      }
      const verdict = spy.settle()
      expect(verdict.leaks, 'canary never reaches a console channel (SECURITY-03)').toEqual([])
    } finally {
      spy.restore()
    }
  })
})

// LAST describe in the file: `markServiceWorkerInstallBroken` is module-global
// and idempotent with no reset — every test that starts a job must run BEFORE
// it (vitest isolates module state per test file).
describe('CC-120.2, CC-120.4: broken-shell Start — the req-1 regression gap leg (the flag path had no direct leg) + the failed-Start pin', () => {
  test('CC-120.2, CC-120.4: a broken shell (failed SW install) surfaces coded WORKER_BOOT AT Start — the popover stays open with the code inline, the run is freed and Start stays retryable', async () => {
    markServiceWorkerInstallBroken()
    const { jobs } = await mountWorkbench({ project: {} })
    fireEvent.click(screen.getByTestId('transcribe-button'))
    fireEvent.click(screen.getByTestId('transcribe-start-button'))
    await waitFor(() => expect(jobs.getState().bootError, 'the broken shell folds into the coded status at Start (jobs.ts surfaceBrokenShell)').toBe('WORKER_BOOT'), { timeout: 2_000 })
    expect(jobs.getState().running, 'a broken shell never yields a running job').toBeNull()
    expect(jobs.getState().statusPhase?.phase, 'the coded failure is a failed terminal state').toBe('failed')
    expect(screen.getByTestId('transcribe-popover'), 'a failed Start keeps the popover open ([RULING] 2)').toBeTruthy()
    expect(screen.getByTestId('popover-error').textContent?.trim(), 'the code slot carries the CODE only (SECURITY-03)').toBe('WORKER_BOOT')
    expect((screen.getByTestId('transcribe-start-button') as HTMLButtonElement).disabled, 'Start is freed for an honest retry (the failure never strands the affordance)').toBe(false)
    const statusText = screen.getByTestId('status-bar').textContent ?? ''
    expect(statusText, 'the status bar carries the failed terminal').toMatch(/failed/u)
    expect(statusText, 'the status bar renders the CODE on the frozen job-error slot (unit-108/114 contract)').toContain('WORKER_BOOT')
    expect(statusText, 'no install/boot-failure PROSE detail on the status bar (SECURITY-03 — codes only)').not.toMatch(/install|service.?worker|broken shell/iu)
  })
})