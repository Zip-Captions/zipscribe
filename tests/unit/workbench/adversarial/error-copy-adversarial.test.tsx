// ADVERSARY unit-119 — the job-error toast mechanism under hostile orderings.
//
// The build widened the toast effect from NETWORK-only to EVERY orphan job:error
// (errorKind === null) plus the NETWORK fast-fail, and added an in-flight queue
// so a probe rejection landing DURING runIntake's handleFiles merges at the
// outcome flushSync instead of being clobbered by the clean-flight null branch.
// Since 0cfbc9d (unit-119 F1, #65) the queue is PER FLIGHT — each flight owns a
// monotonic token (intakeFlightSeqRef assigns, intakeFlightStackRef attributes,
// probeToastQueuesRef: Map<token, codes>) — and the outcome flushSync is a
// functional merge updater; absolute writes remain only on the catch path
// (frozen CC-101.2 shape). These legs attack the seams the builder's own
// suites do not:
//   - multiple rejections in one flight (same code twice — dedupe; different
//     codes — merge order),
//   - the rejection landing AFTER the flight completed (non-queue path),
//   - the frozen re-arm/clear contract (clean flight clears; slot clear
//     re-arms; identical code never double-toasts),
//   - the errorKind discriminator in BOTH directions (store-owned never
//     toasts; orphan unknown codes never silent; NETWORK toasts even with a
//     kind set — the align fast-fail shape),
//   - OVERLAPPING intake flights (a second drop while a slow caption import
//     of the first is still suspended) — each flight drains ONLY its own
//     token's queue and merges at its own flushSync, so neither flight ever
//     evicts the other's announced codes,
//   - the catch-path drain (a queued code must not leak into INTAKE_FAILED),
//   - SECURITY-03: canary file names + canary detail strings never reach the
//     toast, the status bar or the console.
//
// Red tests here are FINDINGS; green tests are honest passes. Every leg is
// additive — no existing file is touched.
// @vitest-environment jsdom
import { afterEach, describe, expect, test } from 'vitest'
import { cleanup, screen, waitFor } from '@testing-library/react'
import { act } from 'react'
import { mountWorkbench } from '../helpers/mount'
import { dispatchDrop } from '../helpers/drop'
import { AUDIO_ASSET, CANNED_IMPORT_RESULT, probedEvent } from '../helpers/fake-engine'
import type { FakeEnginePort } from '../helpers/fake-engine'
import type { ImportCaptionsService } from '@state/services/intake'
import type { CaptionFormat } from '@engine/captions@101'
import { CANARY_MARKER, createRedactionSpy } from '../../../../src/test-support/redaction'

afterEach(cleanup)

// Byte-identical pins (the same verbatim strings the builder's family-audit
// leg pins — an adversarial edit to either copy reddens these too).
const COPY_UNSUPPORTED_MEDIA = 'That file could not be read as media. Try a different audio or video file.'
const COPY_NETWORK = 'You’re offline and this model isn’t downloaded yet. Open Offline models to download it before you go.'
const COPY_INTAKE_FAILED = 'The import failed — nothing was loaded.'
const GENERIC_FALLBACK = 'Something went wrong during the import.'

const RAW_CODE = /\b[A-Z_]{5,}\b/u

function dropZone(): HTMLElement {
  return screen.getByTestId('drop-zone')
}

/** A probe-rejected media file — the #65 residual fixture shape, built from
 *  inline bytes (the fake engine never parses them; intake-adversarial
 *  precedent). The NAME is load-bearing for per-file scripting only. */
function badMediaFile(name = 'bad-1.mp3'): File {
  return new File([new Uint8Array(64)], name, { type: 'audio/mpeg' })
}

/** Script the fake media engine to answer every posted probe with a coded
 *  job:error — the probe-side rejection boundary (mirrors the builder's
 *  helper; the real worker's mapping is decode.ts, frozen). */
function probeRejecting(engine: FakeEnginePort, code: string): void {
  engine.respondToMedia('probe', (request) => [{ t: 'job:error', jobId: request.jobId, error: { code, retryable: false } }])
}

