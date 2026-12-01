// CC-101.3 / CC-101.4 / FR-2.0.6 (L1, node): the jobs slice over an
// injected EnginePort double — capability + tierNotice state (tier chip
// source, US-2.0.3), popover model options (registry × cache), the exact
// startTranscribe request sequence (loadModel device by tier, transcribe at
// 16 kHz with the language verbatim, one diarize request on the SAME jobId
// when enabled, align vs replace), engine-event folding (progress, streaming
// segments, done/error) and cancel. The L2 half is the frozen
// tests/unit/workbench/transcribe-popover.test.tsx.
import { describe, expect, test, vi } from 'vitest'
import { createJobsStore, defaultModelForTier } from './jobs'
import type { EnginePort, ModelCachePort } from './jobs'
import type { AsrEvent, AsrRequest, DiarizeEvent, DiarizeRequest, MediaEvent, MediaRequest, ModelId } from '../engine/protocol'

const CACHED_MODEL: ModelId = 'whisper-base_timestamped@608c49e6'
const UNCACHED_MODEL: ModelId = 'whisper-small_timestamped@65caa70f'

function createEngineDouble(options?: { diarLane?: boolean }): {
  engine: EnginePort
  mediaRequests: MediaRequest[]
  asrRequests: AsrRequest[]
  diarizeRequests: DiarizeRequest[]
  emitAsr: (event: AsrEvent) => void
  emitMedia: (event: MediaEvent) => void
  emitDiar: (event: DiarizeEvent) => void
  emitBootFailure: (source: string) => void
} {
  const mediaRequests: MediaRequest[] = []
  const asrRequests: AsrRequest[] = []
  const diarizeRequests: DiarizeRequest[] = []
  const mediaListeners: ((event: MediaEvent) => void)[] = []
  const asrListeners: ((event: AsrEvent) => void)[] = []
  const diarListeners: ((event: DiarizeEvent) => void)[] = []
  const bootListeners: ((source: string) => void)[] = []
  const engine: EnginePort = {
    postMedia: (request) => {
      mediaRequests.push(request)
    },
    postAsr: (request) => {
      asrRequests.push(request)
    },
    postDiarize: (request) => {
      diarizeRequests.push(request)
    },
    onMediaEvent: (listener) => {
      mediaListeners.push(listener)
      return () => {
        const index = mediaListeners.indexOf(listener)
        if (index >= 0) mediaListeners.splice(index, 1)
      }
    },
    onAsrEvent: (listener) => {
      asrListeners.push(listener)
      return () => {
        const index = asrListeners.indexOf(listener)
        if (index >= 0) asrListeners.splice(index, 1)
      }
    },
    dispose: () => {
      mediaListeners.length = 0
      asrListeners.length = 0
      diarListeners.length = 0
    },
  }
  // unit-09 (FR-09.1/.4): the diar lane is opt-in so the frozen non-diarize
  // pins keep their byte-identical lane-less behaviour; when live, the slice
  // arms the sub-job and folds the diarize worker's model:* / job:* /
  // diar:frames through handleDiarizeEvent (the third per-channel fan-out).
  if (options?.diarLane) {
    engine.onDiarizeEvent = (listener) => {
      diarListeners.push(listener)
      return () => {
        const index = diarListeners.indexOf(listener)
        if (index >= 0) diarListeners.splice(index, 1)
      }
    }
    engine.isDiarLaneQuiet = () => false
    engine.onBootFailure = (listener) => {
      bootListeners.push(listener)
      return () => {
        const index = bootListeners.indexOf(listener)
        if (index >= 0) bootListeners.splice(index, 1)
      }
    }
  }
  return {
    engine,
    mediaRequests,
    asrRequests,
    diarizeRequests,
    emitAsr: (event) => {
      for (const listener of [...asrListeners]) listener(event)
    },
    emitMedia: (event) => {
      for (const listener of [...mediaListeners]) listener(event)
    },
    emitDiar: (event) => {
      for (const listener of [...diarListeners]) listener(event)
    },
    emitBootFailure: (source) => {
      for (const listener of [...bootListeners]) listener(source)
    },
  }
}

