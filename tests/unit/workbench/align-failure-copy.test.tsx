// unit-08 CC-08.3 (L2, jsdom): align failure surfacing — human copy primary,
// coded reason SECONDARY, no raw internal engine code as status-bar user copy.
// Two legs around the status/failure surface:
//  (a) the StatusBar path (mountWorkbench, unit-101 doctrine): a failed ALIGN
//      job must not append a raw `EngineErrorCode` to the status-bar copy
//      (FR-08.3 / #68: `ENGINE_INTERNAL` rendered verbatim after the cache
//      copy is the defect). The failed PHASE stays (unit-114 phase machine).
//  (b) the align error chip (Transcript mount, follows the frozen
//      align-error-search-close.test.tsx job wiring): a role=status message
//      naming the action ("Align failed") whose PRIMARY human line carries no
//      code token, with the coded reason on a visible SECONDARY detail line
//      (text exactly `^[A-Z0-9_]+( · [A-Z0-9_]+)*$`), and the EngineError
//      `detail` never rendered (SECURITY-03 — canary-bearing detail).
// Today RED: the chip is one text blob `Align failed (ENGINE_INTERNAL) —
// nothing applied` (code inline in the primary line, no secondary element) and
// the status bar appends the raw code via `job-error`.
// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createJobsStore } from '@state/jobs'
import { createSettingsStore } from '@state/settings'
import { CANARY_MARKER, createRedactionSpy } from '../../../src/test-support/redaction'
import { createTestApp } from '../editor/helpers/editor-app'
import { createFakeModelCache, createFakeSettingsStorage, createProbingEngine } from './helpers/fake-engine'
import { mountWorkbench } from './helpers/mount'
import { alignProject } from '../transcript/helpers/transcript-fixture'
import { installDomStubs } from '../transcript/helpers/dom-stubs'
import type { TestApp } from '../editor/helpers/editor-app'

const SPEC_TRANSCRIPT = '@ui/transcript/Transcript'
const CODE_SHAPE = /^[A-Z0-9_]+( · [A-Z0-9_]+)*$/
// Unanchored uppercase-run check: the frozen status-bar copy is lowercase
// except tier tokens (`T2`, < 3 chars ⇒ safe), and the #68 defect renders the
// code CONCATENATED after the cache copy (`…first useENGINE_INTERNAL`) — word
// boundaries would miss it, so the contract is checked as a character run.
const RAW_CODE_TOKEN = /[A-Z][A-Z0-9_]{3,}/
// Legit uppercase user copy in the status bar (tier labels); anything else
// in uppercase runs is an internal code leaking as copy.
const USER_COPY_ALLOW = new Set(['CPU', 'GPU'])
const rawCodeLeaks = (text: string): string[] => (text.match(RAW_CODE_TOKEN) ?? []).filter((token) => !USER_COPY_ALLOW.has(token))

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

let currentDom: ReturnType<typeof installDomStubs> | null = null

afterEach(() => {
  cleanup()
  currentDom?.restore()
  currentDom = null
})

describe('CC-08.3 (L2, status path): a failed ALIGN job keeps the raw engine code out of the status bar', () => {
  test('CC-08.3: align job:error → status-bar user copy contains no raw EngineErrorCode, failed phase still announced', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const spy = createRedactionSpy()
    try {
      const { engine, jobs } = await mountWorkbench({ project: {} })
      let jobId = ''
      act(() => {
        jobs.startTranscribe({ language: 'en', modelId: 'whisper-base_timestamped@608c49e6', diarize: false, mode: 'align' })
        jobId = jobs.getState().running?.jobId ?? ''
      })
      expect(jobId, 'the align job runs (kind align on the phase machine)').not.toBe('')

      act(() => {
        engine.emitAsr({ t: 'job:error', jobId, error: { code: 'ENGINE_INTERNAL', retryable: true, detail: `model_load_failed ${CANARY_MARKER}` } })
      })

      const statusBar = screen.getByTestId('status-bar')
      // THE red (FR-08.3): today the `job-error` span appends `ENGINE_INTERNAL`
      // verbatim as status-bar user copy.
      expect(rawCodeLeaks(statusBar.textContent ?? ''), 'the status bar never renders a raw internal engine code as user copy').toEqual([])
      // The unit-114 truth survives: the failure is still announced as a phase.
      expect(statusBar.textContent ?? '', 'the failed phase is still announced (phase machine intact)').toContain('failed')
      // SECURITY-03: the detail never renders.
      expect(document.body.textContent ?? '', 'the coded detail never reaches the DOM').not.toContain('model_load_failed')
      expect(document.body.textContent ?? '').not.toContain(CANARY_MARKER)
      const verdict = spy.settle()
      expect(verdict.clean, 'no content in console surfaces').toBe(true)
    } finally {
      spy.restore()
    }
  })
})

