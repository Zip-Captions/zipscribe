// CC-206.1 (L2, jsdom): the panel's confirm-ANSWERING path — the surface
// review round 1 F-2 (mutation kill-check (b)) found untested: removing
// `manager.confirmDownload(...)` from the panel's confirm dialog reddened
// NOTHING, because the frozen L2 leg used the 71 MB sherpa row (under the
// gate) and every L5 boot carries `?ziptest=1` (auto-confirm opts out of the
// gate entirely). This leg boots the panel WITHOUT ziptest (jsdom
// `location.search` is empty → `loadModel(id, undefined)`) on a > 100 MB
// registry row (whisper-tiny, approxBytes 125 MB > LARGE_DOWNLOAD_CONFIRM_BYTES)
// and pins the panel's documented confirm semantics
// (OfflineModelsPanel.tsx § FR-204.5/US-204.3, manager.ts § confirm gate):
//   1. the >100 MB `model:confirm-required` gate holds the sequence with
//      ZERO bytes — `cache.ensureOffline` is never entered until the panel
//      answers (the #71 zero-byte stall is exactly this state going
//      unanswered forever);
//   2. the panel ANSWERS: `model-download-confirm` (role=alertdialog) offers
//      "Download and continue"; clicking it resumes the SAME in-flight
//      sequence (single-flight ⇒ exactly ONE `ensureOffline` call), the
//      progressbar MOVES from real manager events and the row lands Stored
//      with bytes actually in the cache (progress moves; not the stall);
//   3. unanswered ⇒ the gate keeps holding (asserted in stage 1).
//
// Non-vacuity: the pre-answer asserts prove zero progress (ensureOffline
// never called, store empty); the post-answer asserts would never resolve if
// the answering were unhooked (the kill-check red). SECURITY-03: registry
// ids/sizes and codes only.
// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { OfflineModelsPanel } from '@ui/pwa/OfflineModelsPanel'
import { MODEL_REGISTRY, modelFileUrl } from '@engine/model/registry'
import { LARGE_DOWNLOAD_CONFIRM_BYTES } from '@engine/model/manager'
import type { ModelSpec } from '@engine/model/registry'
import type { ModelCache } from '@engine/model/cache'
import type { PersistenceDeps } from '@state/services/persistence'

/** The > 100 MB confirm-gate row (125 MB registry figure). */
const TINY = 'whisper-tiny_timestamped@51724429'
const rowId = (id: string): string => `offline-model-row-${id}`

function planned(spec: ModelSpec): string[] {
  return [...spec.files.map((file) => modelFileUrl(spec, file)), ...spec.runtimeWasm.map((path) => new URL(path, 'http://localhost').href)]
}

interface FakeCache extends ModelCache {
  /** URL → verified bytes (the fake's store — bytes only move through `ensureOffline`). */
  downloaded: Map<string, Uint8Array<ArrayBuffer>>
  /** Every `ensureOffline` entry, in call order (the zero-bytes-until-confirmed witness). */
  ensureCalls: string[]
  /** Resolves the FIRST time the manager enters `ensureOffline`. */
  ensureStarted: Promise<void>
  releaseEnsure(): void
  /** Releases ONE gated post-ensure `matchCached` (per-file byte arrival). */
  releaseMatch(): void
}