describe('ADVERSE 119.1: multiple probe rejections in ONE flight — merge, dedupe, order', () => {
  test('ADVERSE 119.1: two probe rejections with DIFFERENT codes in one drop merge — both codes in the detail (arrival order), both human sentences in the primary, never raw', async () => {
    const { engine } = await mountWorkbench()
    let n = 0
    engine.respondToMedia('probe', (request) => {
      n += 1
      return [{ t: 'job:error', jobId: request.jobId, error: { code: n === 1 ? 'UNSUPPORTED_MEDIA' : 'ENGINE_INTERNAL', retryable: false } }]
    })
    dispatchDrop(dropZone(), [badMediaFile('bad-a.mp3'), badMediaFile('bad-b.mp3')])

    await waitFor(() => expect(screen.getByTestId('job-error').textContent).toBe('ENGINE_INTERNAL'))
    expect(screen.queryByTestId('toast'), 'both rejections announce — never silent').not.toBeNull()
    expect(screen.getByTestId('toast-detail').textContent ?? '', 'both codes ride the detail line in arrival order').toBe('UNSUPPORTED_MEDIA · ENGINE_INTERNAL')
    const primary = (screen.getByTestId('toast-primary').textContent ?? '').trim()
    expect(primary, 'the first rejection keeps its DEDICATED sentence').toContain(COPY_UNSUPPORTED_MEDIA)
    expect(primary, 'the unmapped code lands on the generic human sentence').toContain(GENERIC_FALLBACK)
    expect(primary, 'the primary never renders a raw code').not.toMatch(RAW_CODE)
  })

  test('ADVERSE 119.1: two probe rejections with the SAME code in one drop — the code drains EXACTLY ONCE (no duplicate, no double-toast)', async () => {
    const { engine } = await mountWorkbench()
    probeRejecting(engine, 'UNSUPPORTED_MEDIA')
    dispatchDrop(dropZone(), [badMediaFile('bad-a.mp3'), badMediaFile('bad-b.mp3')])

    await waitFor(() => expect(screen.getByTestId('job-error').textContent).toBe('UNSUPPORTED_MEDIA'))
    expect(screen.getByTestId('toast-detail').textContent ?? '', 'one code renders exactly once — no "A · A"').toBe('UNSUPPORTED_MEDIA')
    expect(screen.getByTestId('toast-primary').textContent ?? '').toContain(COPY_UNSUPPORTED_MEDIA)
  })
})

describe('ADVERSE 119.2: the rejection lands AFTER the flight completed (non-queue path)', () => {
  test('ADVERSE 119.2: a probe rejection arriving after a clean flight still announces — the effect is not stuck behind the in-flight flag', async () => {
    const { engine } = await mountWorkbench()
    let probeJobId = ''
    engine.respondToMedia('probe', (request) => {
      probeJobId = request.jobId
      return [] // no reply during the flight — the rejection is scripted LATE
    })
    dispatchDrop(dropZone(), [badMediaFile()])
    await waitFor(() => expect(probeJobId).not.toBe(''), 'the probe was posted')
    expect(screen.queryByTestId('toast'), 'a clean flight announces nothing').toBeNull()

    act(() => {
      engine.emitMedia({ t: 'job:error', jobId: probeJobId, error: { code: 'UNSUPPORTED_MEDIA', retryable: false } })
    })
    expect(screen.getByTestId('toast-detail').textContent ?? '', 'the late rejection still announces — never silent').toContain('UNSUPPORTED_MEDIA')
    expect(screen.getByTestId('toast-primary').textContent ?? '').toContain(COPY_UNSUPPORTED_MEDIA)
  })
})

