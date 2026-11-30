// unit-114 (CC-114.5, L1): the ASR-adapter capability predicate — the
// honest registry/engine fact behind the popover phantom filter (#50-A
// ruling: MODEL_REGISTRY stays; the popover drops rows the worker can never
// load). Truth anchors are read through the frozen registry itself, never
// hand-copied lists. SECURITY-03: ids/codes only.
import { describe, expect, test } from 'vitest'
import { MODEL_REGISTRY } from '@engine/model/registry'
import { isAsrEngineImplemented, isPhantomAsrRow, registrySizeLabel } from '@engine/model/asr-adapter-support'

describe('unit-114: ASR adapter capability predicate (#50-A)', () => {
  test('CC-114.5: only the transformers-whisper engine kind is implemented', () => {
    expect(isAsrEngineImplemented('transformers-whisper')).toBe(true)
    expect(isAsrEngineImplemented('sherpa-wasm')).toBe(false)
    expect(isAsrEngineImplemented('cactus-whistle')).toBe(false)
  })

  test('CC-114.5: registry-truth phantom rows are provable (adapter-less engine + registry size label)', () => {
    for (const spec of Object.values(MODEL_REGISTRY)) {
      const truthSize = registrySizeLabel(spec.approxBytes)
      if (spec.engine === 'transformers-whisper') {
        expect(isPhantomAsrRow(spec.id, truthSize), `adapter-backed row ${spec.id} is never a phantom`).toBe(false)
      } else {
        expect(isPhantomAsrRow(spec.id, truthSize), `#50-A phantom row ${spec.id} (engine ${spec.engine}) must be provable from registry truth`).toBe(true)
      }
    }
  })

  test('CC-114.5: rows that disagree with the registry size single source are not adjudicated', () => {
    const sherpa = 'sherpa-zipformer-en-int8@11a70a47'
    const spec = MODEL_REGISTRY[sherpa]
    if (spec === undefined) throw new Error('registry drifted — fixture must read the single source')
    // A foreign row that merely carries a phantom id (and a size that is NOT
    // the registry figure) renders as given — the popover only hides what it
    // can prove against the registry.
    expect(isPhantomAsrRow(sherpa, '999 MB')).toBe(false)
    // Unknown ids are never phantoms.
    expect(isPhantomAsrRow('not-in-registry@00000000', '1 MB')).toBe(false)
  })

  test('CC-114.5: registrySizeLabel mirrors the jobs-slice single-size derivation', () => {
    expect(registrySizeLabel(125_000_000)).toBe('125 MB')
    expect(registrySizeLabel(1_500_000_000)).toBe('1.5 GB')
    expect(registrySizeLabel(1_000)).toBe('1000 B')
  })
})
