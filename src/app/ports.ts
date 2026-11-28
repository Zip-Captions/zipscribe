// Production seam implementations for the app composition root (unit-101
// wiring, FR-2.0.x). Every member implements a frozen contract shape from
// `tests/unit/workbench/unit101-api-contract.d.ts`; the L2 suites keep their
// own doubles in `tests/unit/workbench/helpers/`. SECURITY-03: nothing here
// logs or derives strings from user content — failures are codes only.

import { createZipscribeModelCache, modelSpecPresence } from '../engine/model/adapters/browser-cache'
import { MODEL_REGISTRY } from '../engine/model/registry'
import { probeCapabilities } from '../engine/model/capability'
import type { Capabilities, CapabilityEnv } from '../engine/model/capability'
import type { ModelId } from '../engine/protocol'
import type { MediaAsset } from '../engine/model'
import type { CapabilitySnapshot, ModelCachePort } from '../state/jobs'
import type { SettingsStorage } from '../state/settings'
import { buildProjectFromAsset } from '../state/project'
import { createEngineCaptionImportPort } from '../state/services/caption-import'
import type { CaptionImportResult, ImportCaptionsService } from '../state/services/intake'

/**
 * Settings persistence over localStorage — unit-101's stopgap until unit-106
 * ships the IDB adapter over the same async `SettingsStorage` seam. Reads
 * never throw (private mode / disabled storage behave like a first run);
 * writes are best-effort (the settings slice already fire-and-forgets).
 */
export function createLocalStorageSettings(): SettingsStorage {
  return {
    get(key: string): Promise<string | null> {
      try {
        return Promise.resolve(localStorage.getItem(key))
      } catch {
        return Promise.resolve(null)
      }
    },
    set(key: string, value: string): Promise<void> {
      try {
        localStorage.setItem(key, value)
      } catch {
        // Quota/private-mode: persistence retries on the next setter.
      }
      return Promise.resolve()
    },
  }
}

/**
 * Offline-readiness over the FR-03.6 model cache (`zipscribe-models`): only
 * SHA-verified rows count as cached (engine/model/cache re-verifies on read).
 * FR-204.2 EXTENDS: the browser configuration (canonical same-origin keys +
 * weights mirror — `createZipscribeModelCache`) is shared with the ASR
 * worker, and `isOfflineReady` answers the fast-fail preflight with a cheap
 * presence probe.
 */
export function createProductionModelCache(): ModelCachePort {
  const cache = createZipscribeModelCache()
  return {
    listCached(): Promise<ModelId[]> {
      return cache.listCached().then((entries) => entries.filter((entry) => entry.offlineReady).map((entry) => entry.id))
    },
    async isOfflineReady(id: ModelId): Promise<boolean> {
      const spec = MODEL_REGISTRY[id]
      if (spec === undefined) return false
      return modelSpecPresence(spec)
    },
  }
}

/**
 * UNIT-07 SEAM placeholder (unit-07 `engine/captions` is not merged — frozen
 * contract § @state/services/intake): `sniff` reports every file as not a
 * caption we accept, so caption drops surface as `UNSUPPORTED_CAPTION`
 * rejections — never silent ones (CC-101.2). `importCaptions` is unreachable
 * while sniff denies; the code is a fixed constant (SECURITY-03).
 */
export function createPendingUnit07ImportService(): ImportCaptionsService {
  return {
    sniff: () => Promise.resolve(null),
    importCaptions: () => Promise.reject(new Error('unit07_not_merged')),
  }
}

/**
 * unit-112 (FR-112.1): the REAL caption importer for the composition root.
 * Sniff and import go through the SAME engine code path as the drop dialog —
 * `createEngineCaptionImportPort().analyze` → dynamic `import()` of
 * `engine/captions/import`, so the parse pipeline stays in a lazy chunk
 * (check-bundle + the CC-112.7 static leg pin that the entry graph never
 * reaches it). `sniff` is the engine's own extension+content sniff (FR-07.2)
 * read out of the report: anything the parser rejects classifies as
 * `null` = not a caption we accept (intake turns that into a CODED
 * `UNSUPPORTED_CAPTION` rejection — the never-silent CC-101.2 contract).
 * The parse result is cached per File so a classify-then-import drop parses
 * exactly once. SECURITY-03: nothing here logs; failures are engine CODES.
 */
