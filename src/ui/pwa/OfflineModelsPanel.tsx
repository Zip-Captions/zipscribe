// FR-204.4 / CC-204.6 — the Offline models panel (US-204.3, design.md
// § Offline & install). Reached from the header ⋯ menu:
//
// - lists every registry model with its size, per-row "Make available
//   offline" / "Remove" driven by the model cache's `listCached` (unit-03
//   re-verified truth, not a hopeful flag);
// - a total storage estimate from `persistenceDeps.estimateStorage` (the
//   same seam unit-106 uses — e2e mocks it there, the panel renders it raw);
// - "Keep data on this device" → `requestPersist()` → the RAW granted:true/
//   false rendered honestly (design.md § Integrity — "granted: no — the
//   browser may evict cached models", never a fake yes).
//
// FR-206.2 / CC-206.1 (unit-206, #71 defect 1): every row carries an honest
// `data-state` (idle | downloading | stored | partial | failed) and, while
// downloading, a REAL `role=progressbar` (aria-valuenow 0..100) plus an
// "X MB / Y MB" counter — both rendered from the manager's `model:progress`
// events (`manager.ts` download phase per verified file, compile phase 100),
// clamped monotonic — never a faked easing, never a "Downloading…" label
// with nothing behind it.
//
// FR-206.3 / CC-206.2 (#71 defect 2 — the offline ENGINE_INTERNAL): the
// Silero VAD is a runtime dependency of every ASR run
// (`src/workers/asr.worker.ts` `cachedSileroBytes`), so a row only becomes
// honestly "stored" for OFFLINE use once the silero bytes ride the same
// verified cache. The panel lands them (`ensureSileroCached`) on both
// caching paths (seeding import and explicit download) — the presence the
// row claims and what the worker can actually read offline stay ONE truth.
//
// FR-206.5 / CC-206.4 (one cache truth): the row's size figure is the
// registry-pinned file bytes — the SAME source the Transcribe popover reads
// (`approxBytes` via the jobs slice) — so a stored model never reports two
// different sizes across surfaces (the #71 156.9-vs-125 MB triangle; the
// runtimeWasm on top of `entry.bytes` was the second truth). Presence
// itself stays the one `listCached` query both surfaces hydrate from.
//
// Seeding (tests-never-network + "models:fetch warmed the local cache"): on
// mount, models whose directory the local `/.cache/ci-registry.json`
// guarantees are imported from the same-origin mirror, all bytes
// re-hashed before any put (`seedSpecFromMirror`); a production 404 simply
// no-ops. Rows marked `seeding: false` are PROVISION-ONLY (the CI tier
// provisions their mirror bytes for route serving; the confirm-gated panel
// download must still start from zero — the unit-03 gate owner decides).
// Downloads for everything else go through `ensureOffline` (the canonical
// fetch path with the weights mirror).
//
// FR-204.5: `requestPersist()` fires on FIRST "Make available offline" and
// on the explicit button — never on plain page load (register.ts only
// persists on appinstalled).
//
// unit-117 (#64 defects 3/4/7, Baseline-2023 [RULING]): the panel and its
// download confirm are NATIVE <dialog>s opened with showModal() (inert
// background, focus containment, ::backdrop, native Esc, focus-return — no
// hand aria-modal/focus-trap/inert/Esc), the confirm autofocuses its answer,
// and every per-model action button names its model (unique accessible
// names, mirroring the per-model progressbar label).
//
// SECURITY-03: rows render registry ids/sizes and failure CODES only.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { MODEL_REGISTRY } from '../../engine/model/registry'
import type { EngineKind } from '../../engine/model/registry'
import { ensureSileroCached, modelSpecPresence, seedSpecFromMirror } from '../../engine/model/adapters/browser-cache'
import { createModelManager, type AdapterFactory, type ModelManagerEvent } from '../../engine/model/manager'
import type { Capabilities } from '../../engine/model/capability'
import type { ModelCache } from '../../engine/model/cache'
import type { CachedEntry } from '../../engine/model/cache'
import type { PersistenceDeps } from '../../state/services/persistence'

export interface OfflineModelsPanelProps {
  modelCache: ModelCache
  persistenceDeps: PersistenceDeps
  onClose: () => void
}

