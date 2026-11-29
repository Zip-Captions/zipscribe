// CC-114.1 (L5, chromium, production build, real whisper-tiny): the status
// bar tells the truth through a REAL transcription job. BINDING acceptance is
// the GitHub #60 measured table (J-01): `Idle · transcribing` shown together,
// a % that starts at 98 with 1/20 rows and moves BACKWARDS (98→91, 100→99 —
// the audio-clock artifact of src/engine/asr/transcriber.ts:346-347, whose
// processedSec/totalSec are both functions of the PCM reader's decode clock
// plus the current window end, rendered verbatim by Workbench.tsx StatusBar),
// `role=progressbar` never existing, completion never announced, and the
// final state reading `no model · CPU · cache empty` right after a 211 MB
// download. The sampler (~300 ms) runs THROUGH the job — armed at the Start
// click, surviving the confirm gate — and every assertion below is judged on
// what it recorded. Prerequisites (job really ran, rows flowed, model really
// served, ≥ 8 samples) are asserted FIRST so a red criterion can never be
// blamed on infrastructure.
//
// Monotonicity is WITHIN a phase (spec § Risks): equal phase label ⇒ non-
// decreasing %; a % drop is only lawful when the label changed (prevents
// clamp-faking). SECURITY-03: status text is asserted by PATTERN only and
// must never contain the canary marker.
import { expect, test } from '@playwright/test'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import { attachSecurityGuards, CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { CANARY_MARKER } from '../../src/test-support/redaction'
import { assertFixture, boot, dismissConfirmGate, intakeMedia, parseStatusText, sampleJob, startTinyJob, type JobSamples } from './helpers/truth-harness'

const PREVIEW_BASE = 'http://127.0.0.1:4310'
const ACTIVE = /transcribing|downloading|warming/iu

test.describe('CC-114.1 (L5): sampled real job — monotonic %, no Idle/transcribing co-occurrence, progressbar aria, announced completion, truthful post-download cache', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-114.1: real whisper-tiny job sampled at ~300 ms — every #60 defect is gone', async ({ page, context }) => {
    test.setTimeout(420_000)
    assertFixture()
    assertModelCachePresent()
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    const audit = attachSecurityGuards(context, page)
    await routeAsrNetwork(page, PREVIEW_BASE, counters)
    await boot(page)
    await intakeMedia(page)

    await startTinyJob(page)
    const sampled: Promise<JobSamples> = sampleJob(page, { intervalMs: 300, rowFloor: 5, settleMs: 10_000, overallTimeoutMs: 300_000 })
    await dismissConfirmGate(page) // the > 100 MB gate rides INSIDE the sampled window (the #60 t=0 row)
    const result = await sampled

    // ── Prerequisites (must be true for any of the below to mean anything) ──
    expect(result.samples.length, 'the sampler recorded ≥ 8 samples through the job (non-vacuity)').toBeGreaterThanOrEqual(8)
    expect(result.rows, 'the REAL job produced transcript rows (rows flowed)').toBeGreaterThanOrEqual(5)
    expect(result.ended, `the job reached an operational end within the timeout (rows/status quiescent) — hung at ${String(result.rows)} rows`).toBe(true)
    expect(counters.modelHost, 'whisper-tiny was really served (real ASR)').toBeGreaterThan(0)
    expect(counters.blocked, 'no runtime request left the allowlist').toEqual([])

    const samples = result.samples

    // ── SECURITY-03: sampled status/live-region text never carried content ──
    const leaks = samples.filter((sample) => sample.status.includes(CANARY_MARKER) || sample.save.includes(CANARY_MARKER))
    expect(leaks, 'canary never appears in status/save live-region text').toEqual([])

    // The five #60 defect classes are COLLECTED, not fail-fast, so one run
    // shows the builder the whole picture (each entry cites its defect).
    const violations: string[] = []

    // ── (1) The #60 co-occurrence: Idle and transcribing never together ──
    const cooccurring = samples.filter((sample) => {
      const lower = sample.core.toLowerCase()
      return lower.includes('idle') && lower.includes('transcribing')
    })
    if (cooccurring.length > 0) {
      violations.push(`#60 co-occurrence: "Idle · transcribing" together in ${String(cooccurring.length)} samples, first at t=${String(cooccurring[0]!.t)}ms: "${cooccurring[0]!.core}"`)
    }

    // ── (2) Per-phase monotonic % (label change is the only lawful reset) ──
    const activeSamples = samples.filter((sample) => ACTIVE.test(sample.core))
    expect(activeSamples.length, 'prerequisite: the job rendered an active (transcribing/downloading/warming) phase').toBeGreaterThanOrEqual(3)
    let sawWithinPhaseIncrease = false
    let backwardsCount = 0
    let backwardsExample = ''
    for (let i = 1; i < samples.length; i += 1) {
      const a = parseStatusText(samples[i - 1]!.core)
      const b = parseStatusText(samples[i]!.core)
      if (a.phases.length === 0 || b.phases.length === 0) continue
      if (a.phases.join('+') !== b.phases.join('+')) continue // phase boundary — lawful reset
      if (a.percent !== null && b.percent !== null) {
        if (b.percent > a.percent) sawWithinPhaseIncrease = true
        if (b.percent < a.percent) {
          backwardsCount += 1
          if (backwardsExample === '') backwardsExample = `within phase "${b.phases.join('+')}" the % walked ${String(a.percent)}→${String(b.percent)} at t=${String(samples[i]!.t)}ms ("${samples[i - 1]!.core}" → "${samples[i]!.core}")`
        }
      }
    }
    expect(sawWithinPhaseIncrease, 'prerequisite: the % advanced at least once within a phase (a permanently frozen % would make monotonicity vacuous)').toBe(true)
    if (backwardsCount > 0) violations.push(`#60 non-monotonic %: ${String(backwardsCount)} backwards steps within one phase — first: ${backwardsExample}`)

    // ── (3) role=progressbar + aria-valuenow while active (the #60 "never") ──
    const missingBar = activeSamples.filter((sample) => sample.ariaNow === null)
    if (missingBar.length > 0) {
      violations.push(`#60 no progressbar: ${String(missingBar.length)}/${String(activeSamples.length)} active samples had no role=progressbar[aria-valuenow] — first at t=${String(missingBar[0]!.t)}ms: "${missingBar[0]!.core}"`)
    }
    const ariaMismatch = activeSamples
      .map((sample) => ({ sample, parsed: parseStatusText(sample.core) }))
      .filter(({ sample, parsed }) => sample.ariaNow !== null && parsed.percent !== null && Math.abs((sample.ariaNow ?? NaN) - parsed.percent) > 1)
    if (ariaMismatch.length > 0) {
      const first = ariaMismatch[0]!
      violations.push(`aria-valuenow ${String(first.sample.ariaNow)} disagrees with the printed % ${String(first.parsed.percent)} (FR-114.1 alignment) in ${String(ariaMismatch.length)} samples`)
    }

    // ── (4) Terminal completion, announced and STABLE ──
    const final = samples[samples.length - 1]!.core
    if (!final.toLowerCase().includes('complete')) violations.push(`#60 completion never announced: the terminal status reads "${final}"`)
    if (final.toLowerCase().includes('transcribing')) violations.push(`the completed state still claims an active phase: "${final}"`)
    const tail = samples.slice(-4).map((sample) => sample.core)
    if (!tail.every((status) => status === tail[0])) violations.push(`the completed state is not stable — the last ${String(tail.length)} samples read ${JSON.stringify(tail)}`)

    // ── (5) Post-download cache truth (unit-206 single-source query) ──
    // The tiny row's bytes were downloaded AND the job ran on them; the
    // status must not still claim the pre-download world.
    if (/cache empty/iu.test(final)) violations.push(`#60 vs #71: the status contradicts the completed download — reads "${final}"`)
    if (/no model/iu.test(final)) violations.push(`#60: "no model" after a completed model download is the measured lie — reads "${final}"`)

    expect(violations, 'the sampled real job still exhibits the #60 status-lies family').toEqual([])

    expect(audit.external, 'no non-allowlisted host was touched').toEqual([])
  })
})
