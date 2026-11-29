// CC-114.1 (L2, jsdom, unit-114): the StatusBar phase-machine truths, through
// the frozen public seams — `mountWorkbench` (fake engine + fake model cache)
// and the `data-testid=status-bar` live region. Ground truth is GitHub #60
// (the J-01 measured table, BINDING): `Idle · transcribing` co-occurrence,
// a % that is the AUDIO-CLOCK artifact (98→91, 100→99 backwards), no
// `role=progressbar` ever, no announced completion, and `no model · cache
// empty` right after a completed download. Every leg here is a designed RED
// at those measured defects; the phase labels are the spec-pinned set
// (unit-114 FR-114.1: idle | downloading | warming | transcribing | completed
// | failed CODE).
//
// SECURITY-03: the scripted segments carry canned filler text; a redaction
// spy proves no content reaches console surfaces. Status assertions read
// codes/numbers/labels only.
// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import type { ModelId } from '@engine/protocol'
import type { FakeEnginePort } from '../workbench/helpers/fake-engine'
import type { JobsStore } from '@state/jobs'
import { mountWorkbench } from '../workbench/helpers/mount'
import { createProbingEngine, createFakeModelCache, createFakeSettingsStorage, createFakeImportService, makeSegments, MEDIA_ASSET } from '../workbench/helpers/fake-engine'
import { Workbench } from '@ui/shell/Workbench'
import { createJobsStore } from '@state/jobs'
import { createSettingsStore } from '@state/settings'
import { createProjectStore } from '@state/project'
import { createIntakeService } from '@state/services/intake'
import { createFakeClock } from '../../../src/test-support/fake-clock'
import { createRedactionSpy } from '../../../src/test-support/redaction'

const TINY: ModelId = 'whisper-tiny_timestamped@51724429'

afterEach(cleanup)

function statusText(): string {
  return screen.getByTestId('status-bar').textContent ?? ''
}

/** The percent token and the set of spec phase labels present in the status
 *  copy. Labels are matched lowercase; the cache-segment copy ("models
 *  download on first use", "model downloads on first use") never contains a
 *  full phase-label token. */
const PHASES = ['completed', 'failed', 'downloading', 'warming', 'transcribing', 'aligning', 'idle'] as const

function parseStatus(text: string): { percent: number | null; phases: string[] } {
  const lower = text.toLowerCase()
  const match = /(\d+(?:\.\d+)?)\s*%/u.exec(lower)
  return { percent: match === null ? null : Number(match[1]), phases: PHASES.filter((phase) => lower.includes(phase)) }
}

/** Start a transcribe through the frozen public seam and return the jobId the
 *  slice dispatched (from the fake engine's recorded request — no internals). */
function startJob(engine: FakeEnginePort, jobs: JobsStore): string {
  act(() => {
    jobs.startTranscribe({ language: 'en', modelId: TINY, diarize: false, mode: 'replace' })
  })
  const request = engine.asrRequests.find((entry) => entry.t === 'transcribe')
  if (request === undefined || request.t !== 'transcribe') throw new Error('startTranscribe never posted a transcribe request')
  return request.jobId
}

async function hydrate(): Promise<void> {
  // Flush the store-creation `listCached()` hydration microtask chain.
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })
}