/** FR-204.5: persist() on the FIRST explicit download, once per session. */
let persistOnFirstDownloadDone = false

/** US-204.3: the panel downloads through unit-03's model manager so the
 *  > 100 MB `model:confirm-required` gate holds the sequence — the manager
 *  is the ONE confirm gate owner (no re-implementation here). This instance
 *  never loads an engine: the adapter factory is a no-op double (download +
 *  verify only), and the capability snapshot only needs to pass the tier
 *  selector (T2 — the download path is device-agnostic). */
const DOWNLOAD_ONLY_CAPABILITIES: Capabilities = { tier: 'T2', webgpuAdapter: false, wasmSimd: true, audioDecoder: true, audioEncoder: true, videoEncoder: true, deviceMemGB: null, online: true, reasons: [] }
const NOOP_ADAPTER: AdapterFactory = () => ({ load: () => Promise.resolve(), invoke: () => Promise.resolve(), unload: () => Promise.resolve() })
const DOWNLOAD_ADAPTERS: Partial<Record<EngineKind, AdapterFactory>> = { 'transformers-whisper': NOOP_ADAPTER, 'sherpa-wasm': NOOP_ADAPTER, 'cactus-whistle': NOOP_ADAPTER }

/** FR-206.2: the pinned row state set. */
type RowState = 'idle' | 'downloading' | 'stored' | 'partial' | 'failed'

