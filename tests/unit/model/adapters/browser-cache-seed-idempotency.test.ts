// CC-206.2 (L2, engine-level): regression guard for the DISCLOSED presence-
// idempotent `seedSpecFromMirror` fix (src/engine/model/adapters/browser-cache.ts,
// PR #81 disclosed defect #1 — review round 1 F-3, kill-check (f): no test
// pinned it and the L5 estimate floor could not see the inflation). The bug:
// two specs sharing `runtimeWasm` keys + a Remove of one deletes the SHARED
// keys (unit-03 `planEntries` are per-spec, cache.ts `removeCached`), which
// flips the surviving spec's coarse presence to false — the pre-fix seeder
// re-fetched EVERY planned URL, re-downloading the survivor's verified model
// bytes a second time (reviewer reproduced the 166 → 323 MB storage-estimate
// inflation). Offline-availability integrity (CC-206.2) requires "Remove
// reverses honestly" to STAY reversed across a re-seed: only actually-missing
// URLs may be fetched.
//
// Seam: the REAL `seedSpecFromMirror` + the REAL `createModelCache` over an
// injected store (unit-03 doctrine re-applied here), with a fetch spy on the
// sanctioned same-origin mirror route (`.agent/AGENTS.md` § Network: tests
// never touch the network; the mirror is the honest local source, so counting
// its fetches IS the re-fetch witness the L5 estimate could not see).
// SECURITY-03: mock ids/numbers only, no content.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { createModelCache, sha256Hex } from '../../../../src/engine/model/cache'
import type { CacheLike } from '../../../../src/engine/model/cache'
import { seedSpecFromMirror } from '@engine/model/adapters/browser-cache'
import { modelFileUrl } from '@engine/model/registry'
import type { ModelSpec } from '@engine/model/registry'

const SELF_ORIGIN = 'http://localhost'
const REVISION = 'ab'.repeat(20) // 40-hex (the pinned-URL doctrine the mirror router requires)
/** The runtimeWasm key BOTH mock specs share (the defect trigger). */
const SHARED_WASM = '/wasm/shared-runtime.wasm'

function bytes(length: number, seed: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(length))
  for (let i = 0; i < length; i += 1) out[i] = (i * 31 + seed) % 256
  return out
}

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

interface MockFile {
  path: string
  body: Uint8Array<ArrayBuffer>
  sha256: string
}

async function mockFiles(entries: { path: string; body: Uint8Array<ArrayBuffer> }[]): Promise<MockFile[]> {
  return Promise.all(entries.map(async (entry) => ({ ...entry, sha256: await sha256Hex(entry.body) })))
}

function mockSpec(id: string, repo: string, files: MockFile[], runtimeWasm: string[]): ModelSpec {
  return {
    id,
    engine: 'transformers-whisper',
    repo,
    revision: REVISION,
    files: files.map((file) => ({ path: file.path, sha256: file.sha256, bytes: file.body.byteLength })),
    approxBytes: files.reduce((sum, file) => sum + file.body.byteLength, 0),
    languages: ['*'],
    punctuation: false,
    confidence: false,
    languageDetect: false,
    timestampMode: 'none',
    license: 'MIT',
    tierHint: 'T2',
    runtimeWasm,
    enOnly: false,
  }
}

// Registry doctrine re-applied to the mocks: every pinned file verifies
// against its served bytes (deterministic bodies → digests before specs).
const A_FILES = await mockFiles([
  { path: 'config.json', body: bytes(96, 3) },
  { path: 'tokenizer.json', body: bytes(1024, 11) },
  { path: 'onnx/model.onnx', body: bytes(4096, 29) },
])
const B_FILES = await mockFiles([
  { path: 'config.json', body: bytes(128, 5) },
  { path: 'tokenizer.json', body: bytes(2048, 13) },
  { path: 'onnx/model.onnx', body: bytes(4096, 47) },
])
const WASM_BODIES = new Map<string, Uint8Array<ArrayBuffer>>([
  [SHARED_WASM, bytes(4096, 71)],
  ['/wasm/a-only.wasm', bytes(512, 73)],
  ['/wasm/b-only.wasm', bytes(512, 79)],
])

const SPEC_A = mockSpec('mock-seed-a@0000aaaa', 'onnx-community/mock_seed_a', A_FILES, [SHARED_WASM, '/wasm/a-only.wasm'])
const SPEC_B = mockSpec('mock-seed-b@0000bbbb', 'onnx-community/mock_seed_b', B_FILES, [SHARED_WASM, '/wasm/b-only.wasm'])

/** The mirror URL `seedSpecFromMirror` fetches for one file of `spec`
 *  (the `models:fetch` cache dir: repo `_` → `-`). */
function fileMirror(spec: ModelSpec, path: string): string {
  const repo = spec.repo.split('/').at(-1)?.replace(/_/g, '-') ?? ''
  return `/.cache/models/${repo}/${path}`
}
const wasmKey = (path: string): string => new URL(path, SELF_ORIGIN).href