describe('CC-08.3 (L2, chip path): the align error chip — human copy primary, code secondary', () => {
  async function mountFailingAlign(): Promise<{ app: TestApp; emitFailure: () => void }> {
    const app = createTestApp({ project: alignProject() })
    const engine = createProbingEngine()
    const jobs = createJobsStore({ engine, modelCache: createFakeModelCache([]) })
    const { storage } = createFakeSettingsStorage()
    const settings = await createSettingsStore({ storage })
    const { Transcript } = (await import(/* @vite-ignore */ SPEC_TRANSCRIPT)) as typeof import('@ui/transcript/Transcript')
    act(() => {
      render(<Transcript app={app.app} rafs={app.rafs} jobs={jobs} settings={settings} heightPx={480} />)
    })
    let jobId = ''
    act(() => {
      // The toolbar path itself would resolve a model — irrelevant here: the
      // surfacing contract is about the jobs slice's failed-align state.
      jobs.startTranscribe({ language: 'en', modelId: 'whisper-base_timestamped@608c49e6', diarize: false, mode: 'align' })
      jobId = jobs.getState().running?.jobId ?? ''
    })
    const emitFailure = (): void => {
      act(() => {
        engine.emitAsr({ t: 'job:error', jobId, error: { code: 'ENGINE_INTERNAL', retryable: true, detail: `model_load_failed ${CANARY_MARKER}` } })
      })
    }
    return { app, emitFailure }
  }

  test('CC-08.3: failed align → role=status human copy "Align failed" without a code token, coded reason on a secondary detail line', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    currentDom = installDomStubs()
    const spy = createRedactionSpy()
    try {
      const { app, emitFailure } = await mountFailingAlign()
      try {
        emitFailure()

        const chip = screen.getByTestId('transcript-align-error')
        expect(chip.getAttribute('role'), 'the failure notice is a status region').toBe('status')

        // Primary line: the chip's OWN text (excluding any nested detail
        // element) names the failed action in human copy and carries no code.
        const ownText = [...chip.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent ?? '').join(' ').replace(/\s+/gu, ' ').trim()
        expect(ownText.toLowerCase(), 'a human message names the action').toContain('align failed')
        // THE red (today): the single text blob is `Align failed
        // (ENGINE_INTERNAL) — nothing applied` — code inline in the primary.
        expect(ownText, 'the primary human line carries no raw engine code (the code rides the secondary line)').not.toMatch(RAW_CODE_TOKEN)

        // Secondary detail line: a visible line inside the failure region whose
        // text is exactly the coded reason (contract shape). Today none exists.
        const panel = screen.getByTestId('transcript-panel')
        const detailLines = [...panel.querySelectorAll('span,div,small,p')].map((element) => (element.textContent ?? '').trim()).filter((text) => text !== '')
        expect(detailLines, 'a visible secondary detail line carries the coded reason (FR-08.3)').toContain('ENGINE_INTERNAL')
        expect(detailLines.some((text) => CODE_SHAPE.test(text)), 'the coded reason matches the contract shape').toBe(true)

        // SECURITY-03: detail never renders; canary never leaks.
        expect(chip.textContent ?? '', 'the EngineError detail never renders').not.toContain('model_load_failed')
        expect(document.body.textContent ?? '').not.toContain(CANARY_MARKER)
        expect(spy.settle().clean, 'no content in console surfaces').toBe(true)
      } finally {
        app.app.dispose()
      }
    } finally {
      spy.restore()
    }
  })
})