describe('ADVERSE 119.3: the frozen re-arm/clear contract — clean flight clears, slot clear re-arms, identical code never double-toasts', () => {
  test('ADVERSE 119.3: a clean flight (valid file, nothing queued) CLEARS the visible toast — the frozen clear path, and the queue never resurrects a stale code', async () => {
    const { engine, project } = await mountWorkbench()
    engine.respondToMedia('probe', (request) =>
      request.file.name === 'bad-x.mp3' ? [{ t: 'job:error', jobId: request.jobId, error: { code: 'UNSUPPORTED_MEDIA', retryable: false } }] : [probedEvent(request.jobId, AUDIO_ASSET)],
    )
    dispatchDrop(dropZone(), [badMediaFile('bad-x.mp3')])
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent ?? '').toContain('UNSUPPORTED_MEDIA'))

    // A valid file: the probe succeeds, the project lands, the flight is CLEAN
    // (no classification rejections, nothing queued) — the frozen null branch
    // must clear the toast, and must NOT re-add the still-recorded error code.
    dispatchDrop(dropZone(), [new File([new Uint8Array(64)], 'good.mp4', { type: 'video/mp4' })])
    await waitFor(() => expect(project.getState().project, 'the valid drop lands its project').not.toBeNull())
    await waitFor(() => expect(screen.queryByTestId('toast'), 'the clean flight clears the visible toast (frozen clear path)').toBeNull())
    expect(screen.getByTestId('job-error').textContent ?? '', 'the status-bar code surface is UNCHANGED (unit-114 freeze)').toBe('UNSUPPORTED_MEDIA')
  })

  test('ADVERSE 119.3: after the error slot clears (next job start), the SAME orphan code RE-TOASTS — edge-trigger re-arm, exactly once', async () => {
    const { engine, jobs, project } = await mountWorkbench()
    engine.respondToMedia('probe', (request) =>
      request.file.name === 'bad-x.mp3' ? [{ t: 'job:error', jobId: request.jobId, error: { code: 'UNSUPPORTED_MEDIA', retryable: false } }] : [probedEvent(request.jobId, AUDIO_ASSET)],
    )
    dispatchDrop(dropZone(), [badMediaFile('bad-x.mp3')])
    await waitFor(() => expect(screen.getByTestId('job-error').textContent).toBe('UNSUPPORTED_MEDIA'))
    expect(screen.getByTestId('toast-detail').textContent ?? '').toContain('UNSUPPORTED_MEDIA')

    // Clear the toast via a clean flight (valid file), then clear the SLOT via
    // a job start (the only frozen re-arm path) and free the run.
    dispatchDrop(dropZone(), [new File([new Uint8Array(64)], 'good.mp4', { type: 'video/mp4' })])
    await waitFor(() => expect(project.getState().project).not.toBeNull())
    await waitFor(() => expect(screen.queryByTestId('toast')).toBeNull())

    act(() => {
      jobs.startTranscribe({ language: 'en', modelId: 'whisper-base_timestamped@608c49e6', diarize: false, mode: 'replace' })
    })
    const runningJobId = jobs.getState().running?.jobId
    expect(typeof runningJobId).toBe('string')
    act(() => {
      engine.emitAsr({ t: 'job:done', jobId: runningJobId as string })
    })
    expect(jobs.getState().running, 'job:done frees the run').toBeNull()

    // The slot re-armed (lastJobToastRef nulled by the slot-clear branch): the
    // SAME orphan code must re-toast — a mutant that never re-arms stays silent.
    act(() => {
      engine.emitAsr({ t: 'job:error', jobId: 'orphan-rearm-1', error: { code: 'UNSUPPORTED_MEDIA', retryable: false } })
    })
    expect(screen.getByTestId('toast-detail').textContent ?? '', 're-armed: the second orphan rejection re-toasts').toBe('UNSUPPORTED_MEDIA')
    expect(screen.getByTestId('toast-primary').textContent ?? '', 'the dedicated sentence again — never the generic fallback').toContain(COPY_UNSUPPORTED_MEDIA)
  })

  test('ADVERSE 119.3 (documented frozen behavior): a SECOND identical probe rejection with the slot still set does NOT re-toast (edge-trigger) — and the clean flight clears the visible one', async () => {
    // This leg RECORDS the frozen semantics the builder preserved: the error
    // slot is only cleared by a job start, so an identical code re-landing has
    // no edge — no re-toast; meanwhile the second (clean) flight's null branch
    // clears the still-visible toast. The status-bar code surface keeps the
    // failure honest throughout. Not a defect claim — the edge-trigger +
    // clean-flight-clear paths are both frozen doctrine (spec § Risks:
    // "the builder preserves whatever clear paths exist today").
    const { engine } = await mountWorkbench()
    probeRejecting(engine, 'UNSUPPORTED_MEDIA')
    dispatchDrop(dropZone(), [badMediaFile()])
    await waitFor(() => expect(screen.getByTestId('job-error').textContent).toBe('UNSUPPORTED_MEDIA'))
    expect(screen.getByTestId('toast-detail').textContent ?? '').toContain('UNSUPPORTED_MEDIA')

    dispatchDrop(dropZone(), [badMediaFile()])
    await waitFor(() => expect(screen.queryByTestId('toast'), 'the clean flight clears the stale toast (frozen clear path)').toBeNull())
    expect(screen.getByTestId('job-error').textContent ?? '', 'the status bar still codes the failure').toBe('UNSUPPORTED_MEDIA')
  })
})