function serveMirror(): string[] {
  const requested: string[] = []
  const bodies = new Map<string, Uint8Array<ArrayBuffer>>()
  for (const [spec, files] of [
    [SPEC_A, A_FILES],
    [SPEC_B, B_FILES],
  ] as const) {
    for (const file of files) bodies.set(fileMirror(spec, file.path), file.body)
  }
  for (const [path, body] of WASM_BODIES) bodies.set(wasmKey(path), body)
  const spy = (url: unknown): Promise<Response> => {
    const text = String(url)
    requested.push(text)
    const body = bodies.get(text)
    return Promise.resolve(body === undefined ? new Response(null, { status: 404 }) : new Response(body.slice()))
  }
  vi.stubGlobal('fetch', spy)
  return requested
}

function countFetches(requested: string[], url: string): number {
  return requested.filter((entry) => entry === url).length
}

function totalBytes(stored: Map<string, Uint8Array<ArrayBuffer>>): number {
  let total = 0
  for (const body of stored.values()) total += body.byteLength
  return total
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CC-206.2: seedSpecFromMirror is presence-idempotent (guards the disclosed PR #81 fix)', () => {
  test('CC-206.2: re-seeding a model whose SHARED runtimeWasm was removed with a sibling fetches ONLY the missing shared key — never a re-fetch of the survivor\'s verified bytes', async () => {
    const requested = serveMirror()
    const store = makeStore()
    const cache = createModelCache({ registry: { [SPEC_A.id]: SPEC_A, [SPEC_B.id]: SPEC_B }, cacheStore: store, selfOrigin: SELF_ORIGIN })

    // Both models land via the seeding path (the panel mount seeds them).
    await expect(seedSpecFromMirror(cache, SPEC_A)).resolves.toBe(true)
    await expect(seedSpecFromMirror(cache, SPEC_B)).resolves.toBe(true)
    // The shared key was fetched ONCE (the second seed skipped it — its
    // presence check already hits; the same fix, earlier in the flow).
    expect(countFetches(requested, wasmKey(SHARED_WASM)), 'the shared runtimeWasm is fetched once, not once per sharing spec').toBe(1)
    const afterSeed = [...requested]

    // The defect trigger: Remove model A (panel Remove → removeCached)
    // deletes the shared runtimeWasm key A shares with B — B stays fully
    // verified except for that one shared key.
    await cache.removeCached(SPEC_A.id)
    expect(store.stored.has(wasmKey(SHARED_WASM)), 'the Remove really deleted the shared key').toBe(false)

    // Re-seed B (panel reopen / `Make available offline` re-run → the mount
    // seeding sees B's coarse presence false and calls the seeder again).
    await expect(seedSpecFromMirror(cache, SPEC_B)).resolves.toBe(true)
    const delta = requested.slice(afterSeed.length)
    // THE regression (pre-fix this delta was B's 3 verified files + both wasm
    // keys — the 166→323 MB re-download): exactly the one missing URL.
    expect(delta, 'the re-seed fetched ONLY the actually-missing shared wasm — the survivor\'s verified bytes are never re-downloaded').toEqual([wasmKey(SHARED_WASM)])
    for (const file of B_FILES) {
      expect(countFetches(requested, fileMirror(SPEC_B, file.path)), `the re-seed did not re-fetch ${file.path} (verified bytes stay where they are)`).toBe(1)
    }
    expect(countFetches(requested, wasmKey(SHARED_WASM)), 'the shared key was fetched exactly twice in the scenario: seed A + the honest re-fetch after Remove').toBe(2)

    // Storage truth: the store holds B alone (its files + its two wasm keys)
    // at their pinned sizes — usage does NOT balloon past the survivor.
    const expectedTotal =
      B_FILES.reduce((sum, file) => sum + file.body.byteLength, 0) + (WASM_BODIES.get(SHARED_WASM)?.byteLength ?? 0) + (WASM_BODIES.get('/wasm/b-only.wasm')?.byteLength ?? 0)
    expect(totalBytes(store.stored), 'total cached bytes stay bounded at the survivor\'s own pinned sizes').toBe(expectedTotal)
    const rows = await cache.listCached()
    expect(rows.find((row) => row.id === SPEC_B.id)?.offlineReady, 'B is still honestly offline-ready after the re-seed').toBe(true)
    expect(rows.find((row) => row.id === SPEC_A.id)?.offlineReady, 'A stays removed (the Remove is still honestly reversed)').toBe(false)
    const aWeights = A_FILES[2]
    if (aWeights === undefined) throw new Error('mock fixture lost its weights file')
    expect(store.stored.has(modelFileUrl(SPEC_A, { path: aWeights.path, sha256: aWeights.sha256, bytes: aWeights.body.byteLength })), 'A\'s model bytes are gone — the release the user asked for was not undone').toBe(false)
  })

  test('CC-206.2: seeding a spec whose every planned URL is already cached fetches NOTHING (skip-cached branch, never re-hashes the world)', async () => {
    const requested = serveMirror()
    const store = makeStore()
    const cache = createModelCache({ registry: { [SPEC_A.id]: SPEC_A, [SPEC_B.id]: SPEC_B }, cacheStore: store, selfOrigin: SELF_ORIGIN })
    await expect(seedSpecFromMirror(cache, SPEC_A)).resolves.toBe(true)
    const afterSeed = [...requested]
    await expect(seedSpecFromMirror(cache, SPEC_A)).resolves.toBe(true)
    expect(requested.slice(afterSeed.length), 'an already-cached spec re-seeds with ZERO mirror fetches').toEqual([])
  })
})
