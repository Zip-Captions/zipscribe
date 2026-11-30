// unit-09 (L2, node): the two diarize-lane NO-OPS closed (FR-09.1) plus the
// state-layer fold of a diar `job:error` (CC-09.4 L2 half).
//
//   1. `createWorkerEnginePort` registers NO listener on the diarize worker
//      (engine-port.ts "the diarize/export workers get no listener wiring")
//      — a `diar:frames`/`job:error` from the diarize lane is dropped.
//   2. `startTranscribe({diarize:true})` posts `{t:'diarize'}` but NEVER the
//      `{t:'loadModels'}` the protocol defines (jobs.ts:832) — worker-core
//      answers `MODEL_UNLOADED` into the void (worker-core.ts:143-148).
//
// Doctrine: driven through the REAL `createWorkerEnginePort` + the REAL jobs
// slice over a `globalThis.Worker` double (same lineage as
// src/state/services/engine-port.test.ts) — no vi.mock of first-party code;
// the diarize worker itself is the boundary double (postMessage spy +
// scripted events back). SECURITY-03: ids/counts/codes only.
//
// Seam assumption for the builder: the diarize-lane subscription arrives as
// the additive `onDiarizeEvent` on the port (mirrors `onMediaEvent`/
// `onAsrEvent`), and a diar `job:error` is folded into the jobs slice the way
// ASR `job:error` is (observable in serialized store state: error/notice/
// phase). Any implementation that makes the observable contract true goes
// green; nothing here pins internals.
import { describe, expect, test } from 'vitest'
import { createWorkerEnginePort, type WorkerEnginePort } from '../../../src/state/services/engine-port'
import { createJobsStore, type ModelCachePort } from '../../../src/state/jobs'
import type { DiarizeEvent, DiarizeRequest, PcmSource } from '../../../src/engine/protocol'
import type { ModelId } from '../../../src/engine/protocol'

const MODEL: ModelId = 'whisper-base_timestamped@608c49e6'
const EMPTY_PCM: PcmSource = { kind: 'transfer', buffer: new ArrayBuffer(0) }

class FakeWorker {
  static readonly created: FakeWorker[] = []
  readonly posted: unknown[] = []
  private readonly handlers = new Map<string, ((event: { data: unknown }) => void)[]>()

  constructor() {
    FakeWorker.created.push(this)
  }

  addEventListener(type: string, handler: (event: { data: unknown }) => void): void {
    const list = this.handlers.get(type) ?? []
    list.push(handler)
    this.handlers.set(type, list)
  }

  removeEventListener(type: string, handler: (event: { data: unknown }) => void): void {
    const list = this.handlers.get(type)
    if (list === undefined) return
    const index = list.indexOf(handler)
    if (index >= 0) list.splice(index, 1)
  }

  postMessage(message: unknown): void {
    this.posted.push(message)
  }

  terminate(): void {
    // no-op — the port clears its registry on dispose()
  }

  emit(data: unknown): void {
    for (const handler of [...(this.handlers.get('message') ?? [])]) handler({ data })
  }
}

function withFakeWorkers(run: () => void): void {
  FakeWorker.created.length = 0
  const previous = globalThis.Worker
  globalThis.Worker = FakeWorker as unknown as typeof Worker
  try {
    run()
  } finally {
    if (previous === undefined) delete (globalThis as { Worker?: typeof Worker }).Worker
    else globalThis.Worker = previous
  }
}

/** The additive diarize-lane seam FR-09.1 mandates (absent TODAY — the first
 *  assertion of every leg below fails on this, which is the RED). */
interface DiarizeCapablePort extends WorkerEnginePort {
  onDiarizeEvent?(listener: (event: DiarizeEvent) => void): () => void
}

function modelCache(): ModelCachePort {
  return { listCached: () => Promise.resolve([]) }
}

function diarizeRequest(jobId: string): DiarizeRequest {
  return { t: 'diarize', jobId, pcm: EMPTY_PCM, sampleRate: 16000 }
}

const FRAMES: DiarizeEvent = {
  t: 'diar:frames',
  jobId: 'job-cc091',
  frames: {
    speakers: 2,
    frames: [
      { start: 0, end: 30, speaker: 0, prob: 0.9 },
      { start: 30, end: 60, speaker: 1, prob: 0.95 },
    ],
  },
}

const DIAR_JOB_ERROR: DiarizeEvent = {
  t: 'job:error',
  jobId: 'job-cc091',
  error: { code: 'MODEL_UNLOADED', retryable: true, detail: 'codes_only_42' },
}

