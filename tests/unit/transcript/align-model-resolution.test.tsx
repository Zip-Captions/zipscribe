// unit-08 CC-08.4 (L2, jsdom): align model resolution never selects a row the
// ASR worker cannot load. `startAlign()` resolves prefs.modelId ?? first
// offlineReady ?? defaultModelForTier(tier); `setTranscribePrefs` has zero
// production callers (prefs.modelId is always null) and the cache is empty
// here, so the tier default IS the resolution — and the ASR worker builds ONLY
// the transformers.js/whisper pipeline for every id it is handed
// (src/workers/asr.worker.ts handleLoadModel), so a row whose registry
// `engine` names anything else is provably unloadable — the
// isPhantomAsrRow predicate (unit-114 #50-A, the popover's own phantom filter)
// is the single source of that fact. FR-08.2 work-or-be-unavailable: the
// model the align run posts as `loadModel` must be worker-loadable for EVERY
// tier. Today T2 resolves sherpa-zipformer-en-int8 and T3 resolves
// cactus-whistle → both phantom → the intended RED (ENGINE_INTERNAL
// model_load_failed in the field, e2e/captions + this leg).
// Drive through the REAL component: real createSettingsStore (unset prefs) +
// real createJobsStore over the scripted FakeEnginePort (FR-2.0.6 seam) — the
// posted `loadModel` request is the observable resolution. Job wiring follows
// align-error-search-close.test.tsx (NEVER a real worker/network).
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createJobsStore, resolveAlignModel } from '@state/jobs'
import type { ModelOptionView } from '@state/jobs'
import { createSettingsStore } from '@state/settings'
import { MODEL_REGISTRY } from '@engine/model/registry'
import { isPhantomAsrRow, registrySizeLabel } from '@engine/model/asr-adapter-support'
import type { ModelId, Tier } from '@engine/protocol@101'
import { createTestApp } from '../editor/helpers/editor-app'
import type { TestApp } from '../editor/helpers/editor-app'
import { createFakeModelCache, createFakeSettingsStorage, createProbingEngine } from '../workbench/helpers/fake-engine'
import { alignProject } from './helpers/transcript-fixture'
import { installDomStubs } from './helpers/dom-stubs'

const SPEC_TRANSCRIPT = '@ui/transcript/Transcript'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

let currentDom: ReturnType<typeof installDomStubs> | null = null

afterEach(() => {
  cleanup()
  currentDom?.restore()
  currentDom = null
})

interface MountedAlign {
  engine: ReturnType<typeof createProbingEngine>
  jobs: ReturnType<typeof createJobsStore>
  settings: Awaited<ReturnType<typeof createSettingsStore>>
  app: TestApp
}

async function mountAlignSurface(tier: Tier): Promise<MountedAlign> {
  const app = createTestApp({ project: alignProject() })
  const engine = createProbingEngine()
  // Empty cache: the offlineReady leg of the resolution finds NOTHING, so the
  // tier default is the resolution under test (the #68 field state).
  const jobs = createJobsStore({ engine, modelCache: createFakeModelCache([]) })
  const { storage } = createFakeSettingsStorage()
  const settings = await createSettingsStore({ storage })
  const { Transcript } = (await import(/* @vite-ignore */ SPEC_TRANSCRIPT)) as typeof import('@ui/transcript/Transcript')
  act(() => {
    render(<Transcript app={app.app} rafs={app.rafs} jobs={jobs} settings={settings} heightPx={480} />)
  })
  act(() => {
    jobs.setCapability({ tier, reasons: [] })
  })
  return { engine, jobs, settings, app }
}

/** The `loadModel` request the align run posted through the engine port — the
 *  observable model resolution (the worker would receive exactly this id). */
function postedAlignModel(engine: ReturnType<typeof createProbingEngine>): ModelId {
  const load = engine.asrRequests.find((request) => request.t === 'loadModel')
  if (load === undefined || load.t !== 'loadModel') throw new Error('the align run posted no loadModel request')
  return load.model
}

