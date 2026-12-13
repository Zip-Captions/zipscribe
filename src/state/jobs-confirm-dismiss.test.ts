// Issue #134 (option 2 leg): the > 100 MB confirm dialog must never outlive
// the question it asked. Repro (owner, 2026-12-13): with an empty browser
// cache but a serving same-origin mirror, the worker arms
// `model:confirm-required` ("211 MB downloads on first use"), the load
// completes from the mirror in ~2 s, and the dialog stayed on screen for the
// ENTIRE run — `pendingConfirmDownload` was cleared only at startTranscribe
// and cancel, never on `model:ready`. The fix: the gate-owner load completing
// (`model:ready` for the armed model) answers the question — clear it.
//
// L1 (node): the jobs slice over the injected EnginePort double — same harness
// shape as the frozen jobs.test.ts CC-101.3 block. Additive-only: no frozen
// file touched.
import { describe, expect, test } from 'vitest'
import { createJobsStore } from './jobs'
import type { EnginePort, ModelCachePort } from './jobs'
import type { AsrEvent, AsrRequest, DiarizeRequest, MediaEvent, MediaRequest, ModelId } from '../engine/protocol'

const ARMED_MODEL: ModelId = 'whisper-small_timestamped@65caa70f'
const OTHER_MODEL: ModelId = 'whisper-base_timestamped@608c49e6'

function createEngineDouble(): {
  engine: EnginePort
  emitAsr: (event: AsrEvent) => void
} {
  const asrListeners: ((event: AsrEvent) => void)[] = []
  const engine: EnginePort = {
    postMedia: (_request: MediaRequest) => undefined,
    postAsr: (_request: AsrRequest) => undefined,
    postDiarize: (_request: DiarizeRequest) => undefined,
    onMediaEvent: (_listener: (event: MediaEvent) => void) => () => undefined,
    onAsrEvent: (listener) => {
      asrListeners.push(listener)
      return () => {
        const index = asrListeners.indexOf(listener)
        if (index >= 0) asrListeners.splice(index, 1)
      }
    },
    dispose: () => {
      asrListeners.length = 0
    },
  }
  return {
    engine,
    emitAsr: (event) => {
      for (const listener of [...asrListeners]) listener(event)
    },
  }
}

function createModelCache(cached: readonly ModelId[] = []): ModelCachePort {
  return { listCached: () => Promise.resolve([...cached]) }
}

function armedJobs(): { jobs: ReturnType<typeof createJobsStore>; emitAsr: (event: AsrEvent) => void } {
  const { engine, emitAsr } = createEngineDouble()
  const jobs = createJobsStore({ engine, modelCache: createModelCache() })
  emitAsr({ t: 'model:confirm-required', model: ARMED_MODEL, bytes: 591_000_000 })
  expect(jobs.getState().pendingConfirmDownload).not.toBeNull()
  return { jobs, emitAsr }
}

describe('#134: the armed download confirmation cannot outlive the load it interrupted', () => {
  test('#134: model:ready for the armed model clears the confirmation (the question is answered)', () => {
    const { jobs, emitAsr } = armedJobs()
    emitAsr({ t: 'model:ready', model: ARMED_MODEL, device: 'webgpu' })
    expect(jobs.getState().pendingConfirmDownload, 'the load completed — the dialog must not linger over the run').toBeNull()
  })

  test('#134: model:ready for a DIFFERENT model leaves the confirmation armed (still unanswered)', () => {
    const { jobs, emitAsr } = armedJobs()
    emitAsr({ t: 'model:ready', model: OTHER_MODEL, device: 'webgpu' })
    expect(jobs.getState().pendingConfirmDownload?.model, 'a foreign model completing answers nothing').toBe(ARMED_MODEL)
  })

  test('#134: model:error keeps the confirmation armed (a failed load is a retryable question, not an answer)', () => {
    const { jobs, emitAsr } = armedJobs()
    emitAsr({ t: 'model:error', model: ARMED_MODEL, error: { code: 'NETWORK', retryable: true, detail: 'download_failed' } })
    expect(jobs.getState().pendingConfirmDownload?.model, 'the retry is still owed the confirm').toBe(ARMED_MODEL)
  })

  test('#134: a fresh startTranscribe still clears any armed confirmation (frozen CC-101.3 shape unchanged)', () => {
    const armed = armedJobs()
    armed.jobs.startTranscribe({ language: null, modelId: ARMED_MODEL, diarize: false, mode: 'replace' })
    expect(armed.jobs.getState().pendingConfirmDownload).toBeNull()
  })
})