describe('ADVERSE 119.4: the errorKind discriminator — store-owned errors NEVER toast; orphans never silent; NETWORK toasts even with a kind', () => {
  test('ADVERSE 119.4: a store-owned error (running transcribe, errorKind set) with an UNKNOWN code raises NO toast — the import-flavored generic copy is the wrong context — but the status bar keeps the code', async () => {
    const { engine, jobs } = await mountWorkbench({ project: {} })
    act(() => {
      jobs.startTranscribe({ language: 'en', modelId: 'whisper-base_timestamped@608c49e6', diarize: false, mode: 'replace' })
    })
    const jobId = jobs.getState().running?.jobId
    act(() => {
      engine.emitAsr({ t: 'job:error', jobId: jobId as string, error: { code: 'ENGINE_INTERNAL', retryable: true } })
    })
    expect(screen.queryByTestId('toast'), 'a store-owned error NEVER toasts').toBeNull()
    expect(screen.getByTestId('job-error').textContent ?? '', 'the status-bar surface is unchanged (unit-114)').toBe('ENGINE_INTERNAL')
  })

  test('ADVERSE 119.4: a store-owned DECODE_STALL (running transcribe, errorKind set) raises NO toast either', async () => {
    // mode 'replace' on purpose: an ALIGN-owned error suppresses the
    // status-bar span by frozen unit-08 design (alignFailureCodes — the chip
    // owns the code), which would muddy this discriminator leg. The toast
    // contract is the target: kind set ⇒ never toast, whatever the code.
    const { engine, jobs } = await mountWorkbench({ project: {} })
    act(() => {
      jobs.startTranscribe({ language: 'en', modelId: 'whisper-base_timestamped@608c49e6', diarize: false, mode: 'replace' })
    })
    const jobId = jobs.getState().running?.jobId
    act(() => {
      engine.emitAsr({ t: 'job:error', jobId: jobId as string, error: { code: 'DECODE_STALL', retryable: true } })
    })
    expect(screen.queryByTestId('toast'), 'a store-owned error NEVER toasts — whatever the code').toBeNull()
    expect(screen.getByTestId('job-error').textContent ?? '').toBe('DECODE_STALL')
  })

  test('ADVERSE 119.4: NETWORK with a kind SET (the align offline fast-fail shape) STILL toasts with the unit-206 copy — the offlineFastFail branch is live', async () => {
    // unit-204 records the align fast-fail kind-owned (errorKind='align');
    // a mutant that drops the offlineFastFail branch silences it.
    const { engine, jobs } = await mountWorkbench({ project: {} })
    act(() => {
      jobs.startTranscribe({ language: 'en', modelId: 'whisper-base_timestamped@608c49e6', diarize: false, mode: 'align' })
    })
    const jobId = jobs.getState().running?.jobId
    act(() => {
      engine.emitAsr({ t: 'job:error', jobId: jobId as string, error: { code: 'NETWORK', retryable: true } })
    })
    expect(screen.getByTestId('toast-detail').textContent ?? '').toContain('NETWORK')
    expect(screen.getByTestId('toast-primary').textContent ?? '', 'the unit-206 offline copy is byte-identical').toBe(COPY_NETWORK)
  })

  test('ADVERSE 119.4: orphan UNKNOWN codes (DECODE_STALL, FFMPEG_REQUIRED — probe-reachable, unmapped) fall back to the generic human sentence — never silent, never raw', async () => {
    for (const code of ['DECODE_STALL', 'FFMPEG_REQUIRED'] as const) {
      cleanup()
      const { engine } = await mountWorkbench()
      probeRejecting(engine, code)
      dispatchDrop(dropZone(), [badMediaFile()])
      await waitFor(() => expect(screen.getByTestId('job-error').textContent).toBe(code))
      expect(screen.queryByTestId('toast'), `unmapped ${code} still announces — never silent`).not.toBeNull()
      const primary = (screen.getByTestId('toast-primary').textContent ?? '').trim()
      expect(primary, `the generic human fallback for ${code}`).toBe(GENERIC_FALLBACK)
      expect(primary, `never raw for ${code}`).not.toMatch(RAW_CODE)
      expect(screen.getByTestId('toast-detail').textContent ?? '').toContain(code)
    }
  })
})

