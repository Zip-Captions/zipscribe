// unit-09 (CC-09.3) — the STRICT diar model-presence gate (node side).
//
// The frozen unit-06 gate `e2e/diarization/helpers/diarization.ts`
// `assertDiarModelCachePresent` counts ANY `.json` as a "model file", so a
// row with only config JSON passes while `onnx/model.onnx` is absent (the
// exact broken-cache state behind #69's silent diarization). That helper is
// frozen (additions-only) — this is the unit-09 replacement gate, defined
// against the FROZEN registry itself: every file `DIAR_MODEL_REGISTRY`
// declares for both rows must exist under `.cache/models/<dir>/<path>` with
// the declared byte size. A directory of only `.json` must NOT count.
//
// SECURITY-03: paths, sizes and codes only — never content.
import { statSync } from 'node:fs'
import { join } from 'node:path'
import { DIAR_MODEL_REGISTRY } from '../../src/engine/model/registry'
import { REPO_ROOT } from './repo'

export interface DiarArtifactRow {
  /** The frozen `DIAR_MODEL_REGISTRY` key, e.g. 'pyannote-segmentation-3-0@733a93b6'. */
  modelId: string
  /** models-fetch cache directory (`.cache/models/<cacheDir>`). */
  cacheDir: string
  files: { path: string; bytes: number }[]
}

/** Registry key → models-fetch kebab-case cache dir (the frozen e2e contract,
 *  same mapping the unit-06 harness route uses). */
const CACHE_DIR_BY_ID: Record<string, string> = {
  'pyannote-segmentation-3-0@733a93b6': 'pyannote-segmentation-3-0',
  'eres2net-base-3dspeaker@e63c3752': 'eres2net-base-3dspeaker',
}

/** The two pinned rows, straight from the FROZEN registry (never a copy). */
export function diarArtifactRows(): DiarArtifactRow[] {
  return Object.values(DIAR_MODEL_REGISTRY).map((spec) => {
    const cacheDir = CACHE_DIR_BY_ID[spec.id]
    if (cacheDir === undefined) throw new Error(`unit-09 gate: no cache-dir mapping for diar row ${spec.id} (registry gained a row — extend CACHE_DIR_BY_ID)`)
    return { modelId: spec.id, cacheDir, files: spec.files.map((f) => ({ path: f.path, bytes: f.bytes })) }
  })
}

export interface DiarPresence {
  ok: boolean
  /** '<cacheDir>/<file>' for every declared artifact missing or size-mismatched. */
  missing: string[]
}

/**
 * The strict presence predicate (CC-09.3): EVERY declared registry file of
 * BOTH pinned rows exists under `rootDir` with the declared byte size.
 * Existence of arbitrary `.json` files is irrelevant — the real ONNX
 * artifacts are what diarization needs (the frozen any-`.json` gate bug).
 */
export function diarArtifactsPresent(rootDir: string = join(REPO_ROOT, '.cache', 'models')): DiarPresence {
  const missing: string[] = []
  for (const row of diarArtifactRows()) {
    for (const file of row.files) {
      const path = join(rootDir, row.cacheDir, file.path)
      if (!path.startsWith(join(rootDir, row.cacheDir))) throw new Error('artifact path escaped the cache root')
      let size = -1
      try {
        size = statSync(path).size
      } catch {
        size = -1
      }
      if (size !== file.bytes) missing.push(`${row.cacheDir}/${file.path}`)
    }
  }
  return { ok: missing.length === 0, missing }
}

/** Throw with the actionable setup instruction (never during a networked run). */
export function assertRealDiarArtifactsPresent(rootDir?: string): void {
  const presence = diarArtifactsPresent(rootDir)
  if (!presence.ok) {
    throw new Error(`diar model cache incomplete: ${presence.missing.join(', ')} missing/size-mismatched under .cache/models/ — run \`pnpm models:fetch\` (setup step, never during a test)`)
  }
}