describe('CC-114.1: the status bar never lies — no co-occurrence, per-phase monotonic %, aria progressbar, terminal completion, truthful cache', () => {
  test('CC-114.1: "Idle" never co-occurs with "transcribing" (#60: the download-confirm window shows both at once)', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    await hydrate()
    await waitFor(() => expect(statusText(), 'the cache segment hydrated from the fake model cache').toMatch(/cache (pending|empty|local|partial)/u))
    startJob(engine, jobs) // running is set; NO progress event yet — exactly the measured `Idle · transcribing` window
    const text = statusText()
    const lower = text.toLowerCase()
    expect(lower.includes('idle') && lower.includes('transcribing'), `#60 co-occurrence: status reads "${text}" — Idle and transcribing at the same time`).toBe(false)
  })

  test('CC-114.1: within one phase the % is monotonic non-decreasing (the 98→91 audio-clock walk backwards is the defect)', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    await hydrate()
    const jobId = startJob(engine, jobs)
    const percents: number[] = []
    const phases: string[] = []
    for (const [processed, total] of [
      [10, 100],
      [40, 100],
      [30, 100], // a LEGITIMATE backwards raw worker event — the display must not follow it within a phase
      [55, 100],
    ] as const) {
      act(() => {
        engine.emitAsr({ t: 'job:progress', jobId, processedSec: processed, totalSec: total })
      })
      const parsed = parseStatus(statusText())
      percents.push(parsed.percent ?? -1)
      phases.push(parsed.phases.join('+'))
    }
    // Prerequisite: the fake job actually reached the transcribing phase with
    // percents rendered (otherwise the leg below would be vacuous).
    expect(phases.filter((phase) => phase.includes('transcribing')).length, 'the fake job rendered the transcribing phase').toBeGreaterThanOrEqual(3)
    expect(percents.filter((percent) => percent >= 0).length, 'the status bar rendered a percent for every progress event').toBe(percents.length)
    for (let i = 1; i < percents.length; i += 1) {
      if (phases[i] === phases[i - 1] && phases[i] !== undefined) {
        expect(percents[i]!, `same phase "${phases[i]}" but the % walked backwards ${percents[i - 1]}→${percents[i]} (${statusText()})`).toBeGreaterThanOrEqual(percents[i - 1]!)
      }
    }
  })

  test('CC-114.1: role=progressbar with aria-valuenow is present while progress is active and agrees with the printed % (#60: no progressbar ever)', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    await hydrate()
    const jobId = startJob(engine, jobs)
    act(() => {
      engine.emitAsr({ t: 'job:progress', jobId, processedSec: 42, totalSec: 100 })
    })
    const parsed = parseStatus(statusText())
    expect(parsed.phases.join('+'), 'the job is in an active phase').toMatch(/transcribing/u)
    expect(parsed.percent, 'the status bar prints a percent').toBe(42)
    const footer = screen.getByTestId('status-bar')
    const bar = footer.querySelector('[role=progressbar]')
    expect(bar, `#60: no role=progressbar exists anywhere while the job is active (status: "${statusText()}")`).not.toBeNull()
    const ariaNow = Number(bar!.getAttribute('aria-valuenow'))
    expect(Number.isFinite(ariaNow), 'aria-valuenow is a number').toBe(true)
    expect(Math.abs(ariaNow - (parsed.percent ?? NaN)), `aria-valuenow ${ariaNow} must agree with the printed % ${parsed.percent} (FR-114.1 status/aria alignment)`).toBeLessThanOrEqual(1)
  })

  test('CC-114.1: completion is an explicit announced terminal state that STAYS (never reverts, never silently falls back to the idle copy)', async () => {
    const spy = createRedactionSpy()
    try {
      const { engine, jobs } = await mountWorkbench({ project: {} })
      await hydrate()
      const jobId = startJob(engine, jobs)
      act(() => {
        engine.emitAsr({ t: 'job:progress', jobId, processedSec: 120, totalSec: 120 })
        engine.emitAsr({ t: 'job:segments', jobId, segments: makeSegments(3, (i) => `window ${i} canned filler`) })
        engine.emitAsr({ t: 'job:done', jobId })
      })
      const completed = statusText()
      expect(completed.toLowerCase(), `#60: completion was never announced — the terminal status reads "${completed}"`).toContain('complete')
      expect(completed.toLowerCase(), `the completed state must not still claim an active phase: "${completed}"`).not.toContain('transcribing')
      // Terminal sticky: a late flush from the finished job must not revive progress.
      act(() => {
        engine.emitAsr({ t: 'job:progress', jobId, processedSec: 5, totalSec: 120 })
      })
      const later = statusText()
      expect(later.toLowerCase(), `the completed state is not terminal — after a late progress event it reads "${later}"`).toContain('complete')
      expect(parseStatus(later).phases.join('+')).toMatch(/complete/u)
      const verdict = spy.settle()
      expect(verdict.leaks, 'SECURITY-03: scripted segment text never reaches console surfaces').toEqual([])
    } finally {
      spy.restore()
    }
  })

  test('CC-114.1: after a completed download the status never reads "cache empty"/"no model" (single-source cache truth, #60 vs #71)', async () => {
    const { engine, jobs, modelCache } = await mountWorkbenchWithCache()
    await hydrate()
    await waitFor(() => expect(statusText(), 'nothing cached at mount — the honest pre-download state').toMatch(/cache empty/u))
    const jobId = startJob(engine, jobs)
    act(() => {
      engine.emitAsr({ t: 'job:progress', jobId, processedSec: 120, totalSec: 120 })
      engine.emitAsr({ t: 'job:segments', jobId, segments: makeSegments(2, (i) => `window ${i} canned filler`) })
      engine.emitAsr({ t: 'job:done', jobId })
    })
    // The download COMPLETED (the model's verified bytes are now in the cache)
    // — the status must consume that truth (unit-206's single-source query),
    // never keep the pre-download claim.
    await act(async () => {
      modelCache.add(TINY)
      await Promise.resolve()
    })
    await expect
      .poll(() => statusText(), { timeout: 1_500, message: '#60: the final state read "no model · cache empty" right after a 211 MB download — the status never re-queries the cache' })
      .not.toMatch(/cache empty|no model/iu)
  })
})

// `mountWorkbench` keeps the fake model cache private; this leg needs the
// `add()` handle to land a COMPLETED download mid-test, so it wires the exact
// same public seams (same shared doubles, same shapes) openly. Frozen helper
// untouched — additions only.
async function mountWorkbenchWithCache(): Promise<{ engine: FakeEnginePort; jobs: JobsStore; modelCache: { add(model: ModelId): void } }> {
  const engine = createProbingEngine(MEDIA_ASSET)
  const modelCache = createFakeModelCache([])
  const jobs = createJobsStore({ engine, modelCache })
  const { storage } = createFakeSettingsStorage()
  const settings = await createSettingsStore({ storage })
  const project = createProjectStore({ clock: createFakeClock(1_730_000_000_000) })
  const { service } = createFakeImportService()
  const intake = createIntakeService({ engine, jobs, project, importService: service })
  project.createProject(MEDIA_ASSET)
  render(<Workbench jobs={jobs} settings={settings} project={project} intake={intake} />)
  return { engine, jobs, modelCache }
}