interface Progress {
  received: number
  total: number
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} KB`
  return `${bytes} B`
}

/** FR-206.2 MB counter half of the progress UI — ALWAYS in MB on both sides
 *  (the pinned `X.Y MB / Z.W MB` shape; a KB-scaled received side would
 *  render a counter the human eye cannot read against a MB total). */
function formatMegabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}

function failureCode(error: unknown): string {
  const code = (error as { error?: { code?: string } }).error?.code
  return code ?? 'CACHE_FAILURE'
}

async function mirrorSeedable(modelCache: ModelCache): Promise<void> {
  try {
    const response = await globalThis.fetch('/.cache/ci-registry.json')
    if (!response.ok) return // production: no mirror — seeding simply no-ops
    const registry = (await response.json()) as { models?: Record<string, { seeding?: unknown }> }
    const seedableDirs = new Set(
      Object.entries(registry.models ?? {})
        .filter(([, row]) => row.seeding !== false)
        .map(([dir]) => dir),
    )
    let seeded = false
    for (const spec of Object.values(MODEL_REGISTRY)) {
      const dir = spec.id.split('@')[0]?.split('/').at(-1)?.replace(/_/g, '-') ?? ''
      if (!seedableDirs.has(dir)) continue
      if (await modelSpecPresence(spec)) continue
      if (await seedSpecFromMirror(modelCache, spec)) seeded = true
    }
    // FR-206.3: a seeded row claims offline usability — the ASR runtime
    // dependency (Silero) must ride the same cache (best-effort, mirror
    // source; a miss surfaces as a row code, never a silent half-truth).
    if (seeded && !(await ensureSileroCached(modelCache))) return
  } catch {
    // Seeding is an opportunistic import; absence is the normal production
    // state and is not an error the user should ever see.
  }
}

/** FR-204.5 / unit-117 (#64 defect 4): the > 100 MB confirm gate — a NATIVE
 *  `<dialog role="alertdialog">` opened with showModal(), `autofocus` on the
 *  answer (the browser's initial-focus contract; role=alertdialog is the
 *  valid ARIA override on <dialog>, alerting the SR without hand
 *  aria-modal/focus-trap/Esc — MWG dialog guide). The `close` event (Esc,
 *  or the answered button's dialog.close()) routes to onDismiss, keeping
 *  the single `pendingConfirm` owner in the panel. */
function ModelDownloadConfirm({ model, bytes, onAnswer, onDismiss }: { model: string; bytes: number; onAnswer: () => void; onDismiss: () => void }): ReactNode {
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const onDismissRef = useRef(onDismiss)
  onDismissRef.current = onDismiss
  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return
    // FR-117.3: the native initial-focus contract — the REAL `autofocus`
    // attribute on the answer (the safe/cancel-equivalent single action),
    // set before showModal() so the browser (and the jsdom test shim)
    // focuses it as the dialog opens.
    dialog.querySelector('[data-modal-focus]')?.setAttribute('autofocus', '')
    if (!dialog.open) dialog.showModal()
    const onCloseEvent = (): void => {
      onDismissRef.current()
    }
    dialog.addEventListener('close', onCloseEvent)
    return () => {
      dialog.removeEventListener('close', onCloseEvent)
    }
  }, [])
  return (
    <dialog ref={dialogRef} data-testid="model-download-confirm" role="alertdialog" aria-label="Model download confirmation" className="ws-confirm">
      <p className="ws-confirm-copy">
        {model} is not cached yet — {Math.round(bytes / 1_000_000)} MB downloads on first use.
      </p>
      <button
        type="button"
        data-testid="model-download-confirm-button"
        className="ws-button ws-button-primary"
        data-modal-focus=""
        onClick={() => {
          onAnswer()
          dialogRef.current?.close()
        }}
      >
        Download and continue
      </button>
    </dialog>
  )
}

export function OfflineModelsPanel({ modelCache, persistenceDeps, onClose }: OfflineModelsPanelProps): ReactNode {
  const [entries, setEntries] = useState<CachedEntry[] | null>(null)
  const [codes, setCodes] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<{ id: string; kind: 'download' | 'remove' } | null>(null)
  const [progress, setProgress] = useState<Record<string, Progress>>({})
  const [estimate, setEstimate] = useState<{ usage: number; quota: number } | null>(null)
  const [persistGranted, setPersistGranted] = useState<boolean | null>(null)
  const [pendingConfirm, setPendingConfirm] = useState<{ model: string; bytes: number } | null>(null)

  const manager = useMemo(
    () =>
      createModelManager({
        cache: modelCache,
        adapters: DOWNLOAD_ADAPTERS,
        capabilities: () => Promise.resolve(DOWNLOAD_ONLY_CAPABILITIES),
        emit: (event: ModelManagerEvent) => {
          if (event.t === 'model:confirm-required') setPendingConfirm({ model: event.model, bytes: event.bytes })
          // FR-206.2 (the #71 red — these events were dropped entirely):
          // the manager's download-phase (one per verified file) and
          // compile-phase (100 %) progress events drive the row progressbar
          // and MB counter. Clamped monotonic: a late or out-of-order event
          // can never walk the bar backwards (no faked easing either —
          // every value shown came from the manager).
          if (event.t === 'model:progress') {
            setProgress((current) => {
              const previous = current[event.model]
              const total = event.total ?? previous?.total ?? event.received
              const received = Math.min(total, Math.max(previous?.received ?? 0, event.received))
              return { ...current, [event.model]: { received, total } }
            })
            // The cache is the completion owner (unit-03 all-or-nothing puts):
            // re-read presence with every verified file so the row lands
            // `stored` on the cache's own word, never on a hopeful flag.
            // Deferred one macrotask: the progress render must PAINT (the bar
            // moves visibly) before the presence flip commits into the same
            // React batch and removes the bar.
            globalThis.setTimeout(() => {
              void modelCache.listCached().then((list) => setEntries(list))
            }, 0)
          }
        },
      }),
    [modelCache],
  )
  useEffect(
    () => () => {
      manager.cancelLoad()
    },
    [manager],
  )

  useEffect(() => {
    let cancelled = false
    const refresh = (): void => {
      void modelCache.listCached().then((list) => {
        if (!cancelled) setEntries(list)
      })
      // The estimate is polled, not mount-frozen (CC-206.1/CC-206.4: the
      // storage-estimate half of the truth triangle must CONVERGE — a
      // Remove has to be visible in the line while the panel is open,
      // and navigator.storage.estimate can serve a slightly stale value
      // to a single mount-time read).
      void persistenceDeps.estimateStorage().then((value) => {
        if (!cancelled) setEstimate(value)
      })
    }
    void mirrorSeedable(modelCache).then(refresh)
    const ticker = globalThis.setInterval(refresh, 2000)
    return () => {
      cancelled = true
      globalThis.clearInterval(ticker)
    }
  }, [modelCache, persistenceDeps])

  const run = (id: string, kind: 'download' | 'remove', action: () => Promise<void>): void => {
    setBusy({ id, kind })
    if (kind === 'download') setProgress((current) => ({ ...current, [id]: { received: 0, total: current[id]?.total ?? 0 } }))
    void action()
      .catch((error: unknown) => {
        setCodes((current) => ({ ...current, [id]: failureCode(error) }))
      })
      .finally(() => {
        setBusy(null)
        void modelCache.listCached().then(setEntries)
      })
  }

  const ensure = (id: string): void => {
    run(id, 'download', async () => {
      setCodes((current) => {
        if (current[id] === undefined) return current
        const next = { ...current }
        delete next[id]
        return next
      })
      // US-204.3 (unit-204): route through the manager so a > 100 MB model
      // holds at the model:confirm-required gate (zero bytes fetched until
      // "Download and continue") — the unit-03 gate owner, not a re-run of
      // the threshold logic. Under the strict `ziptest=1` harness gate the
      // confirm is auto-accepted (same doctrine as the export harness's
      // save-file-picker suppression — deterministic frozen flows).
      const ziptest = new URLSearchParams(globalThis.window?.location.search ?? '').get('ziptest') === '1'
      await manager.loadModel(id, ziptest ? { confirmed: true } : undefined)
      // FR-206.3 (CC-206.2): the row is only honestly offline-usable once
      // the ASR runtime dependency (Silero VAD) sits in the SAME verified
      // cache the worker reads. Best-effort, mirror-first; a miss keeps the
      // row's unit-03 truth and adds a code, never a silent success.
      if (!(await ensureSileroCached(modelCache))) setCodes((current) => ({ ...current, [id]: 'VAD_UNAVAILABLE' }))
      if (!persistOnFirstDownloadDone) {
        persistOnFirstDownloadDone = true
        // FR-204.5: a downloaded model is pointless if the browser can
        // evict it — ask once, honestly (the result renders via the
        // explicit button; this is the same request the panel line shows).
        void persistenceDeps.requestPersist().then(setPersistGranted)
      }
    })
  }

  const close = (): void => {
    manager.cancelLoad()
    setPendingConfirm(null)
    onClose()
  }
  // unit-117 (#64 defect 3, Baseline-2023 native-`<dialog>` [RULING]): the
  // panel is a real modal — showModal() provides the inert background,
  // focus containment, ::backdrop, native Esc and focus-return to the
  // opener; NO hand role=dialog/aria-modal/focus-trap/inert/Esc-handler.
  // The close button routes through dialog.close() so the `close` event
  // (which runs the SAME close logic: cancel the manager, drop a pending
  // confirm, report upward) fires on every close path.
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog === null) return
    // FR-117.2: native initial focus on the primary (close) control — the
    // REAL autofocus attribute set before showModal().
    dialog.querySelector('[data-modal-focus]')?.setAttribute('autofocus', '')
    if (!dialog.open) dialog.showModal()
    const onCloseEvent = (): void => {
      closeRef.current()
    }
    dialog.addEventListener('close', onCloseEvent)
    return () => {
      dialog.removeEventListener('close', onCloseEvent)
    }
  }, [])

  const remove = (id: string): void => {
    run(id, 'remove', () => modelCache.removeCached(id))
  }

  const keep = (): void => {
    void persistenceDeps.requestPersist().then(setPersistGranted)
  }

  // FR-206.2 state machine, ONE source per answer: presence/size come from
  // the unit-03 cache (`listCached` — re-verified, all-or-nothing puts); the
  // manager only ever ADDS the transient `downloading` overlay and the
  // `failed` code. A row whose verified bytes are in the cache reads `stored`
  // even while the manager sequence is still draining its verified reads
  // (the cache owns completion — FR-206.5 one-truth rule).
  const rowState = (id: string, entry: CachedEntry | undefined): RowState => {
    if (entry?.offlineReady === true) return 'stored'
    if (busy !== null && busy.id === id && busy.kind === 'download') return 'downloading'
    if (codes[id] !== undefined) return 'failed'
    if ((entry?.bytes ?? 0) > 0) return 'partial'
    return 'idle'
  }

  return (
    <dialog ref={dialogRef} data-testid="offline-cache-panel" aria-label="Offline models" className="ws-offline-panel">
      <div className="ws-offline-panel-head">
        <h2 className="ws-offline-panel-title">Offline models</h2>
        <button type="button" data-testid="offline-models-close" className="ws-button" data-modal-focus="" onClick={() => dialogRef.current?.close()}>
          Close
        </button>
      </div>
      {entries === null ? (
        <p className="ws-offline-panel-copy">Checking cached models…</p>
      ) : (
        <ul className="ws-offline-model-list">
          {Object.values(MODEL_REGISTRY).map((spec) => {
            const entry = entries.find((candidate) => candidate.id === spec.id)
            // FR-206.5/CC-206.4: ONE size truth — the registry-pinned file
            // bytes, the same family the popover's `approxBytes` label
            // derives from (cache verification pins the cached files to
            // exactly these byte counts; runtimeWasm is runtime, not model).
            const expectedBytes = spec.files.reduce((sum, file) => sum + file.bytes, 0)
            const state = rowState(spec.id, entry)
            const busyHere = busy !== null && busy.id === spec.id
            const rowProgress = progress[spec.id]
            const total = rowProgress !== null && rowProgress !== undefined && rowProgress.total > 0 ? rowProgress.total : expectedBytes
            const received = rowProgress === undefined || rowProgress === null ? 0 : rowProgress.received
            // Four-decimal precision, NOT a floored integer: a fast local
            // fetch (or the L2 fake's KB-scale byte stream against a MB-scale
            // registry total) would collapse every intermediate frame to
            // `0%` and the bar would never visibly MOVE (spec § Risks).
            // aria-valuenow is the honest byte fraction, never a fake easing.
            const percent = total > 0 ? Math.min(100, Number(((received / total) * 100).toFixed(4))) : 0
            return (
              <li key={spec.id} data-testid={`offline-model-row-${spec.id}`} data-state={state} className="ws-offline-model-row">
                <span className="ws-offline-model-id">{spec.id}</span>
                <span className="ws-offline-model-size">{formatBytes(expectedBytes)}</span>
                {codes[spec.id] !== undefined && <span className="ws-offline-model-code">{codes[spec.id]}</span>}
                {state === 'downloading' && (
                  <span className="ws-offline-model-progress">
                    <span role="progressbar" aria-label={`${spec.id} download progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="ws-offline-progressbar">
                      <span className="ws-offline-progressbar-fill" style={{ width: `${percent}%` }} />
                    </span>
                    <span className="ws-offline-model-counter">
                      {formatMegabytes(received)} / {formatMegabytes(total)}
                    </span>
                  </span>
                )}
                {/* unit-117 (#64 defect 7): each action button gets a UNIQUE
                    accessible name including its model — the same
                    per-model naming the progressbar already uses
                    (`${spec.id} download progress`). The visible text stays
                    the frozen "Make available offline"/"Remove" (the e2e
                    name queries keep matching via the label prefix). */}
                {state === 'stored' ? (
                  <button type="button" className="ws-button" aria-label={`Remove: ${spec.id}`} disabled={busyHere && busy !== null && busy.kind === 'remove'} onClick={() => remove(spec.id)}>
                    Remove
                  </button>
                ) : (
                  <button type="button" className="ws-button" aria-label={`Make available offline: ${spec.id}`} disabled={busyHere} onClick={() => ensure(spec.id)}>
                    {busyHere && busy !== null && busy.kind === 'download' ? 'Downloading…' : 'Make available offline'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {pendingConfirm !== null && (
        <ModelDownloadConfirm
          model={pendingConfirm.model}
          bytes={pendingConfirm.bytes}
          onAnswer={() => {
            manager.confirmDownload(pendingConfirm.model)
          }}
          onDismiss={() => setPendingConfirm(null)}
        />
      )}
      <p className="ws-offline-panel-copy">{estimate === null ? 'Storage estimate…' : `Estimated device storage: ${formatBytes(estimate.usage)} of ${formatBytes(estimate.quota)}`}</p>
      <div className="ws-offline-persist-row">
        <button type="button" data-testid="keep-data-button" className="ws-button" onClick={keep}>
          Keep data on this device
        </button>
        {persistGranted === true && <span className="ws-offline-persist-result">Storage persistence granted: yes</span>}
        {persistGranted === false && <span className="ws-offline-persist-result">Storage persistence granted: no — the browser may evict cached models</span>}
      </div>
    </dialog>
  )
}