describe('CC-08.4 (L2): align model resolution — worker-loadable across tiers', () => {
  for (const tier of ['T1', 'T2', 'T3'] as const) {
    test(`CC-08.4: align with prefs unset + empty cache on tier ${tier} resolves a row the ASR worker can load (FR-08.2 work-or-be-unavailable)`, async ({ skip }) => {
      skip(CHILD, CHILD_REASON)
      currentDom = installDomStubs()
      const { engine, settings, app } = await mountAlignSurface(tier)
      try {
        // Precondition (non-vacuity): the exact #68 field state — prefs unset
        // (setTranscribePrefs has zero production callers) + nothing cached.
        expect(settings.getState().transcribe.modelId, 'transcribe prefs unset (modelId null)').toBeNull()

        act(() => {
          fireEvent.click(screen.getByTestId('transcript-align-audio'))
        })

        const model = postedAlignModel(engine)
        const spec = MODEL_REGISTRY[model]
        expect(spec, `align resolved ${model} — it must be a registry row the worker can resolve`).toBeDefined()
        // The popover's own phantom filter is the loadability truth (the
        // worker builds the whisper loader for EVERY id — only
        // `transformers-whisper` rows can run, asr-adapter-support.ts).
        expect(
          isPhantomAsrRow(model, registrySizeLabel(spec!.approxBytes)),
          `align on tier ${tier} resolved ${model} (engine ${spec!.engine}) — the ASR worker has NO adapter behind that engine (it builds the whisper pipeline for every id), so this row is selectable-but-unloadable: FR-08.2 makes it a failed acceptance`,
        ).toBe(false)
      } finally {
        app.app.dispose()
      }
    })
  }
})

const WHISPER_BASE: ModelId = 'whisper-base_timestamped@608c49e6'
const WHISPER_TINY: ModelId = 'whisper-tiny_timestamped@51724429'
const SHERPA: ModelId = 'sherpa-zipformer-en-int8@11a70a47'
const CACTUS: ModelId = 'cactus-whistle@b358ddad'

function option(id: ModelId, offlineReady: boolean): ModelOptionView {
  return { id, sizeLabel: registrySizeLabel(MODEL_REGISTRY[id]!.approxBytes), offlineReady, languages: ['en'] }
}

describe('CC-08.4 (L1): resolveAlignModel — the whole worker-compatible chain', () => {
  test('CC-08.4: a worker-loadable preferred model wins over every other leg', () => {
    expect(resolveAlignModel([option(WHISPER_TINY, true)], 'T2', WHISPER_BASE)).toBe(WHISPER_BASE)
  })
  test('CC-08.4: a phantom preferred model is skipped, never posted to the whisper-only worker', () => {
    expect(resolveAlignModel([], 'T2', SHERPA)).toBe(WHISPER_BASE)
  })
  test('CC-08.4: an offline-ready loadable row wins over the first offered row', () => {
    expect(resolveAlignModel([option(WHISPER_TINY, false), option(WHISPER_BASE, true)], 'T1', null)).toBe(WHISPER_BASE)
  })
  test('CC-08.4: with nothing cached the first offered loadable row answers', () => {
    expect(resolveAlignModel([option(WHISPER_TINY, false), option(WHISPER_BASE, false)], 'T1', null)).toBe(WHISPER_TINY)
  })
  test('CC-08.4: every offered row phantom → NEVER a phantom tier default (T3 cactus), the worker-compatible registry row answers', () => {
    expect(resolveAlignModel([option(SHERPA, true), option(CACTUS, true)], 'T3', null)).toBe(WHISPER_BASE)
  })
})

describe('CC-08.3 (L1): the error slot remembers its owner — align failures are chip-owned', () => {
  test('CC-08.3: a job:error on a running align job records errorKind=align; a transcribe failure records transcribe; the next start clears the slot', () => {
    const engine = createProbingEngine()
    const jobs = createJobsStore({ engine, modelCache: createFakeModelCache([]) })
    jobs.setCapability({ tier: 'T1', reasons: [] })

    jobs.startTranscribe({ language: null, modelId: WHISPER_BASE, diarize: false, mode: 'align' })
    const alignJobId = jobs.getState().running?.jobId
    expect(alignJobId, 'the align run is the running job').toBeDefined()
    engine.emitAsr({ t: 'job:error', jobId: alignJobId!, error: { code: 'MODEL_LOAD_FAILED', retryable: false, detail: 'phantom row' } })
    expect(jobs.getState().error?.code, 'the coded failure is recorded').toBe('MODEL_LOAD_FAILED')
    expect(jobs.getState().errorKind, 'the align failure owns the error slot (status bar defers to the chip)').toBe('align')
    expect(jobs.getState().running, 'the failed run is terminal').toBeNull()

    jobs.startTranscribe({ language: null, modelId: WHISPER_BASE, diarize: false, mode: 'transcribe' })
    expect(jobs.getState().error, 'the next start clears the error slot').toBeNull()
    expect(jobs.getState().errorKind, 'the next start clears the owner').toBeNull()
    const transcribeJobId = jobs.getState().running?.jobId
    expect(transcribeJobId, 'the transcribe run is the running job').toBeDefined()
    engine.emitAsr({ t: 'job:error', jobId: transcribeJobId!, error: { code: 'DECODE_STALL', retryable: true, detail: 'x' } })
    expect(jobs.getState().errorKind, 'a transcribe failure keeps its code in the status bar (frozen job-error contract)').toBe('transcribe')
  })
})