function createFakeCache(): FakeCache {
  const downloaded = new Map<string, Uint8Array<ArrayBuffer>>()
  const ensureCalls: string[] = []
  let entered: () => void = () => undefined
  const ensureStarted = new Promise<void>((resolve) => {
    entered = resolve
  })
  let ensureGate: () => void = () => undefined
  const ensureRelease = new Promise<void>((resolve) => {
    ensureGate = resolve
  })
  const matchWaiters: (() => void)[] = []
  return {
    downloaded,
    ensureCalls,
    ensureStarted,
    releaseEnsure: () => ensureGate(),
    releaseMatch: () => matchWaiters.shift()?.(),
    async ensureOffline(id: string): Promise<void> {
      ensureCalls.push(id)
      entered()
      await ensureRelease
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

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

interface RowSamples {
  bars: number[]
  mbWhileDownloading: boolean
  barWhileDownloading: boolean
}

function observeRow(id: string): RowSamples & { scan(): void; stop(): void } {
  const row = screen.getByTestId(rowId(id))
  const samples: RowSamples = { bars: [], mbWhileDownloading: false, barWhileDownloading: false }
  const scan = (): void => {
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
  return Object.assign(samples, { scan, stop: () => observer.disconnect() })
}

beforeEach(() => {
  // Panel mount seeding fetches `/.cache/ci-registry.json` and
  // `ensureSileroCached` falls back to the pinned URLs — production no-ops
  // on absence; in jsdom every fetch is refused (hermetic).
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('no network in L2')))
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('CC-206.1 (L2): the panel ANSWERS model:confirm-required for a > 100 MB download (guards kill-check (b))', () => {
  test('CC-206.1: >100 MB panel download holds ZERO bytes at the confirm gate, then the panel\'s "Download and continue" answer resumes the SAME sequence to Stored', async () => {
    const spec = MODEL_REGISTRY[TINY]
    if (spec === undefined) throw new Error('registry row missing')
    // The leg is honest only for a row that ACTUALLY crosses the gate.
    expect(spec.approxBytes, 'the chosen row exceeds the 100 MB confirm gate (else this leg tests nothing)').toBeGreaterThan(LARGE_DOWNLOAD_CONFIRM_BYTES)

    const cache = createFakeCache()
    await act(async () => {
      render(<OfflineModelsPanel modelCache={cache} persistenceDeps={persistenceDeps} onClose={() => undefined} />)
    })
    const row = await screen.findByTestId(rowId(TINY), undefined, { timeout: 5_000 })
    expect(row.textContent, 'the row starts honest: nothing cached').toContain('Make available offline')

    const user = userEvent.setup()
    const button = row.querySelector('button')
    if (button === null) throw new Error('no row button')
    await user.click(button)

    // Stage 1 — the gate HOLDS (documented manager semantics: zero bytes
    // fetched until confirmed; unanswered ⇒ forever — the #71 stall shape):
    const dialog = await screen.findByTestId('model-download-confirm', undefined, { timeout: 5_000 })
    expect(dialog.getAttribute('role'), 'the confirm gate surfaces as an alertdialog').toBe('alertdialog')
    // Settle: if the gate did NOT hold, `ensureOffline` would already have
    // been entered (the manager reaches it synchronously after the gate).
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    })
    expect(cache.ensureCalls, 'the >100 MB gate holds the sequence with ZERO bytes — ensureOffline is NEVER entered before the answer').toEqual([])
    expect(cache.downloaded.size, 'no bytes moved while the gate holds').toBe(0)

    // Stage 2 — the panel ANSWERS (the F-2 unhooked surface): click
    // "Download and continue" → manager.confirmDownload resumes.
    const observer = observeRow(TINY)
    await user.click(screen.getByTestId('model-download-confirm-button'))
    await waitFor(() => expect(screen.queryByTestId('model-download-confirm'), 'the dialog closes on the answer').toBeNull(), { timeout: 5_000 })
    await Promise.race([
      cache.ensureStarted,
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('the panel never answered the confirm gate — the download stalls at ZERO bytes (kill-check (b) regression)')), 4_000)),
    ])
    expect(cache.ensureCalls, 'the answer resumes the SAME single-flight sequence — exactly ONE ensureOffline').toEqual([TINY])

    cache.releaseEnsure()
    for (let i = 0; i < spec.files.length; i += 1) {
      await act(async () => {
        cache.releaseMatch()
        await flush()
      })
      observer.scan()
    }
    observer.stop()

    // Progress TRUTH after the answer (moves; not the stall): the compile
    // phase lands 100 from real manager events.
    const bars = observer.bars.filter((value) => Number.isFinite(value))
    expect(bars.length, 'a role=progressbar rendered after the answer').toBeGreaterThan(0)
    expect(bars.every((value) => value >= 0 && value <= 100), `progress bounded 0..100: ${bars.join(',')}`).toBe(true)
    expect(bars.every((value, index) => index === 0 || value >= (bars[index - 1] ?? 0)), `progress monotonic (no faked easing): ${bars.join(',')}`).toBe(true)
    const distinct = new Set(bars).size
    expect(distinct >= 2 || bars.at(-1) === 100, `progress MOVES after the answer: >= 2 distinct values or monotonic to 100; saw «${bars.join(',')}»`).toBe(true)
    expect(observer.barWhileDownloading, 'the progressbar rendered WHILE the row said "Downloading…"').toBe(true)

    await act(async () => {
      await flush()
    })
    await waitFor(() => expect(row.textContent, 'the answered download COMPLETES to Stored').toContain('Remove'), { timeout: 5_000 })
    expect(row.getAttribute('data-state'), 'the row lands honestly stored').toBe('stored')
    expect(cache.downloaded.size, 'bytes actually moved (every planned URL in the cache — not a zero-byte completion)').toBe(planned(spec).length)
  })
})
