// CC-206.2 / FR-206.2: the offline panel must be able to seed the Silero VAD
// weights into the model cache so an offline `Transcribe` never dies on a
// missing VAD (issue #71 evidence: VAD is fetched at transcribe time, never
// by the panel). `ensureSileroCached` is the seeding primitive; these are its
// L1 unit tests (mirror-first, canonical-key put, honest failure).

import { describe, expect, test } from 'vitest'
import { createModelCache } from '../../../../src/engine/model/cache'
import type { CacheLike, FetchImpl } from '../../../../src/engine/model/cache'
import { ensureSileroCached } from '@engine/model/adapters/browser-cache'
import { SILERO_HF_URL, SILERO_SAME_ORIGIN_URL } from '@engine/model/silero-assets'

function makeStore(): CacheLike & { stored: Map<string, Uint8Array<ArrayBuffer>> } {
  const stored = new Map<string, Uint8Array<ArrayBuffer>>()
  return {
    stored,
    match: (key) => {
      const hit = stored.get(key)
      return Promise.resolve(hit === undefined ? undefined : new Response(hit.slice()))
    },
    put: (key, body) => {
      stored.set(key, body.slice())
      return Promise.resolve()
    },
    delete: (key) => Promise.resolve(stored.delete(key)),
  }
}

function bytes(length: number, seed = 7): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(length))
  for (let i = 0; i < length; i++) out[i] = (i * 31 + seed) % 256
  return out
}

function responseFor(status: number, body?: Uint8Array<ArrayBuffer>): Response {
  return new Response(body === undefined ? null : body.slice(), { status })
}

describe('ensureSileroCached (CC-206.2 seeding)', () => {
  test('CC-206.2: a cached Silero hit short-circuits without any fetch', async () => {
    const store = makeStore()
    const cache = createModelCache({ cacheStore: store })
    await cache.putCached(SILERO_HF_URL, bytes(64))
    const requested: string[] = []
    const fetchImpl: FetchImpl = (url) => {
      requested.push(url)
      return Promise.resolve(responseFor(200, bytes(64)))
    }
    await expect(ensureSileroCached(cache, fetchImpl)).resolves.toBe(true)
    expect(requested).toEqual([])
  })

  test('CC-206.2: seeds from the same-origin mirror first and puts under the canonical pinned key', async () => {
    const store = makeStore()
    const cache = createModelCache({ cacheStore: store })
    const requested: string[] = []
    const fetchImpl: FetchImpl = (url) => {
      requested.push(url)
      return Promise.resolve(url === SILERO_SAME_ORIGIN_URL ? responseFor(200, bytes(128)) : responseFor(404))
    }
    await expect(ensureSileroCached(cache, fetchImpl)).resolves.toBe(true)
    expect(requested).toEqual([SILERO_SAME_ORIGIN_URL])
    expect(store.stored.has(SILERO_HF_URL)).toBe(true)
    expect(store.stored.get(SILERO_HF_URL)?.byteLength).toBe(128)
    // The stored entry answers the worker's presence read (canonical key).
    await expect(cache.matchCached(SILERO_HF_URL, '')).resolves.not.toBeUndefined()
  })

  test('CC-206.2: a mirror miss falls back to the pinned HF URL', async () => {
    const store = makeStore()
    const cache = createModelCache({ cacheStore: store })
    const requested: string[] = []
    const fetchImpl: FetchImpl = (url) => {
      requested.push(url)
      return Promise.resolve(url === SILERO_HF_URL ? responseFor(200, bytes(96)) : responseFor(404))
    }
    await expect(ensureSileroCached(cache, fetchImpl)).resolves.toBe(true)
    expect(requested).toEqual([SILERO_SAME_ORIGIN_URL, SILERO_HF_URL])
    expect(store.stored.get(SILERO_HF_URL)?.byteLength).toBe(96)
  })

  test('CC-206.2: an empty mirror body is treated as a miss, not stored', async () => {
    const store = makeStore()
    const cache = createModelCache({ cacheStore: store })
    const fetchImpl: FetchImpl = (url) =>
      Promise.resolve(url === SILERO_HF_URL ? responseFor(200, bytes(32)) : responseFor(200, bytes(0)))
    await expect(ensureSileroCached(cache, fetchImpl)).resolves.toBe(true)
    expect(store.stored.get(SILERO_HF_URL)?.byteLength).toBe(32)
  })

  test('CC-206.2: every source failing (throw + 404) returns false and caches nothing', async () => {
    const store = makeStore()
    const cache = createModelCache({ cacheStore: store })
    const fetchImpl: FetchImpl = (url) =>
      url === SILERO_SAME_ORIGIN_URL ? Promise.reject(new Error('offline')) : Promise.resolve(responseFor(404))
    await expect(ensureSileroCached(cache, fetchImpl)).resolves.toBe(false)
    expect(store.stored.size).toBe(0)
  })

  test('CC-206.2: a throwing presence read falls through to fetching, not crashing', async () => {
    const store = makeStore()
    const cache = createModelCache({ cacheStore: store })
    store.match = (key) => (key === SILERO_HF_URL ? Promise.reject(new Error('store boom')) : Promise.resolve(undefined))
    const fetchImpl: FetchImpl = () => Promise.resolve(responseFor(200, bytes(48)))
    await expect(ensureSileroCached(cache, fetchImpl)).resolves.toBe(true)
  })
})

describe('silero-assets constants (CC-206.2)', () => {
  test('CC-206.2: the mirror URL is same-origin and the HF URL is a pinned 40-hex revision', () => {
    expect(SILERO_SAME_ORIGIN_URL.startsWith('/')).toBe(true)
    expect(SILERO_SAME_ORIGIN_URL).toBe('/.cache/models/silero-vad/onnx/model.onnx')
    expect(SILERO_HF_URL.startsWith('https://')).toBe(true)
    expect(SILERO_HF_URL).toMatch(/\/resolve\/[0-9a-f]{40}\//u)
  })
})