function createModelCache(cached: readonly ModelId[] = []): ModelCachePort {
  return { listCached: () => Promise.resolve([...cached]) }
}

function ofTag<T extends { t: string }>(requests: readonly T[], tag: string): T[] {
  return requests.filter((request) => request.t === tag)
}

describe('CC-101.4: capability seam — tier chip + notice state (US-2.0.3)', () => {
  test('CC-101.4: setCapability stores the snapshot and setTierNotice sets/clears the tooltip source', () => {
    const { engine } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    expect(jobs.getState().capability).toBeNull()
    jobs.setCapability({ tier: 'T4', reasons: ['NO_WASM_SIMD'] })
    expect(jobs.getState().capability).toEqual({ tier: 'T4', reasons: ['NO_WASM_SIMD'] })
    const notice = { code: 'TIER_DOWNGRADE' as const, params: { from: 'T1', to: 'T2' } }
    jobs.setTierNotice(notice)
    expect(jobs.getState().tierNotice).toEqual(notice)
    jobs.setTierNotice(null)
    expect(jobs.getState().tierNotice).toBeNull()
  })

  test('FR-2.0.6: `notice` events from either worker channel accumulate', () => {
    const { engine, emitAsr, emitMedia } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    emitAsr({ t: 'notice', notice: { code: 'TIER_DOWNGRADE' } })
    emitMedia({ t: 'notice', notice: { code: 'WORKER_RECYCLED' } })
    expect(jobs.getState().notices.map((notice) => notice.code)).toEqual(['TIER_DOWNGRADE', 'WORKER_RECYCLED'])
  })
})

describe('CC-101.3: startTranscribe dispatches the exact job payload (US-2.0.4)', () => {
  test('CC-101.3: T1 → webgpu; loadModel then transcribe at 16 kHz with the language verbatim; diarize OFF posts none', () => {
    const { engine, asrRequests, diarizeRequests } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    jobs.setCapability({ tier: 'T1', reasons: [] })
    jobs.startTranscribe({ language: 'en', modelId: UNCACHED_MODEL, diarize: false, mode: 'replace' })

    const loaded = ofTag(asrRequests, 'loadModel')[0]
    expect(loaded?.t).toBe('loadModel')
    if (loaded?.t === 'loadModel') {
      expect(loaded.model).toBe(UNCACHED_MODEL)
      expect(loaded.device, 'T1 → webgpu').toBe('webgpu')
    }
    const transcribed = ofTag(asrRequests, 'transcribe')[0]
    expect(transcribed?.t).toBe('transcribe')
    if (transcribed?.t === 'transcribe') {
      expect(transcribed.language).toBe('en')
      expect(transcribed.sampleRate).toBe(16000)
      expect(typeof transcribed.jobId).toBe('string')
    }
    expect(jobs.getState().running?.kind).toBe('transcribe')
    expect(diarizeRequests.length).toBe(0)
  })

  test('CC-101.3: T2 → wasm; diarize ON posts exactly one diarize request on the SAME jobId', () => {
    const { engine, asrRequests, diarizeRequests } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    jobs.setCapability({ tier: 'T2', reasons: [] })
    jobs.startTranscribe({ language: null, modelId: CACHED_MODEL, diarize: true, mode: 'replace' })

    const loaded = ofTag(asrRequests, 'loadModel')[0]
    if (loaded?.t === 'loadModel') expect(loaded.device, 'non-T1 → wasm').toBe('wasm')
    const transcribed = ofTag(asrRequests, 'transcribe')[0]
    expect(transcribed?.t).toBe('transcribe')
    if (transcribed?.t === 'transcribe') {
      expect(transcribed.language, 'auto-detect passes null verbatim').toBeNull()
      // unit-09 (FR-09.1, #69): the diar lane now also receives the protocol's
      // `{ t: 'loadModels' }` post (the MODEL_UNLOADED root cause) — "exactly
      // one diarize request" counts the DIARIZE requests, not the lane's posts.
      const diarized = ofTag(diarizeRequests, 'diarize')[0]
      expect(diarized?.t).toBe('diarize')
      if (diarized?.t === 'diarize') {
        expect(diarized.jobId, 'same job, one pcm tee').toBe(transcribed.jobId)
        expect(diarized.sampleRate).toBe(16000)
      }
      expect(ofTag(diarizeRequests, 'diarize').length).toBe(1)
    }
  })

  test('CC-101.3: align keeps the imported track — running.kind is align and ASR still runs', () => {
    const { engine, asrRequests } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    jobs.startTranscribe({ language: 'fr', modelId: CACHED_MODEL, diarize: false, mode: 'align' })
    expect(jobs.getState().running?.kind).toBe('align')
    expect(ofTag(asrRequests, 'transcribe').length).toBe(1)
  })

  test('FR-2.0.6: cancel posts cancellations on every channel and clears the running job', () => {
    const { engine, asrRequests, mediaRequests, diarizeRequests } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    jobs.startTranscribe({ language: null, modelId: CACHED_MODEL, diarize: true, mode: 'replace' })
    const jobId = jobs.getState().running?.jobId
    expect(typeof jobId).toBe('string')
    jobs.cancel()
    expect(jobs.getState().running).toBeNull()
    expect(ofTag(asrRequests, 'cancel').some((request) => request.t === 'cancel' && request.jobId === jobId)).toBe(true)
    expect(diarizeRequests.some((request) => request.t === 'cancel' && request.jobId === jobId)).toBe(true)
    expect(mediaRequests.some((request) => request.t === 'cancel' && request.jobId === jobId)).toBe(true)
    jobs.cancel()
    expect(ofTag(asrRequests, 'cancel').length, 'cancel with no running job is a no-op').toBe(1)
  })
})

