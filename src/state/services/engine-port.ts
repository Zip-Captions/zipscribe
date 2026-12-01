// Production EnginePort (FR-2.0.6) — the app-side adapter over the real
// workers in `worker-registry`. Requests cross the boundary as protocol.ts
// unions; replies fan out to the registered listeners. The `inject*` members
// are the ziptest-bridge seam (unit-101 frozen contract § Window
// __zipWorkbenchBridge): they dispatch into the SAME listeners a worker
// reply reaches, with no worker round-trip. Production code paths never call
// them; the bridge itself is lazily imported behind `?ziptest=1`.

import { createWorker, type WorkerKind } from './worker-registry'
import { newJobId } from '../ids'
import type { AsrEvent, AsrRequest, DiarizeEvent, DiarizeRequest, MediaEvent, MediaRequest } from '../../engine/protocol'
import type { MediaFingerprint } from '../../engine/model'
import type { EnginePort } from '../jobs'

export interface WorkerEnginePort extends EnginePort {
  /** Test-only dispatch to the media listeners (ziptest bridge). */
  injectMediaEvent(event: MediaEvent): void
  /** Test-only dispatch to the asr listeners (ziptest bridge). */
  injectAsrEvent(event: AsrEvent): void
  /**
   * unit-09 (FR-09.1, #69): diarize-lane subscription — the third channel of
   * the per-channel fan-out (media/asr/diarize). `diar:frames` and the lane's
   * `job:error`/`model:*` replies reach the state layer ONLY through here;
   * before unit-09 the diarize worker had no listener wiring at all and every
   * reply was dropped (the #69 silent no-op half 2). Optional on the port
   * contract (declared on EnginePort) so non-worker doubles stay valid.
   */
  onDiarizeEvent?(listener: (event: DiarizeEvent) => void): () => void
  /**
   * unit-09 (FR-09.4 doctrine support): true once the diarize lane resolves to
   * the null (ziptest scripted) worker — the jobs slice then never awaits a
   * diar terminal event for the run (the frozen FR-108 [108-ADJ] injection
   * flows stay byte-identical).
   */
  isDiarLaneQuiet?(): boolean
  /**
   * FR-106.8 (unit-106 slice D): request/response correlation over the
   * `probe` request — resolves with the `media:probed` asset's fingerprint
   * (the unit-04 worker is the ONE fingerprint computer; never a main-thread
   * hash), rejects with the `job:error` CODE for the same jobId. The
   * persistence service's `probeFingerprint` dep is its only production
   * consumer.
   */
  probeFingerprint(file: File): Promise<MediaFingerprint>
}

function dispatch<E>(listeners: readonly ((event: E) => void)[], event: E): void {
  for (const listener of [...listeners]) listener(event)
}

/** A worker double that swallows every post and never replies (ziptest ASR lane). */
function nullWorker(): Worker {
  return {
    postMessage: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    terminate: () => undefined,
    dispatchEvent: () => false,
    onmessage: null,
    onmessageerror: null,
    onerror: null,
  }
}

export interface WorkerEnginePortOptions {
  /**
   * FR-108 [108-ADJ]: under the strict `ziptest=1` harness the ASR/diarize
   * lanes never instantiate real workers — every app-level transcribe/align
   * e2e flow is injection-driven (unit-101 frozen doctrine: `inject*`
   * dispatches into the SAME listeners), so the real lanes would only race
   * the scripted events (worker-side MODEL_UNLOADED `job:error` vs mocked
   * progress/segments). The media worker stays REAL — probes/decodes are
   * genuine there (CC-106.8). Production passes nothing.
   *
   * FR-204.2 EXTENDS (additive): a predicate form is evaluated at first
   * worker use, letting the composition root keep the real ASR lane for
   * flows the injection doctrine was never meant to cover — a project
   * whose media was relinked from the user's OWN local file (the
   * unit-204 offline e2e story: offline-ready transcription must exercise
   * the real worker). The predicate is consulted exactly once, when the
   * lane is first needed.
   */
  nullAsrDiarizeWorkers?: boolean | (() => boolean)
}

