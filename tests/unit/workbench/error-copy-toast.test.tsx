// unit-119 (#65 + 2026-12-06 QA residuals 1/2) — L2 (jsdom): the toast side of
// the never-silent contract. A probe-side rejection (UNSUPPORTED_MEDIA family)
// of a file that PASSED intake must raise a worded toast — human primary +
// next step, the frozen code in `toast-detail` ONLY — merging into (never
// stealing) an already-visible intake-rejection toast per [RULING] 1; the
// status-bar `job-error` code surface stays byte-unchanged (unit-114 freeze).
//
// RED-before at 6561c1d: the job-error toast effect is NETWORK-scoped
// (Workbench.tsx:1048-1057) and TOAST_PRIMARY_COPY (:470-481) has no
// UNSUPPORTED_MEDIA key — the not-audio.mp3 drop is total silence, while the
// frozen status-bar `job-error` span ALREADY codes the failure (jobs.ts:872-889
// records a job:error with no running job — SM.5). Every leg below is
// mutation-honest: reverting the new toast key reddens the dedicated leg;
// stealing the merge reddens CC-119.2.
//
// SECURITY-03: assertions carry codes/numbers/testids only — the dropped
// fixture's NAME and any content string must never appear in the toast DOM.
// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { mountWorkbench } from './helpers/mount'
import { dispatchDrop } from './helpers/drop'
import { CANNED_IMPORT_RESULT, makeCaptionFile, makeMediaFile, makeWrongTypeFile } from './helpers/fake-engine'
import type { FakeEnginePort } from './helpers/fake-engine'

afterEach(cleanup)

// FR-119.2 byte-identical pins — the EXISTING copy of every reachable
// rejected-file code (Workbench.tsx TOAST_PRIMARY_COPY, verbatim; U+2019
// apostrophes and U+2014 em-dashes included). A builder edit to any of these
// strings reddens the family-audit leg below.
const COPY_UNSUPPORTED_TYPE = 'We couldn’t recognize that file type. Video, audio and caption files are supported.'
const COPY_UNSUPPORTED_CAPTION = 'That file could not be read as captions — check its format and try again.'
const COPY_IMPORT_INVALID = 'That project file could not be opened.'
const COPY_INTAKE_FAILED = 'The import failed — nothing was loaded.'
const COPY_SAMPLE_FAILED = 'The sample clip could not be loaded.'
const COPY_NETWORK = 'You’re offline and this model isn’t downloaded yet. Open Offline models to download it before you go.'
const GENERIC_FALLBACK = 'Something went wrong during the import.'

/** The fixture the #65 residual names: passes intake (.mp3 extension), fails
 *  the media probe. Real committed bytes via the fake-engine fixture helper. */
function notAudioMp3(): File {
  return makeMediaFile('audio/not-audio.mp3', 'audio/mpeg')
}

function dropZone(): HTMLElement {
  return screen.getByTestId('drop-zone')
}

/** Script the fake media engine to answer every posted probe with a coded
 *  job:error — the probe-side rejection boundary (the real worker's
 *  UNSUPPORTED_MEDIA mapping is decode.ts:137-155, frozen). */
function probeRejecting(engine: FakeEnginePort, code: string, retryable = false): void {
  engine.respondToMedia('probe', (request) => [{ t: 'job:error', jobId: request.jobId, error: { code, retryable } }])
}

/** Sentence units — the "problem sentence + next step" shape check (FR-119.1
 *  demands human sentence + next step; [MANUAL] CC-119.8(b) owns the wording). */
function sentenceCount(text: string): number {
  return text.split(/(?<=[.!?])\s+/u).filter((part) => part.trim().length > 0).length
}

const RAW_CODE = /\b[A-Z_]{5,}\b/u

