// unit-114 (CC-114.5, #50-A ruling): the honest ASR-adapter capability
// predicate. `MODEL_REGISTRY` is the digest-frozen single source of truth
// and STAYS untouched (unit-114 [RULING]: filter at the popover, registry
// rows remain). The registry fact that matters here: `src/workers/asr.worker.ts`
// builds ONLY the transformers.js/whisper session (`createWhisperEngine`)
// for every id it is handed — so a row whose `engine` names anything else
// has no adapter behind it, loads would 404, and the job would silently
// hang. Only `transformers-whisper` rows can actually run an ASR job.
//
// SECURITY-03: ids and codes only — never content.
import type { ModelId } from '../protocol'
import { MODEL_REGISTRY, type EngineKind } from './registry'

const IMPLEMENTED_ASR_ENGINES: ReadonlySet<EngineKind> = new Set<EngineKind>(['transformers-whisper'])

/** Whether an engine kind named by a registry row has a real ASR adapter
 *  behind the worker. */
export function isAsrEngineImplemented(engine: EngineKind): boolean {
  return IMPLEMENTED_ASR_ENGINES.has(engine)
}

/** The jobs-slice size derivation (`src/state/jobs.ts sizeLabel`) — a
 *  hydrated row's `sizeLabel` is exactly this string, so equality is the
 *  proof that a row IS the registry row (the single-size source, #60/#71
 *  one-size truth). Kept byte-identical to that function. */
export function registrySizeLabel(approxBytes: number): string {
  if (approxBytes >= 1_000_000_000) return `${(approxBytes / 1_000_000_000).toFixed(1)} GB`
  if (approxBytes >= 1_000_000) return `${Math.round(approxBytes / 1_000_000)} MB`
  return `${approxBytes} B`
}

/**
 * The popover's phantom filter (unit-114 [RULING] #50-A): a row is a
 * PROVABLE phantom when the frozen registry carries its id, the registry
 * names an engine with no adapter, and the row's size label agrees with the
 * registry's `approxBytes` — the three together prove it is the registry
 * row, which the worker can never load. A row whose size disagrees with the
 * registry single source is not an adjudicable registry row and renders as
 * given (the popover never hides what it cannot check against the registry).
 */
export function isPhantomAsrRow(id: ModelId, sizeLabel: string): boolean {
  const spec = MODEL_REGISTRY[id]
  if (spec === undefined) return false
  if (isAsrEngineImplemented(spec.engine)) return false
  return sizeLabel === registrySizeLabel(spec.approxBytes)
}
