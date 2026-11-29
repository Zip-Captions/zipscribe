// CC-206.1 (L2, jsdom): the Offline models panel state machine
// (FR-206.2 — "the panel renders real manager progress events (monotonic
// %/bytes; no faked easing); states are `idle | downloading p% | stored |
// partial | failed CODE` with visible elements (`role=progressbar`, MB
// counter, code secondary)").
//
// Seam: the panel's PROPS (`modelCache` is injected — unit-03's `ModelCache`
// interface), so the REAL `createModelManager` inside the panel drives the
// REAL event sequence (`model:progress` download-phase per verified file +
// the compile-phase 100%) against a fake cache whose `ensureOffline`/
// `matchCached` are test-gated: every manager `model:progress` emission
// lands in its own macrotask, so intermediate renders are observable (the
// fast-local-fetch problem of spec § Risks lives in the L5 legs; here the
// byte stream is metronomic).
//
// PINNED CONTRACT for the builder (the panel must provide; today it renders
// none of it — `OfflineModelsPanel.tsx` wires `emit` to `model:confirm-required`
// ONLY (lines 107–109) and contains ZERO `role=progressbar` elements — which
// is exactly what #71 measured: "no %, no role=progressbar, no MB counter"):
//   • every row `offline-model-row-<id>` exposes `data-state` ∈
//     `idle | downloading | stored | partial | failed` (FR-206.2 state set;
//     the p% rides the progressbar, the CODE rides a visible text node);
//   • while downloading: a `role=progressbar` inside the row with
//     `aria-valuenow` 0..100 from the manager's `model:progress` events
//     (monotonic — no faked easing), plus an MB counter matching
//     /\d+(\.\d+)? MB (of|\/) \d+(\.\d+)? MB/u;
//   • a failed download keeps the CODE visible in the row (already true via
//     `ws-offline-model-code` — green guard) AND `data-state="failed"`.
//
// Non-vacuity: the idle row asserts NO progressbar; the downloading samples
// require a progressbar seen WHILE the row still says "Downloading…" (not a
// post-completion flash). SECURITY-03: rows carry registry ids/sizes and
// codes only — nothing here asserts or embeds user content.
// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { OfflineModelsPanel } from '@ui/pwa/OfflineModelsPanel'
import { MODEL_REGISTRY, modelFileUrl } from '@engine/model/registry'
import type { ModelSpec } from '@engine/model/registry'
import type { ModelCache } from '@engine/model/cache'
import type { PersistenceDeps } from '@state/services/persistence'

const SHERPA = 'sherpa-zipformer-en-int8@11a70a47' // 71 MB row — under the 100 MB confirm gate, 4 registry files
const rowId = (id: string): string => `offline-model-row-${id}`

function planned(spec: ModelSpec): string[] {
  return [...spec.files.map((file) => modelFileUrl(spec, file)), ...spec.runtimeWasm.map((path) => new URL(path, 'http://localhost').href)]
}

interface FakeCache extends ModelCache {
  /** URL → verified bytes (the fake's store). */
  downloaded: Map<string, Uint8Array<ArrayBuffer>>
  /** Resolves the first time the manager enters `ensureOffline`. */
  ensureStarted: Promise<void>
  releaseEnsure(): void
  /** Releases ONE gated post-ensure `matchCached` (per-file byte arrival). */
  releaseMatch(): void
  setEnsureFailure(code: string): void
}

function createFakeCache(): FakeCache {
  const downloaded = new Map<string, Uint8Array<ArrayBuffer>>()
  let entered: () => void = () => undefined
  const ensureStarted = new Promise<void>((resolve) => {
    entered = resolve
  })
  let ensureGate: () => void = () => undefined
  const ensureRelease = new Promise<void>((resolve) => {
    ensureGate = resolve
  })
  let ensureFailure: string | null = null
  const matchWaiters: (() => void)[] = []
  return {
    downloaded,
    ensureStarted,
    releaseEnsure: () => ensureGate(),
    releaseMatch: () => matchWaiters.shift()?.(),
    setEnsureFailure: (code) => {
      ensureFailure = code
    },
    async ensureOffline(id: string): Promise<void> {
      entered()
      await ensureRelease
      if (ensureFailure !== null) {
        throw Object.assign(new Error('model cache failure'), { error: { code: ensureFailure, retryable: true } })
      }
      const spec = MODEL_REGISTRY[id]
      if (spec === undefined) throw new Error('unknown model')
      for (const url of planned(spec)) downloaded.set(url, new Uint8Array(1024))
    },
    async matchCached(url: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
      const hit = downloaded.get(url)
      if (hit === undefined) return undefined
      await new Promise<void>((resolve) => matchWaiters.push(resolve))
      return hit
    },
    async listCached() {
      return Object.values(MODEL_REGISTRY).map((spec) => {
        let bytes = 0
        let ready = true
        for (const url of planned(spec)) {
          const bytesHere = downloaded.get(url)
          if (bytesHere === undefined) {
            ready = false
            continue
          }
          bytes += bytesHere.byteLength
        }
        return { id: spec.id, bytes, offlineReady: ready, verifiedAt: ready ? Date.now() : 0 }
      })
    },
    async removeCached(id: string): Promise<void> {
      const spec = MODEL_REGISTRY[id]
      if (spec === undefined) return
      for (const url of planned(spec)) downloaded.delete(url)
    },
    async putCached(url: string, bytes: Uint8Array<ArrayBuffer>): Promise<void> {
      downloaded.set(url, bytes)
    },
    async deleteCached(url: string): Promise<void> {
      downloaded.delete(url)
    },
    async storageEstimate(): Promise<{ usage: number; quota: number }> {
      return { usage: 0, quota: 0 }
    },
  }
}

