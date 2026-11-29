// CC-114.3 (L2, node): the EnginePort.onBootFailure seam (engine-port.ts
// :87-126 — bootFailed/notifyBootFailure, the shipped worker-boot detector)
// and its jobs-slice consumer (jobs.ts:666 folds the source into the coded
// WORKER_BOOT status). The L5 half (e2e/status/worker-import-failure.spec.ts)
// blocks the real worker's module import in the browser; these legs drive the
// SAME seam directly so the shipped detector — not just the broken-shell
// probe — carries coverage at the lowest level that can prove it: a broken
// worker construct → coded status, once, monotonic, with the mid-run-crash
// and non-error-event guards honored (SECURITY-03: codes and lane names
// only — no content crosses this boundary by construction).
// Same `globalThis.Worker` stub lineage as engine-port.test.ts (frozen).
/// <reference types="vite/client" />
import { describe, expect, test } from 'vitest'
import { createWorkerEnginePort } from '../../../src/state/services/engine-port'
import { createJobsStore, type EnginePort, type ModelCachePort } from '../../../src/state/jobs'
import type { AsrEvent, AsrRequest, ModelId } from '../../../src/engine/protocol'

const MODEL: ModelId = 'whisper-base_timestamped@608c49e6'
const LOAD_MODEL: AsrRequest = { t: 'loadModel', model: MODEL, device: 'wasm' }

class BrokenWorker {
  static readonly created: BrokenWorker[] = []
  readonly posted: unknown[] = []
  terminated = false
  private readonly handlers = new Map<string, ((event: { type?: string; data?: unknown }) => void)[]>()

  constructor() {
    BrokenWorker.created.push(this)
  }

  addEventListener(type: string, handler: (event: { type?: string; data?: unknown }) => void): void {
    const list = this.handlers.get(type) ?? []
    list.push(handler)
    this.handlers.set(type, list)
  }

  removeEventListener(type: string, handler: (event: { type?: string; data?: unknown }) => void): void {
    const list = this.handlers.get(type) ?? []
    const index = list.indexOf(handler)
    if (index >= 0) list.splice(index, 1)
  }

  postMessage(message: unknown): void {
    this.posted.push(message)
  }

  terminate(): void {
    this.terminated = true
  }

  emitMessage(data: unknown): void {
    for (const handler of [...(this.handlers.get('message') ?? [])]) handler({ data })
  }

  emitBootError(): void {
    for (const handler of [...(this.handlers.get('error') ?? [])]) handler({ type: 'error' })
  }

  emitTyped(type: string): void {
    for (const handler of [...(this.handlers.get(type) ?? [])]) handler({ type })
  }
}

function withBrokenWorker<T>(run: () => T): T {
  BrokenWorker.created.length = 0
  const previous = globalThis.Worker
  globalThis.Worker = BrokenWorker as unknown as typeof Worker
  try {
    return run()
  } finally {
    if (previous === undefined) delete (globalThis as { Worker?: typeof Worker }).Worker
    else globalThis.Worker = previous
  }
}

describe('CC-114.3 (L2): EnginePort.onBootFailure seam — broken worker construct → coded boot failure', () => {
  test('CC-114.3: a worker that errors before its first message reports the dead asr lane through the seam', () => {
    withBrokenWorker(() => {
      const port = createWorkerEnginePort()
      const seen: string[] = []
      port.onBootFailure?.((source) => seen.push(source))
      port.postAsr(LOAD_MODEL)
      expect(BrokenWorker.created.length, 'the asr lane constructed exactly one worker on first post').toBe(1)
      const worker = BrokenWorker.created[0]!
      expect(worker.posted.length, 'the first post reaches the (apparently live) worker').toBe(1)
      worker.emitBootError()
      expect(seen, 'the seam reports the dead lane once, with its source (codes are the consumer\'s)').toEqual(['asr'])
    })
  })

  test('CC-114.3: a post to the dead lane re-reports and never reaches the dead worker — a retry cannot resurrect the silence', () => {
    withBrokenWorker(() => {
      const port = createWorkerEnginePort()
      const seen: string[] = []
      port.onBootFailure?.((source) => seen.push(source))
      port.postAsr(LOAD_MODEL)
      const worker = BrokenWorker.created[0]!
      worker.emitBootError()
      expect(seen).toEqual(['asr'])
      port.postAsr(LOAD_MODEL)
      expect(seen, 'the doomed retry re-reports (jobs.ts re-arms the coded surface)').toEqual(['asr', 'asr'])
      expect(worker.posted.length, 'the dead lane never receives another post').toBe(1)
    })
  })

  test('CC-114.3: guards — a non-error-typed event never trips the seam; a lane that messaged then crashed is NOT a boot failure', () => {
    withBrokenWorker(() => {
      const port = createWorkerEnginePort()
      const seen: string[] = []
      port.onBootFailure?.((source) => seen.push(source))
      port.postAsr(LOAD_MODEL)
      const worker = BrokenWorker.created[0]!
      worker.emitTyped('load')
      expect(seen, 'only type:error trips the detector (engine-port.ts:119)').toEqual([])
      worker.emitMessage({ t: 'model:ready', model: MODEL })
      worker.emitBootError()
      expect(seen, 'a lane that ever messaged is a mid-run crash — the frozen coded surfaces own it, not the boot seam (engine-port.ts:120)').toEqual([])
    })
  })

  test('CC-114.3: the media lane reports its own source (the consumer filters by lane)', () => {
    withBrokenWorker(() => {
      const port = createWorkerEnginePort()
      const seen: string[] = []
      port.onBootFailure?.((source) => seen.push(source))
      port.postMedia({ t: 'probe', jobId: 'JOB_MEDIA', file: null as unknown as File })
      expect(BrokenWorker.created.length, 'the media lane constructed its worker').toBe(1)
      BrokenWorker.created[0]!.emitBootError()
      expect(seen, 'the seam reports the lane verbatim; WORKER_BOOT filtering by source lives in jobs.ts').toEqual(['media'])
    })
  })
})