describe('FR-2.0.6: engine events fold into the jobs slice (mocked worker)', () => {
  test('FR-2.0.6: job:progress → progress; job:segments accumulate sorted by start', () => {
    const { engine, emitAsr } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    emitAsr({ t: 'job:progress', jobId: 'job-a', processedSec: 60, totalSec: 120 })
    expect(jobs.getState().progress).toEqual({ processedSec: 60, totalSec: 120 })

    emitAsr({ t: 'job:segments', jobId: 'job-a', segments: [{ start: 4, end: 5, text: 'b', words: [] }] })
    emitAsr({
      t: 'job:segments',
      jobId: 'job-a',
      segments: [
        { start: 0, end: 1, text: 'a', words: [] },
        { start: 2, end: 3, text: 'c', words: [] },
      ],
    })
    expect(jobs.getState().segments.map((segment) => segment.start)).toEqual([0, 2, 4])
  })

  test('FR-2.0.6: job:done clears only the matching running job; job:error records and clears', () => {
    const { engine, emitAsr } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    jobs.startTranscribe({ language: null, modelId: CACHED_MODEL, diarize: false, mode: 'replace' })
    const jobId = jobs.getState().running?.jobId as string

    emitAsr({ t: 'job:done', jobId: 'other-job' })
    expect(jobs.getState().running, 'a foreign jobId must not clear the running job').not.toBeNull()
    emitAsr({ t: 'job:done', jobId })
    expect(jobs.getState().running).toBeNull()

    jobs.startTranscribe({ language: null, modelId: CACHED_MODEL, diarize: false, mode: 'replace' })
    const second = jobs.getState().running?.jobId as string
    emitAsr({ t: 'job:error', jobId: second, error: { code: 'GPU_OOM', retryable: true } })
    expect(jobs.getState().error).toEqual({ code: 'GPU_OOM', retryable: true })
    expect(jobs.getState().running).toBeNull()
  })

  test('FR-2.0.6: a new start resets progress/segments/error from the previous run', () => {
    const { engine, emitAsr } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    emitAsr({ t: 'job:progress', jobId: 'job-a', processedSec: 1, totalSec: 2 })
    emitAsr({ t: 'job:segments', jobId: 'job-a', segments: [{ start: 0, end: 1, text: 'stale', words: [] }] })
    emitAsr({ t: 'job:error', jobId: 'job-a', error: { code: 'NETWORK', retryable: true } })
    jobs.startTranscribe({ language: null, modelId: CACHED_MODEL, diarize: false, mode: 'replace' })
    const state = jobs.getState()
    expect(state.progress).toBeNull()
    expect(state.segments).toEqual([])
    expect(state.error).toBeNull()
  })
})