export function createEngineImportCaptionsService(): ImportCaptionsService {
  const port = createEngineCaptionImportPort()
  // A stand-in project for the standalone (pre-project) intake parse: source
  // mode never reads it (the mapper mints its own blocks/speakers; US-07.1
  // pins that the input project is never mutated), it exists only to satisfy
  // the frozen `importCaptions(project, …)` shape. Built through the ONE
  // canonical construction path (project.ts) so defaults stay honest.
  const sniffAsset: MediaAsset = {
    id: 'intake-parse',
    name: '',
    kind: 'video',
    container: '',
    audioCodec: null,
    videoCodec: null,
    duration: 0,
    width: 0,
    height: 0,
    fps: 0,
    fingerprint: { name: '', size: 0, durationMs: 0, sampleHashes: ['', '', ''] },
  }
  const parseProject = buildProjectFromAsset(sniffAsset, undefined, 0)
  const parsedByFile = new WeakMap<File, Promise<CaptionImportResult>>()

  function parse(file: File): Promise<CaptionImportResult> {
    const hit = parsedByFile.get(file)
    if (hit !== undefined) return hit
    const pending = (async (): Promise<CaptionImportResult> => {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const outcome = await port.analyze(parseProject, { name: file.name, bytes }, { speakerPrefixes: 'auto' })
      return { report: outcome.report, blocks: outcome.blocks }
    })()
    parsedByFile.set(file, pending)
    return pending
  }

  return {
    async sniff(file) {
      try {
        const { report } = await parse(file)
        return report.format
      } catch {
        // Engine rejection (UNRECOGNIZED_FORMAT / decode failure) — intake
        // reports the CODE (IN.1 discipline); classification is the honest null.
        return null
      }
    },
    importCaptions(file) {
      return parse(file)
    },
  }
}

/** Canonical WebAssembly SIMD validation vector (i8x16 opcodes — the
 * emscripten feature-detection module; validate() is the probe, never run). */
const WASM_SIMD_VECTOR = new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11])

interface NavigatorWithMemory extends Navigator {
  /** Chromium-only, coarse (GB); `undefined` = not exposed → never gates. */
  deviceMemory?: number
  /** WebGPU entry point (not in lib.dom — same shape `CapabilityEnv` expects). */
  gpu?: { requestAdapter(): Promise<unknown> }
}

function environmentFromGlobals(): CapabilityEnv {
  const nav = typeof navigator === 'undefined' ? null : (navigator as NavigatorWithMemory)
  const gpu = nav?.gpu ?? null
  return {
    navigator:
      nav === null
        ? null
        : {
            gpu: gpu === null ? null : { requestAdapter: () => gpu.requestAdapter() },
            deviceMemory: nav.deviceMemory ?? null,
          },
    wasmSimd: typeof WebAssembly !== 'undefined' && WebAssembly.validate(WASM_SIMD_VECTOR),
    audioDecoder: typeof AudioDecoder !== 'undefined',
    audioEncoder: typeof AudioEncoder !== 'undefined',
    videoEncoder: typeof VideoEncoder !== 'undefined',
    online: nav?.onLine ?? true,
  }
}

/** FR-2.0.3: capability → the jobs-store snapshot (tier chip / T4 screen).
 *  `probeCapabilities` never throws out of the adapter (US-1.1.1). */
export async function probeDeviceCapability(): Promise<CapabilitySnapshot> {
  const caps = await probeCapabilities(environmentFromGlobals())
  return { tier: caps.tier, reasons: caps.reasons }
}

/** unit-202 (FR-202.2): the FULL capability record (encoder flags intact) for
 *  the export dialog's burn-in gate. The jobs store keeps the tier-shaped
 *  snapshot only (unit-03 frozen) — the flags ride this separate read. */
export async function probeFullCapability(): Promise<Capabilities> {
  return probeCapabilities(environmentFromGlobals())
}