export function createWorkerEnginePort(options: WorkerEnginePortOptions = {}): WorkerEnginePort {
  const workers = new Map<WorkerKind, Worker>()
  const mediaListeners: ((event: MediaEvent) => void)[] = []
  const asrListeners: ((event: AsrEvent) => void)[] = []
  const diarizeListeners: ((event: DiarizeEvent) => void)[] = []
  // unit-09 (FR-09.4): lanes that resolved to the null (ziptest scripted)
  // worker at first use — the jobs slice asks before awaiting a diar terminal.
  const quietLanes = new Set<WorkerKind>()
  let probeInstance: Worker | null = null

  // unit-114 (FR-114.3, #60 "worker boot failure → silent hang"): a worker
  // whose module script fails to load fires `error` and then swallows every
  // post forever. The port detects that BOOT failure (an error before the
  // lane ever messaged — a mid-run crash keeps develop's existing coded
  // surfaces), marks the lane dead, and reports it through the additive
  // `onBootFailure` seam; a post to a dead lane re-reports so a retry can
  // never resurrect the silence. Codes are owned by the consumer (jobs.ts
  // renders WORKER_BOOT) — nothing here touches content (SECURITY-03).
  const bootListeners: ((source: WorkerKind) => void)[] = []
  const everMessaged = new Map<WorkerKind, boolean>()
  const bootFailed = new Set<WorkerKind>()
  const notifyBootFailure = (kind: WorkerKind): void => {
    for (const listener of [...bootListeners]) listener(kind)
  }

  // Workers are created on first use (boot stays light, FR-1.0.2 doctrine);
  // media/asr/diarize each get their own message fan-out (unit-09 wired the
  // third channel — the export worker keeps its own port, unit-102/106).
  function workerFor(kind: WorkerKind): Worker {
    const existing = workers.get(kind)
    if (existing !== undefined) return existing
    const shouldNull = typeof options.nullAsrDiarizeWorkers === 'function' ? options.nullAsrDiarizeWorkers() : options.nullAsrDiarizeWorkers === true
    if (shouldNull && (kind === 'asr' || kind === 'diarize')) {
      const quiet = nullWorker()
      workers.set(kind, quiet)
      quietLanes.add(kind)
      return quiet
    }
    const worker = createWorker(kind)
    if (kind === 'media') {
      worker.addEventListener('message', (event) => {
        everMessaged.set(kind, true)
        dispatch(mediaListeners, event.data as MediaEvent)
      })
    } else if (kind === 'asr') {
      worker.addEventListener('message', (event) => {
        everMessaged.set(kind, true)
        dispatch(asrListeners, event.data as AsrEvent)
      })
    } else if (kind === 'diarize') {
      // unit-09 (FR-09.1, #69): the diarize lane's message wiring — before
      // this unit-09 fix the worker got NO listener and both `diar:frames`
      // and the lane's coded `job:error`/`model:*` died on the floor (the
      // silent all-Speaker 1 no-op). Per-channel fan-out like media/asr.
      worker.addEventListener('message', (event) => {
        everMessaged.set(kind, true)
        dispatch(diarizeListeners, event.data as DiarizeEvent)
      })
    }
    // unit-114 (FR-114.3): BOOT failure only — a `type: 'error'` event on a
    // lane that never delivered a message. (The `type` guard also keeps
    // message-emitting doubles from tripping it.)
    worker.addEventListener('error', (event: { type?: string }) => {
      if (event?.type !== 'error') return
      if (everMessaged.get(kind) === true) return
      bootFailed.add(kind)
      notifyBootFailure(kind)
    })
    workers.set(kind, worker)
    return worker
  }

  // A MessagePort travelling inside request data MUST be listed in the
  // structured-clone transfer list (FR-108.2 stream doctrine; unit-204):
  // otherwise the worker receives a neutered placeholder whose postMessage
  // delivers nothing, and the tee/consumer handshakes hang forever.
  function postTo(kind: WorkerKind, request: MediaRequest | AsrRequest | DiarizeRequest): void {
    const ports: MessagePort[] = []
    if (request.t === 'decode') ports.push(...request.ports)
    else if (request.t === 'decode-playback') ports.push(request.port)
    else if (request.t === 'transcribe' || request.t === 'diarize') {
      if (request.pcm.kind === 'stream') ports.push(request.pcm.port)
    }
    const worker = workerFor(kind)
    if (bootFailed.has(kind)) {
      // unit-114 (FR-114.3): a request to a dead lane would hang forever —
      // re-report the boot failure (the status/popover surfaces re-arm) and
      // skip the doomed post.
      notifyBootFailure(kind)
      return
    }
    worker.postMessage(request, ports.length > 0 ? { transfer: ports } : undefined)
  }

  function subscribe<E>(listeners: ((event: E) => void)[], listener: (event: E) => void): () => void {
    listeners.push(listener)
    return () => {
      const index = listeners.indexOf(listener)
      if (index >= 0) listeners.splice(index, 1)
    }
  }

  function probeFingerprint(file: File): Promise<MediaFingerprint> {
    const jobId = newJobId()
    return new Promise<MediaFingerprint>((resolve, reject) => {
      // A DEDICATED media instance (not the shared channel worker): its
      // replies must never reach `mediaListeners` — the intake listener
      // turns every `media:probed` it sees into a project (the frozen
      // bridge-open path relies on that), so a relink probe riding the
      // shared channel would clobber the open project.
      if (probeInstance === null) probeInstance = createWorker('media')
      const worker = probeInstance
      const handler = (event: MessageEvent<unknown>): void => {
        const data = event.data as MediaEvent
        if (typeof data !== 'object' || data === null || !('jobId' in data) || data.jobId !== jobId) return
        if (data.t === 'media:probed') {
          worker.removeEventListener('message', handler)
          resolve(data.asset.fingerprint)
        } else if (data.t === 'job:error') {
          worker.removeEventListener('message', handler)
          // SECURITY-03: the EngineError CODE only — never detail strings.
          reject(new Error(data.error.code))
        }
      }
      worker.addEventListener('message', handler)
      worker.postMessage({ t: 'probe', jobId, file } satisfies MediaRequest)
    })
  }

  return {
    postMedia(request: MediaRequest): void {
      postTo('media', request)
    },
    postAsr(request: AsrRequest): void {
      postTo('asr', request)
    },
    postDiarize(request: DiarizeRequest): void {
      postTo('diarize', request)
    },
    onMediaEvent(listener: (event: MediaEvent) => void): () => void {
      return subscribe(mediaListeners, listener)
    },
    onAsrEvent(listener: (event: AsrEvent) => void): () => void {
      return subscribe(asrListeners, listener)
    },
    onBootFailure(listener: (source: WorkerKind) => void): () => void {
      return subscribe(bootListeners, listener)
    },
    onDiarizeEvent(listener: (event: DiarizeEvent) => void): () => void {
      return subscribe(diarizeListeners, listener)
    },
    isDiarLaneQuiet(): boolean {
      return quietLanes.has('diarize')
    },
    injectMediaEvent(event: MediaEvent): void {
      dispatch(mediaListeners, event)
    },
    injectAsrEvent(event: AsrEvent): void {
      dispatch(asrListeners, event)
    },
    probeFingerprint,
    dispose(): void {
      for (const worker of workers.values()) worker.terminate()
      workers.clear()
      probeInstance?.terminate()
      probeInstance = null
      mediaListeners.length = 0
      asrListeners.length = 0
      diarizeListeners.length = 0
      quietLanes.clear()
    },
  }
}
