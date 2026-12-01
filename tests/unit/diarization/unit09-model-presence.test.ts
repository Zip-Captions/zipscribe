// unit-09 (CC-09.3, L2): the diar model-presence gate must require the REAL
// registry-declared artifacts — a cache directory holding only `.json`
// (config/preprocessor JSON) must NOT count as "model present". The frozen
// unit-06 e2e gate (e2e/diarization/helpers/diarization.ts:39-50, any
// `.onnx|bin|json|wav` file) passes on exactly that broken state — it is
// frozen (additions-only), so unit-09 adds its own stricter gate
// (tests/helpers/diar-artifacts.ts, defined against the frozen
// `DIAR_MODEL_REGISTRY`) and pins its strictness here. No network: the
// predicate reads the local `pnpm models:fetch` cache layout only.
//
// Gates-child run: this suite is coverage-bearing (state/engine-adjacent) and
// NEVER child-skips ([106-ADJ 5]).
import { mkdirSync, mkdtempSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { REPO_ROOT } from '../../helpers/repo'
import { assertRealDiarArtifactsPresent, diarArtifactRows, diarArtifactsPresent } from '../../helpers/diar-artifacts'
import { DIAR_MODEL_REGISTRY } from '../../../src/engine/model/registry'

const NIGHT = join(REPO_ROOT, '.night')

function scratchRoot(tag: string): string {
  mkdirSync(NIGHT, { recursive: true })
  return mkdtempSync(join(NIGHT, `unit09-presence-${tag}-`))
}

function writeArtifact(root: string, cacheDir: string, path: string, bytes: number): void {
  const dir = join(root, cacheDir, path.slice(0, path.lastIndexOf('/') + 1))
  mkdirSync(dir, { recursive: true })
  const file = join(root, cacheDir, path)
  writeFileSync(file, Buffer.alloc(0))
  // Sparse-allocate the declared size (the pinned ONNX rows are ~6 MB/40 MB —
  // no need to materialize bytes a size-only predicate never reads).
  truncateSync(file, bytes)
}

describe('CC-09.3: the diar presence gate requires the real registry-declared artifact', () => {
  test('CC-09.3: a cache directory containing only .json files does NOT count — every declared ONNX artifact is required', () => {
    const rows = diarArtifactRows()
    expect(rows.map((row) => row.modelId).sort(), 'both pinned DIAR_MODEL_REGISTRY rows are gated').toEqual(['eres2net-base-3dspeaker@e63c3752', 'pyannote-segmentation-3-0@733a93b6'])
    const root = scratchRoot('json-only')
    try {
      // Reproduce the exact broken cache the e2e gate let through: configs
      // present, the ONNX artifacts absent.
      for (const row of rows) {
        // Config JSON present, the ONNX artifacts deliberately absent — this
        // is the exact broken state the frozen any-.json gate passed.
        for (const file of row.files) if (file.path.endsWith('.json')) writeArtifact(root, row.cacheDir, file.path, 158)
        mkdirSync(join(root, row.cacheDir), { recursive: true })
      }
      const presence = diarArtifactsPresent(root)
      expect(presence.ok, `the strict gate must REJECT a .json-only cache (the frozen any-.json gate bug): ${presence.missing.join(', ')}`).toBe(false)
      const pyannote = rows.find((row) => row.cacheDir === 'pyannote-segmentation-3-0')
      expect(pyannote?.files.some((f) => f.path === 'onnx/model.onnx'), 'the pyannote row pins onnx/model.onnx as a required artifact').toBe(true)
      expect(presence.missing.some((m) => m.endsWith('.onnx')), 'every missing ONNX artifact is named in the report').toBe(true)
      expect(() => assertRealDiarArtifactsPresent(root), 'assertRealDiarArtifactsPresent throws with the models:fetch instruction on a .json-only cache').toThrow(/models:fetch/u)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('CC-09.3: with every declared artifact at its declared byte size the gate passes, and a truncated ONNX is rejected (real artifact, not a placeholder)', () => {
    const rows = diarArtifactRows()
    const root = scratchRoot('complete')
    try {
      for (const row of rows) for (const file of row.files) writeArtifact(root, row.cacheDir, file.path, file.bytes)
      expect(diarArtifactsPresent(root).ok, 'a cache carrying every registry-declared file at its declared size passes').toBe(true)
      // Truncate the pyannote ONNX by one byte — the gate notices (a stub file
      // named model.onnx must not count either).
      const pyannote = rows.find((row) => row.cacheDir === 'pyannote-segmentation-3-0')
      expect(pyannote).toBeDefined()
      const onnxFile = pyannote?.files.find((f) => f.path === 'onnx/model.onnx')
      expect(onnxFile).toBeDefined()
      truncateSync(join(root, pyannote?.cacheDir ?? '', onnxFile?.path ?? ''), (onnxFile?.bytes ?? 0) - 1)
      const presence = diarArtifactsPresent(root)
      expect(presence.ok, 'a size-mismatched (truncated/stub) ONNX artifact is rejected').toBe(false)
      expect(presence.missing).toContain(`${pyannote?.cacheDir}/onnx/model.onnx`)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test('CC-09.3 (setup gate): both pinned diar artifacts (pyannote onnx/model.onnx + the eres2net ONNX) are present in the LOCAL model cache at their pinned sizes — run pnpm models:fetch, never fetch mid-test', () => {
    // Non-vacuity of the whole CC-09.3 corpus: the registry rows themselves
    // carry the declared artifacts (guards against someone weakening the
    // gate's source).
    const rows = diarArtifactRows()
    expect(Object.keys(DIAR_MODEL_REGISTRY)).toHaveLength(2)
    for (const row of rows) {
      expect(row.files.length, `${row.modelId} declares files`).toBeGreaterThan(0)
      expect(row.files.some((f) => f.path.endsWith('.onnx')), `${row.modelId} declares an ONNX artifact`).toBe(true)
      expect(row.files.every((f) => f.bytes > 0), `${row.modelId} declares byte sizes`).toBe(true)
    }
    const presence = diarArtifactsPresent()
    expect(presence.ok, `local model cache lacks ${presence.missing.join(', ')} — run \`pnpm models:fetch\` (setup step, never during a test)`)
      .toBe(true)
  })
})