describe('CC-101.3: popover model options derive from the registry × cache (US-2.0.4)', () => {
  test('CC-101.3: modelOptions list registry models with size labels, language tags and cache-derived offlineReady', async () => {
    const { engine } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache([CACHED_MODEL]) })
    await vi.waitFor(() => expect(jobs.getState().modelOptions.length, 'async cache hydrate lands options').toBeGreaterThan(0))
    const options = jobs.getState().modelOptions
    const cached = options.find((option) => option.id === CACHED_MODEL)
    const uncached = options.find((option) => option.id === UNCACHED_MODEL)
    expect(cached, 'registry model listed').toBeTruthy()
    expect(uncached, 'registry model listed').toBeTruthy()
    expect(cached?.offlineReady, 'cached → offline-ready badge source').toBe(true)
    expect(uncached?.offlineReady).toBe(false)
    expect(cached?.sizeLabel, 'human size label from registry approxBytes').toMatch(/\d+(\.\d+)? (B|MB|GB)/)
    expect(Array.isArray(cached?.languages)).toBe(true)
  })
})

describe('CC-101.3: model download confirmation gate (FR-2.0.2, unit-03 seam)', () => {
  test('CC-101.3: model:confirm-required arms pendingConfirmDownload; confirmModelDownload posts and clears it', () => {
    const { engine, asrRequests, emitAsr } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache([CACHED_MODEL]) })
    jobs.setCapability({ tier: 'T1', reasons: [] })
    jobs.startTranscribe({ language: null, modelId: UNCACHED_MODEL, diarize: false, mode: 'replace' })
    expect(jobs.getState().pendingConfirmDownload, 'Start is not gated by the store — the engine answers').toBeNull()

    emitAsr({ t: 'model:confirm-required', model: UNCACHED_MODEL, bytes: 460_000_000 })
    expect(jobs.getState().pendingConfirmDownload, 'the > 100 MB gate arms the confirmation').toEqual({ model: UNCACHED_MODEL, bytes: 460_000_000 })

    jobs.confirmModelDownload(UNCACHED_MODEL)
    const confirmed = ofTag(asrRequests, 'confirmDownload')[0]
    expect(confirmed?.t, 'confirmDownload reaches the engine').toBe('confirmDownload')
    if (confirmed?.t === 'confirmDownload') expect(confirmed.model).toBe(UNCACHED_MODEL)
    expect(jobs.getState().pendingConfirmDownload, 'confirming disarms').toBeNull()
  })

  test('CC-101.3: a fresh startTranscribe clears a stale confirmation', () => {
    const { engine, emitAsr } = createEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: createModelCache() })
    emitAsr({ t: 'model:confirm-required', model: UNCACHED_MODEL, bytes: 460_000_000 })
    expect(jobs.getState().pendingConfirmDownload).not.toBeNull()
    jobs.startTranscribe({ language: null, modelId: CACHED_MODEL, diarize: false, mode: 'replace' })
    expect(jobs.getState().pendingConfirmDownload, 'no stale confirm dialog across runs').toBeNull()
  })

  test('CC-101.3: defaultModelForTier maps the tiers to the registry spike defaults with a T1 fallback', () => {
    expect(defaultModelForTier('T1')).toBe('whisper-base_timestamped@608c49e6')
    expect(defaultModelForTier('T2')).toBe('sherpa-zipformer-en-int8@11a70a47')
    expect(defaultModelForTier('T3')).toBe('cactus-whistle@b358ddad')
    expect(defaultModelForTier('T4'), 'T4 (blocked) still yields a usable id — never throws').toBe('whisper-base_timestamped@608c49e6')
    expect(defaultModelForTier(null)).toBe('whisper-base_timestamped@608c49e6')
  })
})