function createBootableEngineDouble(): {
  engine: EnginePort
  asrRequests: AsrRequest[]
  fireBoot: (source: string) => void
  emitAsr: (event: AsrEvent) => void
} {
  const asrRequests: AsrRequest[] = []
  const bootListeners: ((source: string) => void)[] = []
  const asrEventListeners: ((event: AsrEvent) => void)[] = []
  const noop = (): void => undefined
  const engine: EnginePort = {
    postMedia: noop,
    postAsr: (request) => {
      asrRequests.push(request)
    },
    postDiarize: noop,
    onMediaEvent: () => noop,
    onAsrEvent: (listener) => {
      asrEventListeners.push(listener)
      return () => {
        const index = asrEventListeners.indexOf(listener)
        if (index >= 0) asrEventListeners.splice(index, 1)
      }
    },
    onBootFailure: (listener) => {
      bootListeners.push(listener)
      return () => {
        const index = bootListeners.indexOf(listener)
        if (index >= 0) bootListeners.splice(index, 1)
      }
    },
    dispose: noop,
  }
  return {
    engine,
    asrRequests,
    fireBoot: (source) => {
      for (const listener of [...bootListeners]) listener(source)
    },
    emitAsr: (event) => {
      for (const listener of [...asrEventListeners]) listener(event)
    },
  }
}

function emptyModelCache(): ModelCachePort {
  return { listCached: () => Promise.resolve([]) }
}

describe('CC-114.3 (L2): the jobs slice folds onBootFailure into the coded WORKER_BOOT status — monotonic, single, until the next Start', () => {
  test('CC-114.3: asr boot failure → bootError WORKER_BOOT + failed phase + freed Start; foreign lanes and late events never touch it', () => {
    const { engine, fireBoot, emitAsr } = createBootableEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: emptyModelCache() })

    fireBoot('media')
    expect(jobs.getState().statusPhase?.phase, 'a media-lane boot failure is not the asr code (jobs.ts:667 filter)').toBe('idle')
    expect(jobs.getState().bootError ?? null).toBeNull()

    fireBoot('asr')
    expect(jobs.getState().bootError, 'the coded status (SECURITY-03: code only)').toBe('WORKER_BOOT')
    expect(jobs.getState().statusPhase, 'the phase machine lands failed · 0 · WORKER_BOOT').toEqual({ phase: 'failed', percent: 0, code: 'WORKER_BOOT' })
    expect(jobs.getState().running, 'Start is freed for an honest retry').toBeNull()

    emitAsr({ t: 'job:progress', jobId: 'JOB_ORPHAN', processedSec: 12, totalSec: 100 })
    expect(jobs.getState().statusPhase, 'a late progress event never revives the terminal state').toEqual({ phase: 'failed', percent: 0, code: 'WORKER_BOOT' })

    fireBoot('asr')
    fireBoot('asr')
    expect(jobs.getState().bootError, 're-reports keep the SINGLE coded status').toBe('WORKER_BOOT')
    expect(jobs.getState().statusPhase, 'monotonic: repeated reports never move the terminal state').toEqual({ phase: 'failed', percent: 0, code: 'WORKER_BOOT' })
  })

  test('CC-114.3: the next Start honestly clears the code; a dead lane re-reports and the code lands again', () => {
    const { engine, fireBoot } = createBootableEngineDouble()
    const jobs = createJobsStore({ engine, modelCache: emptyModelCache() })
    fireBoot('asr')
    expect(jobs.getState().bootError).toBe('WORKER_BOOT')

    jobs.startTranscribe({ language: 'en', modelId: MODEL, diarize: false, mode: 'replace' })
    expect(jobs.getState().bootError, 'a retry clears the code (honest attempt)').toBeNull()
    expect(jobs.getState().statusPhase?.phase, 'the retry starts truthfully at downloading').toBe('downloading')

    fireBoot('asr')
    expect(jobs.getState().bootError, 'the dead lane re-reports through the seam → WORKER_BOOT again').toBe('WORKER_BOOT')
    expect(jobs.getState().statusPhase).toEqual({ phase: 'failed', percent: 0, code: 'WORKER_BOOT' })
    expect(jobs.getState().running, 'the doomed run never leaves a phantom running job').toBeNull()
  })
})