describe('ADVERSE 119.5: the NETWORK fast-fail regression — unit-206 copy holds; NETWORK and a probe rejection coexist', () => {
  test('ADVERSE 119.5: the offline fast-fail still announces with its byte-identical copy (orphan slot)', async () => {
    const { engine } = await mountWorkbench({ project: {} })
    act(() => {
      engine.emitAsr({ t: 'job:error', jobId: 'net-1', error: { code: 'NETWORK', retryable: true } })
    })
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent).toContain('NETWORK'))
    expect(screen.getByTestId('toast-primary').textContent ?? '', 'FR-119.2 byte-identical pin').toBe(COPY_NETWORK)
  })

  test('ADVERSE 119.5: NETWORK landing over a visible probe-rejection toast MERGES — both codes, order preserved, nothing stolen', async () => {
    const { engine } = await mountWorkbench()
    probeRejecting(engine, 'UNSUPPORTED_MEDIA')
    dispatchDrop(dropZone(), [badMediaFile()])
    await waitFor(() => expect(screen.getByTestId('job-error').textContent).toBe('UNSUPPORTED_MEDIA'))

    act(() => {
      engine.emitAsr({ t: 'job:error', jobId: 'net-2', error: { code: 'NETWORK', retryable: true } })
    })
    expect(screen.getByTestId('toast-detail').textContent ?? '', 'the functional merge appends — the probe code is never replaced').toBe('UNSUPPORTED_MEDIA · NETWORK')
    const primary = (screen.getByTestId('toast-primary').textContent ?? '').trim()
    expect(primary).toContain(COPY_UNSUPPORTED_MEDIA)
    expect(primary, 'the offline sentence joins too').toContain('offline')
    expect(primary, 'no raw code in the merged primary').not.toMatch(RAW_CODE)
  })
})

describe('ADVERSE 119.6: OVERLAPPING intake flights — each flight drains its OWN queue and merges at its own flushSync; never stolen across flights', () => {
  test('ADVERSE 119.6: a probe rejection announced during flight 2 is NEVER stolen by flight 1 (slow caption import) completing afterwards', async () => {
    // Attack shape (brief surface 1: "intake reject + probe reject + another
    // intake reject" in quick succession): flight 1 = [notes.txt, hold.vtt] —
    // notes.txt rejects instantly, hold.vtt SUSPENDS classification on a held
    // sniff (a real large-caption parse). Flight 2 = a probe-rejected media
    // file — it completes WHILE flight 1 is suspended: its rejection queues
    // under its OWN token and merges at ITS flushSync (announced). Flight 1
    // then completes: its outcome flushSync is a functional merge updater
    // (absolute writes remain only on the catch path) — this leg was authored
    // as the F1 repro for the pre-fix ABSOLUTE setToastCodes and now pins the
    // shipped merge-never-steal guarantee under that ordering.
    let releaseSniff!: (format: CaptionFormat | null) => void
    const held = new Promise<CaptionFormat | null>((resolve) => {
      releaseSniff = resolve
    })
    const importService: ImportCaptionsService = {
      sniff: (file) => (file.name === 'hold.vtt' ? held : Promise.resolve('vtt')),
      importCaptions: () => Promise.resolve(CANNED_IMPORT_RESULT),
    }
    const { engine } = await mountWorkbench({ importService })
    probeRejecting(engine, 'UNSUPPORTED_MEDIA')

    // Flight 1 starts and suspends on the held sniff (notes.txt already rejected).
    dispatchDrop(dropZone(), [new File(['just notes'], 'notes.txt', { type: 'text/plain' }), new File(['WEBVTT\n'], 'hold.vtt', { type: 'text/vtt' })])
    // Flight 2 completes during flight 1's suspension — its probe rejection
    // must be announced (queued during handleFiles, merged at its flushSync).
    dispatchDrop(dropZone(), [badMediaFile('bad-2.mp3')])
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent ?? '').toContain('UNSUPPORTED_MEDIA'), 'flight 2\'s probe rejection announces')

    // Flight 1 completes (classification resumes; its notes.txt rejection settles).
    act(() => {
      releaseSniff('vtt')
    })
    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent ?? '').toContain('UNSUPPORTED_TYPE'), 'flight 1\'s outcome lands')

    // Evidence (holds in BOTH worlds): the error slot still carries the probe
    // code, so the status bar keeps it honest — the loss is confined to the
    // human toast half.
    expect(screen.getByTestId('job-error').textContent ?? '', 'the status-bar code surface survives either way').toBe('UNSUPPORTED_MEDIA')

    // The ideal (merge-never-steal): flight 1 completing later must NOT evict
    // the already-announced probe rejection — both codes survive on the toast.
    expect(
      screen.getByTestId('toast-detail').textContent ?? '',
      'flight 1 completing later must not STEAL flight 2\'s announced probe rejection (RULING 1 — merge, never replace)',
    ).toContain('UNSUPPORTED_MEDIA')
  })
})