describe('CC-119.1: a probe-side rejection of an intake-passed file is announced — worded, never silent', () => {
  test('CC-119.1: dropping not-audio.mp3 raises a worded toast — human primary + next step, code only in toast-detail, status-bar surface unchanged, no project', async () => {
    const { engine, project } = await mountWorkbench()
    probeRejecting(engine, 'UNSUPPORTED_MEDIA')
    dispatchDrop(dropZone(), [notAudioMp3()])

    // GREEN precondition (true at 6561c1d): the frozen status-bar surface already
    // codes the failure — waitFor flushes the render the scripted reply scheduled.
    await waitFor(() => expect(screen.getByTestId('job-error').textContent, 'the frozen code surface is UNCHANGED (unit-114)').toBe('UNSUPPORTED_MEDIA'))
    expect(project.getState().project, 'a probe-rejected file creates no project').toBeNull()

    // RED core: the never-silent toast (absent at 6561c1d — the effect is
    // NETWORK-scoped). queryByTestId keeps the failure a clean assertion.
    expect(screen.queryByTestId('toast'), 'a probe-side rejection must raise a toast — never silent').not.toBeNull()
    const toast = screen.getByTestId('toast')
    expect(toast.getAttribute('role'), 'an alert for assistive tech (role=alert)').toBe('alert')
    const primary = (screen.getByTestId('toast-primary').textContent ?? '').trim()
    expect(primary, 'a real human sentence, not a bare token').not.toBe('')
    expect(primary, 'the primary never renders a raw code').not.toMatch(RAW_CODE)
    expect(primary, 'a DEDICATED human sentence — not the generic fallback').not.toBe(GENERIC_FALLBACK)
    expect(sentenceCount(primary), 'problem sentence + next step (FR-119.1)').toBeGreaterThanOrEqual(2)
    expect(toast.textContent ?? '', 'SECURITY-03: the dropped file NAME never renders').not.toContain('not-audio')
    expect(screen.getByTestId('toast-detail').textContent ?? '', 'the frozen CODE rides the secondary detail line only').toContain('UNSUPPORTED_MEDIA')
  })
})

describe('CC-119.2: a second rejection MERGES into the visible toast — never steals it ([RULING] 1)', () => {
  test('CC-119.2: a late probe-side rejection merges into the visible intake-rejection toast — both codes, both human sentences, the first is never stolen', async () => {
    const { engine, project } = await mountWorkbench()
    // No probe reply: the rejection arrives LATE (after the intake toast is
    // visible) — the exact ordering the frozen CC-109.2 parity leg guards at L5
    // (giant.wav) and the NETWORK-scoping comment exists for. Capture the posted
    // probe jobId so the late error rides the REAL job (never a foreign id).
    let probeJobId = ''
    engine.respondToMedia('probe', (request) => {
      probeJobId = request.jobId
      return []
    })
    dispatchDrop(dropZone(), [makeWrongTypeFile(), notAudioMp3()])

    // GREEN: the FIRST rejection is announced with its existing pinned copy.
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent ?? '', 'the FIRST rejection is on the toast').toContain('UNSUPPORTED_TYPE'))
    expect(screen.getByTestId('toast-primary').textContent ?? '', 'its human copy is the existing pinned sentence').toContain(COPY_UNSUPPORTED_TYPE)

    // RED: the late probe-side rejection must MERGE into the visible toast.
    act(() => {
      engine.emitMedia({ t: 'job:error', jobId: probeJobId, error: { code: 'UNSUPPORTED_MEDIA', retryable: false } })
    })
    expect(screen.getByTestId('toast-detail').textContent ?? '', 'the probe-side rejection MERGES into the visible toast').toContain('UNSUPPORTED_MEDIA')

    const primary = (screen.getByTestId('toast-primary').textContent ?? '').trim()
    expect(primary, 'nothing was stolen — the first human sentence survives').toContain(COPY_UNSUPPORTED_TYPE)
    expect(primary, 'the merged primary never renders a raw code').not.toMatch(RAW_CODE)
    expect(sentenceCount(primary), 'both rejections carry human wording').toBeGreaterThanOrEqual(2)
    expect(project.getState().project, 'no project from the mixed rejection').toBeNull()
  })
})

