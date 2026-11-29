// CC-114.5 (L2, jsdom, unit-114): the Transcribe popover lists ONLY engines
// with a real adapter — the #50-A ruling ("phantom models: popover lists
// cactus-whistle/sherpa-zipformer, but src/workers/asr.worker.ts:236 builds
// the whisper loader for ANY registry id → 404s → silent hang"; unit-114
// [RULING]: filter at the popover, MODEL_REGISTRY rows stay). This leg hands
// the popover the FULL registry truth (the same rows the jobs slice hydrates
// from — including the two phantom engines) and asserts the rendered list is
// filtered to implemented engines, while the real rows and their registry
// `approxBytes` size labels render unchanged (the unit-304 friendly-label
// contract stays frozen — see the CC-114.6 digest anchor).
// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import type { ModelId } from '@engine/protocol'
import { MODEL_REGISTRY } from '@engine/model/registry'
import type { JobsState, JobsStore, ModelOptionView } from '@state/jobs'
import { TranscribePopover } from '@ui/shell/TranscribePopover'

const PHANTOM_IDS = ['sherpa-zipformer-en-int8@11a70a47', 'cactus-whistle@b358ddad'] as const
const REAL_IDS = ['whisper-base_timestamped@608c49e6', 'whisper-small_timestamped@65caa70f', 'whisper-tiny_timestamped@51724429'] as const

function sizeLabel(approxBytes: number): string {
  return approxBytes >= 1_000_000 ? `${Math.round(approxBytes / 1_000_000)} MB` : `${approxBytes} B`
}

function optionsFor(ids: readonly string[]): ModelOptionView[] {
  return ids.map((id) => {
    const spec = MODEL_REGISTRY[id]
    if (spec === undefined) throw new Error(`registry row missing for ${id} — the fixture drifted from MODEL_REGISTRY truth`)
    return { id: spec.id as ModelId, sizeLabel: sizeLabel(spec.approxBytes), offlineReady: false, languages: spec.languages }
  })
}

function mountPopover(): void {
  const jobsState = {
    capability: { tier: 'T2', reasons: [] },
    tierNotice: null,
    modelOptions: optionsFor([...REAL_IDS, ...PHANTOM_IDS]),
    running: null,
    progress: null,
    segments: [],
    error: null,
    notices: [],
    pendingConfirmDownload: null,
    translation: {},
    translationSupport: 'unknown',
  } as unknown as JobsState
  const jobs = { startTranscribe: () => undefined } as unknown as JobsStore
  render(<TranscribePopover jobs={jobs} jobsState={jobsState} hasCaptions={false} />)
}

function renderedModelIds(): string[] {
  return screen.getAllByTestId('transcribe-model-option').map((element) => element.getAttribute('data-model-id') ?? '')
}

afterEach(cleanup)

describe('CC-114.5: the popover lists only implemented engines — no phantom cactus/sherpa rows, real rows and sizes intact', () => {
  test('CC-114.5: registry phantom rows (sherpa-wasm / cactus-whistle, no adapter behind asr.worker) render NO option (#50-A ruling: filter at the popover)', () => {
    mountPopover()
    const ids = renderedModelIds()
    // Non-vacuity: the popover rendered at all (the full input list).
    expect(ids.length, 'the popover rendered the model list').toBeGreaterThanOrEqual(1)
    for (const phantom of PHANTOM_IDS) {
      expect(ids, `#50-A phantom row: "${phantom}" has no ASR adapter (asr.worker.ts builds the whisper loader for every id → 404 silent hang) and must not be selectable`).not.toContain(phantom)
    }
    expect(ids.some((id) => /sherpa|cactus/iu.test(id)), 'no sherpa/cactus option may exist').toBe(false)
  })

  test('CC-114.5: the real (adapter-backed) rows still list with their registry-size labels (unit-304 labels + one-size truth must not regress)', () => {
    mountPopover()
    const ids = renderedModelIds()
    for (const real of REAL_IDS) {
      expect(ids, `the adapter-backed row ${real} must remain selectable`).toContain(real)
    }
    const tiny = screen.getAllByTestId('transcribe-model-option').find((element) => element.getAttribute('data-model-id') === 'whisper-tiny_timestamped@51724429')
    expect(tiny, 'whisper-tiny row renders').toBeDefined()
    expect(tiny?.textContent ?? '', 'the size label still derives from the registry approxBytes (single-size source, #60 popover column)').toContain(sizeLabel(MODEL_REGISTRY['whisper-tiny_timestamped@51724429']!.approxBytes))
  })
})