describe('ADVERSE 119.7: the catch-path drain — a queued code never leaks into INTAKE_FAILED', () => {
  test('ADVERSE 119.7: a probe rejection queued during the flight, then a throwing postMedia — the toast carries INTAKE_FAILED only; the queued code\'s surface stays the status bar', async () => {
    const { engine } = await mountWorkbench()
    probeRejecting(engine, 'UNSUPPORTED_MEDIA')
    let calls = 0
    const original = engine.postMedia.bind(engine)
    engine.postMedia = (request) => {
      calls += 1
      if (calls === 2) throw new Error('media worker gone (simulated)')
      original(request)
    }
    dispatchDrop(dropZone(), [badMediaFile('bad-a.mp3'), badMediaFile('bad-b.mp3')])

    await waitFor(() => expect(screen.getByTestId('toast-detail').textContent ?? '').toContain('INTAKE_FAILED'))
    expect(screen.getByTestId('toast-detail').textContent ?? '', 'the drained queue code never leaks into the failure toast').toBe('INTAKE_FAILED')
    expect(screen.getByTestId('toast-primary').textContent ?? '').toBe(COPY_INTAKE_FAILED)
    expect(screen.getByTestId('job-error').textContent ?? '', 'the queued code\'s honest surface is the frozen status bar').toBe('UNSUPPORTED_MEDIA')
  })
})

describe('ADVERSE 119.8: SECURITY-03 — canary file names and canary detail strings never reach any toast surface', () => {
  test('ADVERSE 119.8: a canary-named dropped file and a canary-bearing job-error detail stay out of the toast, the status bar and the console', async () => {
    const spy = createRedactionSpy()
    try {
      const { engine } = await mountWorkbench()
      probeRejecting(engine, 'UNSUPPORTED_MEDIA')
      dispatchDrop(dropZone(), [new File([new Uint8Array(64)], `${CANARY_MARKER}.mp3`, { type: 'audio/mpeg' })])
      await waitFor(() => expect(screen.getByTestId('job-error').textContent).toBe('UNSUPPORTED_MEDIA'))

      const toast = screen.getByTestId('toast')
      expect(toast.textContent ?? '', 'SECURITY-03: the dropped file NAME never renders').not.toContain(CANARY_MARKER)
      expect(screen.getByTestId('job-error').textContent ?? '').not.toContain(CANARY_MARKER)

      // A canary-bearing DETAIL on a subsequent orphan error: the detail line
      // renders codes only — the raw detail string never surfaces.
      act(() => {
        engine.emitAsr({ t: 'job:error', jobId: 'canary-detail-1', error: { code: 'DECODE_STALL', retryable: true, detail: `ffmpeg choked on ${CANARY_MARKER}` } })
      })
      expect(screen.getByTestId('toast-detail').textContent ?? '').toContain('DECODE_STALL')
      expect(screen.getByTestId('toast').textContent ?? '', 'SECURITY-03: the detail string never renders').not.toContain(CANARY_MARKER)

      const verdict = spy.settle()
      expect(verdict.leaks, 'SECURITY-03: zero content in console surfaces').toEqual([])
      expect(verdict.clean).toBe(true)
    } finally {
      spy.restore()
    }
  })
})