const persistenceDeps = {
  estimateStorage: () => Promise.resolve({ usage: 500_000_000, quota: 100_000_000_000 }),
  requestPersist: () => Promise.resolve(true),
} as unknown as PersistenceDeps

async function mountPanel(cache: ModelCache): Promise<void> {
  await act(async () => {
    render(<OfflineModelsPanel modelCache={cache} persistenceDeps={persistenceDeps} onClose={() => undefined} />)
  })
  await screen.findByTestId(rowId(SHERPA), undefined, { timeout: 5_000 })
}

interface RowSamples {
  bars: number[]
  states: (string | null)[]
  mbWhileDownloading: boolean
  barWhileDownloading: boolean
}

function observeRow(id: string): { samples: RowSamples; scan(): void; stop(): void } {
  const row = screen.getByTestId(rowId(id))
  const samples: RowSamples = { bars: [], states: [], mbWhileDownloading: false, barWhileDownloading: false }
  const scan = (): void => {
    samples.states.push(row.getAttribute('data-state'))
    const downloading = [...row.querySelectorAll('button')].some((button) => (button.textContent ?? '').includes('Downloading…'))
    const barsHere = [...row.querySelectorAll('[role=progressbar]')]
    for (const bar of barsHere) {
      const raw = Number(bar.getAttribute('aria-valuenow'))
      samples.bars.push(Number.isFinite(raw) ? raw : Number.NaN)
    }
    const mb = /\d+(?:\.\d+)? MB (?:of|\/) \d+(?:\.\d+)? MB/u.test(row.textContent ?? '')
    if (downloading) {
      if (barsHere.length > 0) samples.barWhileDownloading = true
      if (mb) samples.mbWhileDownloading = true
    }
  }
  const observer = new MutationObserver(scan)
  observer.observe(row, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-valuenow', 'disabled'] })
  scan()
  return { samples, scan, stop: () => observer.disconnect() }
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  // The panel's mount seeding fetches `/.cache/ci-registry.json` — production
  // no-ops on absence; in jsdom every fetch is refused (hermetic).
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no network in L2')))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CC-206.1 (L2): OfflineModelsPanel state machine — FR-206.2 progress truth', () => {
  test('CC-206.1: downloading renders a MOVING role=progressbar + MB counter from manager events, lands stored; idle/partial states render honestly', async () => {
    const cache = createFakeCache()
    await mountPanel(cache)
    const row = screen.getByTestId(rowId(SHERPA))
    expect(row.querySelectorAll('[role=progressbar]').length, 'no progressbar while idle (non-vacuity)').toBe(0)
    expect(row.textContent).toContain('Make available offline')

    const user = userEvent.setup()
    const observer = observeRow(SHERPA)
    const button = row.querySelector('button')
    if (button === null) throw new Error('no row button')
    await user.click(button)
    expect(row.textContent, 'the row reports the running download').toContain('Downloading…')

    await Promise.race([
      cache.ensureStarted,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('the panel download never reached cache.ensureOffline — stuck before the fetch (the #71 stall)')), 4_000)),
    ])
    cache.releaseEnsure()
    const fileCount = MODEL_REGISTRY[SHERPA]?.files.length ?? 0
    expect(fileCount, 'the fake drives a multi-file sequence (non-vacuity of the per-file progress)').toBeGreaterThan(1)
    for (let i = 0; i < fileCount; i += 1) {
      await act(async () => {
        cache.releaseMatch()
        await flush()
      })
      observer.scan()
    }
    observer.stop()

    const bars = observer.samples.bars.filter((value) => Number.isFinite(value))
    expect(bars.length, 'a role=progressbar with aria-valuenow rendered at least once').toBeGreaterThan(0)
    expect(observer.samples.barWhileDownloading, 'the progressbar was visible WHILE the row said "Downloading…" (not a post-completion flash)').toBe(true)
    expect(observer.samples.mbWhileDownloading, 'the MB counter was visible while downloading (FR-206.2)').toBe(true)
    expect(bars.every((value) => value >= 0 && value <= 100), `progress stays in 0..100: ${bars.join(',')}`).toBe(true)
    expect(bars.every((value, index) => index === 0 || value >= (bars[index - 1] ?? 0)), `progress is monotonic non-decreasing (no faked easing): ${bars.join(',')}`).toBe(true)
    const distinct = new Set(bars).size
    expect(distinct >= 2 || bars.at(-1) === 100, `progress MOVES: >= 2 distinct values or monotonic to 100 (spec § Risks); saw ${bars.join(',')}`).toBe(true)

    await act(async () => {
      await flush()
    })
    await waitFor(() => expect(row.textContent, 'completion lands the row in Stored (Remove offered)').toContain('Remove'), { timeout: 5_000 })
    expect(row.textContent, 'the verified bytes are shown (entry.bytes, unit-03 truth)').toMatch(/\d+(?:\.\d+)? (?:B|KB|MB|GB)/u)

    // FR-206.2 state machine (the pinned `data-state` contract on every row):
    // idle → downloading → stored, observed across the run's render samples.
    expect(observer.samples.states[0], 'an untouched row renders data-state="idle"').toBe('idle')
    expect(observer.samples.states, 'the running row renders data-state="downloading"').toContain('downloading')
    expect(row.getAttribute('data-state'), 'a completed row renders data-state="stored"').toBe('stored')
  })

  test('CC-206.1: Remove reverses honestly — stored → idle with the cache emptied', async () => {
    const cache = createFakeCache()
    const spec = MODEL_REGISTRY[SHERPA]
    if (spec === undefined) throw new Error('registry row missing')
    for (const url of planned(spec)) cache.downloaded.set(url, new Uint8Array(1024))
    await mountPanel(cache)
    const row = screen.getByTestId(rowId(SHERPA))
    const user = userEvent.setup()
    const button = row.querySelector('button')
    if (button === null) throw new Error('no row button')
    expect(button.textContent).toContain('Remove')
    await user.click(button)
    await waitFor(() => expect(row.textContent, 'Remove evicts: the row offers the download again').toContain('Make available offline'), { timeout: 5_000 })
    expect(cache.downloaded.size, 'the fake cache saw the eviction (the panel really called removeCached)').toBe(0)
    expect(row.getAttribute('data-state'), 'after Remove the row is honestly data-state="idle" again').toBe('idle')
  })

  test('CC-206.1: a failed download keeps the CODE visible in the row (never silent)', async () => {
    const cache = createFakeCache()
    cache.setEnsureFailure('NETWORK')
    await mountPanel(cache)
    const row = screen.getByTestId(rowId(SHERPA))
    const user = userEvent.setup()
    const button = row.querySelector('button')
    if (button === null) throw new Error('no row button')
    await user.click(button)
    await Promise.race([
      cache.ensureStarted,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('the panel download never reached cache.ensureOffline')), 4_000)),
    ])
    cache.releaseEnsure()
    await waitFor(() => expect(row.textContent, 'the failure CODE renders in the row (SECURITY-03: codes only)').toContain('NETWORK'), { timeout: 5_000 })
    expect(row.getAttribute('data-state'), 'FR-206.2: the failed row exposes data-state="failed"').toBe('failed')
    expect(row.textContent, 'the row falls back to the honest download affordance (retryable)').toContain('Make available offline')
  })

  test('CC-206.1: a partially cached row renders the `partial` state (bytes present, not offline-ready)', async () => {
    const cache = createFakeCache()
    const spec = MODEL_REGISTRY[SHERPA]
    if (spec === undefined) throw new Error('registry row missing')
    for (const url of planned(spec).slice(0, 2)) cache.downloaded.set(url, new Uint8Array(1024))
    await mountPanel(cache)
    const row = screen.getByTestId(rowId(SHERPA))
    expect(row.textContent, 'a partial row still offers the download').toContain('Make available offline')
    expect(row.getAttribute('data-state'), 'FR-206.2: bytes-present-but-not-ready renders data-state="partial" (never a silent half-state)').toBe('partial')
  })
})