describe('CC-119.3: rejection-family coverage — every reachable rejected-file code has human copy; unknown codes fall back to the generic sentence', () => {
  test('CC-119.3: UNSUPPORTED_TYPE keeps its existing human copy byte-identical — code only in the detail line', async () => {
    const { project } = await mountWorkbench()
    dispatchDrop(dropZone(), [makeWrongTypeFile()])
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent).toContain('UNSUPPORTED_TYPE'))
    expect(screen.getByTestId('toast-primary').textContent, 'FR-119.2 byte-identical pin').toBe(COPY_UNSUPPORTED_TYPE)
    expect(project.getState().project).toBeNull()
  })

  test('CC-119.3: UNSUPPORTED_CAPTION keeps its existing human copy byte-identical', async () => {
    // A caption-extension file the sniff rejects (null format) → the frozen
    // UNSUPPORTED_CAPTION rejection (intake.ts:258).
    await mountWorkbench({ importService: { sniff: async () => null, importCaptions: async () => CANNED_IMPORT_RESULT } })
    dispatchDrop(dropZone(), [makeCaptionFile()])
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent).toContain('UNSUPPORTED_CAPTION'))
    expect(screen.getByTestId('toast-primary').textContent, 'FR-119.2 byte-identical pin').toBe(COPY_UNSUPPORTED_CAPTION)
  })

  test('CC-119.3: IMPORT_INVALID keeps its existing human copy byte-identical', async () => {
    // FR-106.6: a .zipscribe.json whose content IS a project envelope rides the
    // importProjectFile hook — a rejecting hook degrades to IMPORT_INVALID
    // (intake.ts:235-242, IN.1/IN.2 discipline). Synthetic envelope shape only.
    await mountWorkbench({ importProjectFile: async () => { throw new Error('corrupt envelope (simulated)') } })
    dispatchDrop(dropZone(), [new File(['{"schemaVersion":1,"asset":{}}'], 'project.zipscribe.json', { type: 'application/json' })])
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent).toContain('IMPORT_INVALID'))
    expect(screen.getByTestId('toast-primary').textContent, 'FR-119.2 byte-identical pin').toBe(COPY_IMPORT_INVALID)
  })

  test('CC-119.3: INTAKE_FAILED keeps its existing human copy byte-identical', async () => {
    // The review-r2-pins shape: the probe POST itself rejects inside the intake
    // seam → the Workbench runIntake catch owns it (Workbench.tsx:1150-1156).
    const { engine, project } = await mountWorkbench()
    engine.postMedia = (): void => {
      throw new Error('media worker gone (simulated)')
    }
    dispatchDrop(dropZone(), [makeMediaFile()])
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent).toContain('INTAKE_FAILED'))
    expect(screen.getByTestId('toast-primary').textContent, 'FR-119.2 byte-identical pin').toBe(COPY_INTAKE_FAILED)
    expect(project.getState().project).toBeNull()
  })

  test('CC-119.3: SAMPLE_FAILED keeps its existing human copy byte-identical', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('sample fetch failed (simulated)') }))
    try {
      await mountWorkbench()
      await userEvent.click(screen.getByTestId('sample-clip-button'))
      await waitFor(() => expect(screen.getByTestId('toast-detail').textContent).toContain('SAMPLE_FAILED'))
      expect(screen.getByTestId('toast-primary').textContent, 'FR-119.2 byte-identical pin').toBe(COPY_SAMPLE_FAILED)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  test('CC-119.3: NETWORK regression — the offline fast-fail still announces with its existing copy', async () => {
    const { engine } = await mountWorkbench({ project: {} })
    act(() => {
      engine.emitAsr({ t: 'job:error', jobId: 'net-1', error: { code: 'NETWORK', retryable: true } })
    })
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent).toContain('NETWORK'))
    expect(screen.getByTestId('toast-primary').textContent, 'FR-119.2 byte-identical pin').toBe(COPY_NETWORK)
  })

  test('CC-119.3: UNSUPPORTED_MEDIA gets a DEDICATED human sentence + next step — never the generic fallback, never a raw code', async () => {
    const { engine } = await mountWorkbench()
    probeRejecting(engine, 'UNSUPPORTED_MEDIA')
    dispatchDrop(dropZone(), [notAudioMp3()])
    await waitFor(() => expect(screen.getByTestId('job-error').textContent).toBe('UNSUPPORTED_MEDIA'))
    expect(screen.queryByTestId('toast'), 'the new key exists — no toast means the key is missing').not.toBeNull()
    const primary = (screen.getByTestId('toast-primary').textContent ?? '').trim()
    expect(primary, 'the generic fallback means the dedicated key is missing').not.toBe(GENERIC_FALLBACK)
    expect(primary).not.toMatch(RAW_CODE)
    expect(sentenceCount(primary), 'problem sentence + next step').toBeGreaterThanOrEqual(2)
    expect(screen.getByTestId('toast-detail').textContent).toContain('UNSUPPORTED_MEDIA')
  })

  test('CC-119.3: an unknown probe-rejection code falls back to the generic human sentence — never raw, never silent', async () => {
    // ENGINE_INTERNAL carries no TOAST_PRIMARY_COPY key: the failure-case
    // contract — the generic human sentence renders, the code stays in the
    // detail line, the toast is never absent (never silent) and never raw.
    const { engine } = await mountWorkbench()
    probeRejecting(engine, 'ENGINE_INTERNAL', true)
    dispatchDrop(dropZone(), [notAudioMp3()])
    await waitFor(() => expect(screen.getByTestId('job-error').textContent).toBe('ENGINE_INTERNAL'))
    expect(screen.queryByTestId('toast'), 'an unmapped code still announces — never silent').not.toBeNull()
    expect(screen.getByTestId('toast-primary').textContent ?? '', 'the generic human fallback').toBe(GENERIC_FALLBACK)
    expect(screen.getByTestId('toast-detail').textContent ?? '').toContain('ENGINE_INTERNAL')
    expect(screen.getByTestId('toast-primary').textContent ?? '').not.toMatch(RAW_CODE)
  })
})