describe('CC-09.1: createWorkerEnginePort delivers diarize-worker messages to a diarize listener', () => {
  test('CC-09.1: the port exposes a diarize-lane subscription and fans diar:frames + job:error out of the diarize worker (FR-09.1 listener no-op)', () => {
    withFakeWorkers(() => {
      const port = createWorkerEnginePort()
      const diarizePort = port as DiarizeCapablePort
      expect(typeof diarizePort.onDiarizeEvent, 'FR-09.1: createWorkerEnginePort must register a diarize-lane message listener dispatched like mediaListeners/asrListeners — onDiarizeEvent is missing, so diar:frames and job:error from the diarize worker are dropped on the floor (engine-port.ts: the diarize worker gets no listener wiring)').toBe('function')
      const diarize: DiarizeEvent[] = []
      const asrSeen: unknown[] = []
      const mediaSeen: unknown[] = []
      diarizePort.onDiarizeEvent?.((event) => {
        diarize.push(event)
      })
      port.onAsrEvent((event) => {
        asrSeen.push(event)
      })
      port.onMediaEvent((event) => {
        mediaSeen.push(event)
      })
      port.postDiarize(diarizeRequest('job-cc091'))
      const diarizeWorker = FakeWorker.created.find((worker) => worker.posted.some((p) => (p as { t?: string }).t === 'diarize'))
      expect(diarizeWorker, 'the diarize request creates the diarize lane').toBeDefined()
      diarizeWorker?.emit(FRAMES)
      diarizeWorker?.emit(DIAR_JOB_ERROR)
      expect(diarize, 'diar:frames and job:error from the diarize worker reach the state layer (per-channel fan-out, protocol verbatim)').toEqual([FRAMES, DIAR_JOB_ERROR])
      expect(asrSeen, 'diarize-lane replies never leak to asr listeners').toEqual([])
      expect(mediaSeen, 'diarize-lane replies never leak to media listeners').toEqual([])
      expect(DIAR_JOB_ERROR.t).toBe('job:error')
      port.dispose()
    })
  })
})

describe('CC-09.1: the diarize job posts loadModels to the diarize lane before diarize', () => {
  test('CC-09.1: startTranscribe(diarize:true) posts { t:loadModels } before { t:diarize } on the diarize lane (FR-09.1 loadModels no-op — worker-core MODEL_UNLOADED root cause)', () => {
    withFakeWorkers(() => {
      const port = createWorkerEnginePort()
      const jobs = createJobsStore({ engine: port, modelCache: modelCache() })
      jobs.startTranscribe({ language: 'en', modelId: MODEL, diarize: true, mode: 'replace' })
      const diarizeWorker = FakeWorker.created.find((worker) => worker.posted.some((p) => (p as { t?: string }).t === 'diarize'))
      expect(diarizeWorker, 'the diarize request creates the diarize lane').toBeDefined()
      const kinds = (diarizeWorker?.posted ?? []).map((post) => (post as { t?: string }).t ?? '?')
      expect(kinds, 'the diarize lane must receive BOTH the model load and the diarize request').toEqual(expect.arrayContaining(['loadModels', 'diarize']))
      const loadAt = kinds.indexOf('loadModels')
      const diarizeAt = kinds.indexOf('diarize')
      expect(loadAt, 'FR-09.1: the app must post { t:loadModels } to the diarize lane — jobs.ts posts { t:diarize } without it, so worker-core hits the sessions-null branch (worker-core.ts:143-148) and the run silently degrades to all-Speaker 1').toBeGreaterThanOrEqual(0)
      expect(loadAt, '{ t:loadModels } must precede { t:diarize } (the harness self-post pattern, e2e/diarization/fixtures/harness.ts:146)').toBeLessThan(diarizeAt)
      port.dispose()
    })
  })
})

describe('CC-09.4: a diar job:error reaches the state layer — never a silent all-Speaker 1 success', () => {
  test('CC-09.4 (L2): a diarize job:error MODEL_UNLOADED is folded into observable state (error/notice/phase) — the code survives to the surfacing layer, the run is not a silent success', () => {
    withFakeWorkers(() => {
      const port = createWorkerEnginePort()
      const jobs = createJobsStore({ engine: port, modelCache: modelCache() })
      jobs.startTranscribe({ language: 'en', modelId: MODEL, diarize: true, mode: 'replace' })
      const jobId = jobs.getState().running?.jobId
      expect(jobId, 'the job starts').toBeTruthy()
      const asrWorker = FakeWorker.created.find((worker) => worker.posted.some((p) => (p as { t?: string }).t === 'transcribe'))
      const diarizeWorker = FakeWorker.created.find((worker) => worker.posted.some((p) => (p as { t?: string }).t === 'diarize'))
      expect(asrWorker, 'the asr lane exists').toBeDefined()
      expect(diarizeWorker, 'the diarize lane exists').toBeDefined()
      // The ASR side SUCCEEDS (this is precisely the #69 shape: ASR commits,
      // the diar failure is invisible) — the diar lane answers MODEL_UNLOADED.
      asrWorker?.emit({ t: 'job:progress', jobId: jobId ?? '', processedSec: 10, totalSec: 60 })
      diarizeWorker?.emit({ ...DIAR_JOB_ERROR, jobId: jobId ?? '' })
      asrWorker?.emit({ t: 'job:done', jobId: jobId ?? '' })
      const state = jobs.getState()
      const serialized = JSON.stringify(state)
      expect(serialized, 'CC-09.4: the coded diar failure (MODEL_UNLOADED) must reach observable state (jobs-store error/notice/phase — folded like the ASR job:error) so the UI can surface human copy + the coded secondary line; today the diarize job:error is dropped by the unwired lane and the run looks like a silent success').toContain('MODEL_UNLOADED')
      const silentSuccess = state.error === null && state.bootError == null && state.statusPhase?.phase === 'completed'
      expect(silentSuccess, `the failed-diarization run must not present as a clean completed success (error=${JSON.stringify(state.error)} phase=${state.statusPhase?.phase ?? 'n/a'})`).toBe(false)
      port.dispose()
    })
  })
})
