// CC-114.2 (L5, chromium, production build, real whisper-tiny): the save
// indicator must stop spamming its polite live region during a job. #60
// (BINDING): the indicator flipped `unsaved changes`/`saved` every 1–3 s
// while transcription streamed rows — it is `aria-live="polite"`
// (src/ui/shell/Workbench.tsx SaveStateIndicator, which flushSyncs every
// persistence push), so every autosave cycle of the 2 s-debounce engine
// (src/state/services/persistence.ts AUTOSAVE_DEBOUNCE_MS, re-armed by the
// continuous stream-commit flow) announced 2–3 text changes to AT.
//
// The floor, derived honestly (not tuned): FR-114.3 pins the fix shape at a
// min-dwell/trailing debounce ≥ 1.5 s, so a compliant indicator announces at
// most ⌊10 s / 1.5 s⌋ + 1 = 7 text transitions in ANY 10 s window; the
// measured 1–3 s flapping produces 9–15. A MutationObserver (not the 300 ms
// poll) records EVERY announced change, so the floor cannot be dodged by
// sampling luck. Prerequisites first: the job really ran and the sampler
// really observed the live region move.
import { expect, test } from '@playwright/test'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import { CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { assertFixture, boot, dismissConfirmGate, intakeMedia, sampleJob, startTinyJob } from './helpers/truth-harness'

const PREVIEW_BASE = 'http://127.0.0.1:4310'
const WINDOW_MS = 10_000
/** ⌊WINDOW_MS / 1.5 s⌋ + 1 — the honest FR-114.3 dwell bound (see header). */
const MAX_TRANSITIONS_PER_WINDOW = 7

test.describe('CC-114.2 (L5): save-indicator live-region spam floor during a real job', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-114.2: a real tiny job never makes the save live region exceed 7 announced transitions in any 10 s window (#60 flapped every 1–3 s)', async ({ page }) => {
    test.setTimeout(420_000)
    assertFixture()
    assertModelCachePresent()
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    await routeAsrNetwork(page, PREVIEW_BASE, counters)
    await boot(page)
    await intakeMedia(page)

    await startTinyJob(page)
    const sampled = sampleJob(page, { intervalMs: 300, rowFloor: 5, settleMs: 10_000, overallTimeoutMs: 300_000 })
    await dismissConfirmGate(page)
    const result = await sampled

    // ── Prerequisites ──
    expect(result.ended, 'the job reached an operational end').toBe(true)
    expect(result.rows, 'the REAL job produced transcript rows').toBeGreaterThanOrEqual(5)
    expect(result.samples.length, 'the sampler recorded ≥ 8 samples').toBeGreaterThanOrEqual(8)
    expect(counters.modelHost, 'the model was really served').toBeGreaterThan(0)
    expect(counters.blocked, 'no runtime request left the allowlist').toEqual([])

    // Collapse the raw MutationObserver stream to ANNOUNCED transitions
    // (a text change is one announcement; the same text re-firing is not).
    const transitions: { t: number; text: string }[] = []
    for (const change of result.saveChanges) {
      if (transitions.length === 0 || transitions[transitions.length - 1]!.text !== change.text) transitions.push(change)
    }
    // Non-vacuity: during a real job the indicator moved at least once (the
    // first committed rows dirty the project; a save lands afterwards).
    expect(transitions.length, 'the save live region observed at least one announced change during the real job (sampler liveness)').toBeGreaterThanOrEqual(1)

    // ── The floor: sliding 10 s windows ──
    let worstCount = 0
    let worstAt = 0
    for (let i = 0; i < transitions.length; i += 1) {
      const startT = transitions[i]!.t
      let count = 0
      for (let j = i; j < transitions.length && transitions[j]!.t - startT < WINDOW_MS; j += 1) count += 1
      if (count > worstCount) {
        worstCount = count
        worstAt = startT
      }
    }
    const windowTexts = transitions.filter((t) => t.t >= worstAt && t.t - worstAt < WINDOW_MS).map((t) => t.text)
    expect(worstCount, `#60 live-region spam: ${String(worstCount)} announced save-indicator transitions in the worst 10 s window (from t=${String(worstAt)}ms: ${JSON.stringify(windowTexts)}) — the FR-114.3 dwell floor allows ${String(MAX_TRANSITIONS_PER_WINDOW)}`).toBeLessThanOrEqual(MAX_TRANSITIONS_PER_WINDOW)
  })
})