describe('unit-09: diar-lane sub-job fold (FR-09.1/.2/.4/.6)', () => {
  // A live diarize lane (opt-in double) + a diarize run. The slice arms the
  // sub-job on dispatch (FR-09.1) and folds the worker's model:* / job:* /
  // diar:frames through handleDiarizeEvent; the run terminal is the diar
  // sub-job's terminal too (FR-09.2/.6) and every honest failure path owns a
  // coded chip (FR-09.4) instead of a silent all-Speaker 1.
  function startDiarRun(): {
    emitAsr: (event: AsrEvent) => void
    emitDiar: (event: DiarizeEvent) => void
    emitBootFailure: (source: string) => void
    diarizeRequests: DiarizeRequest[]
    jobs: ReturnType<typeof createJobsStore>
    jobId: string
  } {
    const double = createEngineDouble({ diarLane: true })
    const jobs = createJobsStore({ engine: double.engine, modelCache: createModelCache() })
    jobs.setCapability({ tier: 'T4', reasons: [] })
    jobs.startTranscribe({ language: 'en', modelId: UNCACHED_MODEL, diarize: true, mode: 'replace' })
    const posted = ofTag(double.diarizeRequests, 'diarize')[0]
    expect(posted?.t, 'FR-09.1: a diarize run posts { t:loadModels } then { t:diarize } on the lane').toBe('diarize')
    const jobId = posted?.t === 'diarize' ? posted.jobId : 'no-job'
    return { emitAsr: double.emitAsr, emitDiar: double.emitDiar, emitBootFailure: double.emitBootFailure, diarizeRequests: double.diarizeRequests, jobs, jobId }
  }

  test('CC-09.1: model:ready on the live diar lane marks the sub-job ready', () => {
    const { jobs, emitDiar } = startDiarRun()
    emitDiar({ t: 'model:ready', model: CACHED_MODEL, device: 'wasm' })
    expect(jobs.getState().diar, 'the lane reports model readiness').toEqual({ phase: 'ready', code: null })
  })

  test('CC-09.1: a diarize-lane diar:frames marks the sub-job running', () => {
    const { jobs, emitDiar, jobId } = startDiarRun()
    emitDiar({
      t: 'diar:frames',
      jobId,
      frames: {
        speakers: 2,
        frames: [
          { start: 0, end: 30, speaker: 0, prob: 0.9 },
          { start: 30, end: 60, speaker: 1, prob: 0.95 },
        ],
      },
    })
    expect(jobs.getState().diar, 'frames delivered → running').toEqual({ phase: 'running', code: null })
  })

  test('CC-09.1: a foreign jobId on the diar lane is correlated out (never touches the chip)', () => {
    const { jobs, emitDiar } = startDiarRun()
    emitDiar({ t: 'job:error', jobId: 'foreign-orphan-job', error: { code: 'DIAR_SESSION_LOST', retryable: false } })
    expect(jobs.getState().diar, 'an orphaned lane reply never paints the chip').toBeUndefined()
  })

  test('CC-09.4: a diarize-lane model:error surfaces a coded failure and the failing owner', () => {
    const { jobs, emitDiar } = startDiarRun()
    emitDiar({ t: 'model:error', model: CACHED_MODEL, error: { code: 'MODEL_UNLOADED', retryable: true } })
    expect(jobs.getState().diar).toEqual({ phase: 'failed', code: 'MODEL_UNLOADED' })
    expect(jobs.getState().error?.code).toBe('MODEL_UNLOADED')
    expect(jobs.getState().errorKind, 'the error slot remembers who failed').toBe('transcribe')
  })

  test('CC-09.4: a diar job:error codes the failure and clears the sub-job (post-failure events are no-ops)', () => {
    const { jobs, emitDiar, jobId } = startDiarRun()
    emitDiar({ t: 'job:error', jobId, error: { code: 'DIAR_SESSION_LOST', retryable: false } })
    expect(jobs.getState().diar).toEqual({ phase: 'failed', code: 'DIAR_SESSION_LOST' })
    emitDiar({ t: 'model:ready', model: CACHED_MODEL, device: 'wasm' })
    expect(jobs.getState().diar, 'a dead sub-job never re-arms to ready').toEqual({ phase: 'failed', code: 'DIAR_SESSION_LOST' })
  })

  test('CC-09.1 CC-09.4: a raced MODEL_UNLOADED retries once on the load, then applied frames clear it', () => {
    const { jobs, emitDiar, jobId } = startDiarRun()
    emitDiar({ t: 'job:error', jobId, error: { code: 'MODEL_UNLOADED', retryable: true } })
    expect(jobs.getState().diar, 'the dispatch race keeps the code observable, loading').toEqual({ phase: 'loading', code: null })
    expect(jobs.getState().error?.code).toBe('MODEL_UNLOADED')
    emitDiar({ t: 'model:ready', model: CACHED_MODEL, device: 'wasm' })
    emitDiar({ t: 'model:ready', model: CACHED_MODEL, device: 'wasm' })
    expect(jobs.getState().diar, 'both models up → the re-post runs').toEqual({ phase: 'running', code: null })
  })

  test('CC-09.2: applied frames clear a live transient MODEL_UNLOADED the sub-job raced on', () => {
    const { jobs, emitDiar, jobId } = startDiarRun()
    emitDiar({ t: 'job:error', jobId, error: { code: 'MODEL_UNLOADED', retryable: true } })
    expect(jobs.getState().diar).toEqual({ phase: 'loading', code: null })
    expect(jobs.getState().error?.code).toBe('MODEL_UNLOADED')
    jobs.setDiarAssigned?.()
    expect(jobs.getState().diar, 'commit service applied the frames').toEqual({ phase: 'assigned', code: null })
    expect(jobs.getState().error, 'the disproven transient MODEL_UNLOADED is cleared').toBeNull()
  })

  test('CC-09.4: setDiarFailure owns a worker-silent degenerate result with a code', () => {
    const { jobs } = startDiarRun()
    jobs.setDiarFailure?.('DIAR_SINGLE_CLUSTER')
    expect(jobs.getState().diar, 'no worker error event but an honest chip').toEqual({ phase: 'failed', code: 'DIAR_SINGLE_CLUSTER' })
  })

  test('CC-09.4: a dead diarize lane at boot is a diar chip, never the ASR boot surface', () => {
    const { jobs, emitBootFailure } = startDiarRun()
    emitBootFailure('diarize')
    expect(jobs.getState().diar, 'the chip + code own a dead diar lane').toEqual({ phase: 'failed', code: 'WORKER_BOOT' })
    expect(jobs.getState().bootError, 'the ASR boot-failure surface is untouched by a diar boot death').toBeNull()
  })

  test('CC-09.6: the run terminal is held while the diar lane works and released by its job:done', () => {
    const { jobs, emitAsr, emitDiar, jobId } = startDiarRun()
    emitAsr({ t: 'job:done', jobId, stats: { language: 'en' } })
    expect(jobs.getState().running?.jobId, 'the Start affordance never frees while the lane still works').toBe(jobId)
    emitDiar({ t: 'job:done', jobId })
    expect(jobs.getState().running, 'the diar lane terminal releases the hold').toBeNull()
  })

  test('CC-09.7: cancel kills the diar sub-job (diarize cancel + chip cleared)', () => {
    const { jobs, diarizeRequests, jobId } = startDiarRun()
    jobs.cancel()
    expect(
      diarizeRequests.some((request) => request.t === 'cancel' && request.jobId === jobId),
      'the diarize lane gets the same cancel triple',
    ).toBe(true)
    expect(jobs.getState().diar, 'no chip survives a cancelled run').toBeUndefined()
    expect(jobs.getState().running).toBeNull()
  })
})
