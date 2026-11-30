// CC-114.3 (L5, chromium, production build): worker/boot failure must surface
// WITHIN 2 s of Start, with codes only — the #50 surfacing half (worker boot
// failure / model load failure must "surface visibly (status bar + popover
// inline, codes-only text per SECURITY-03) within 2 s of the failure; Start
// never stays inert-silent"; today it is silent or generic).
//
// Harness (sanctioned route block, fresh profile): the built ASR worker
// chunk (`asr.worker-*.js`, the module worker src/engine/asr/worker-host.ts
// constructs) is answered 404, so `new Worker(...)` import rejects the moment
// Start posts the job. The leg MEASURES elapsed from the Start click to the
// coded failure — the spec floor (2 000 ms) is the contract and stays
// asserted as-is (spec § Risks: if a legitimately slower build measures
// higher, REPORT the measurement, never loosen the assertion).
//
// The coded surface follows the frozen patterns: the status-bar
// [data-testid=job-error] (unit-108, codes-only) or the unit-111/112 toast
// contract's [data-testid=toast-detail] (codes joined by ' · ') — never a
// modal, never prose in the code slots, never the canary.
import { expect, test } from '@playwright/test'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import { attachSecurityGuards, CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { CANARY_MARKER } from '../../src/test-support/redaction'
import { assertFixture, boot, intakeMedia, startTinyJob } from './helpers/truth-harness'

const PREVIEW_BASE = 'http://127.0.0.1:4310'
const SURFACE_TIMEOUT_MS = 30_000 // generous probe — the ASSERTED contract is the 2 s floor below
const SPEC_FLOOR_MS = 2_000

/** Coded, code-only copy (SECURITY-03): uppercase code tokens, the toast
 *  detail's ' · ' join and separators only — no prose, no content. */
const CODE_ONLY = /^[A-Z0-9_]+(?:\s*·\s*[A-Z0-9_]+)*$/u

test.describe('CC-114.3 (L5): blocked ASR worker → coded status within 2 s of Start, never silent', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-114.3: worker import blocked → WORKER-class coded failure visible ≤ 2 s (measured) + honest Start affordance', async ({ page, context }) => {
    test.setTimeout(120_000)
    assertFixture()
    assertModelCachePresent()
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    const audit = attachSecurityGuards(context, page)
    await routeAsrNetwork(page, PREVIEW_BASE, counters)

    const blockedHits: string[] = []
    // CONTEXT route, not page route: the dedicated-worker script fetch is
    // context/SW-surfaced (measured: a page.route never sees the
    // asr.worker-*.js request, a context.route does).
    await context.route('**/asr.worker*.js', (route) => {
      blockedHits.push(route.request().url())
      void route.fulfill({ status: 404, contentType: 'text/plain', body: 'blocked by unit-114 worker-boot harness' })
    })

    await boot(page)
    await intakeMedia(page)

    await startTinyJob(page)
    const startedAt = Date.now()
    const codedFailure = page.locator('[data-testid=job-error], [data-testid=toast-detail]').filter({ hasText: /WORKER|BOOT/iu })
    let surfacedAt = -1
    try {
      await codedFailure.first().waitFor({ state: 'visible', timeout: SURFACE_TIMEOUT_MS })
      surfacedAt = Date.now() - startedAt
    } catch {
      surfacedAt = Date.now() - startedAt // timed out — the measurement goes into the red message
    }

    // ── Prerequisite: the harness really blocked the worker script ──
    expect(blockedHits.length, 'the ASR worker chunk was requested and blocked (harness proof)').toBeGreaterThanOrEqual(1)

    // ── #50: never silent — a WORKER/BOOT-coded status must appear ──
    const surfaced = surfacedAt >= 0 && surfacedAt < SURFACE_TIMEOUT_MS
    expect(surfaced, `#50: worker boot failure stayed SILENT — no WORKER/BOOT-coded job-error/toast surfaced after ${String(surfacedAt)}ms (Start left inert-silent)`).toBe(true)

    // ── The measured contract: ≤ 2 s from Start (spec floor, not loosened) ──
    expect(surfacedAt, `failure surfaced ${String(surfacedAt)}ms after Start — the spec floor is 2000ms (report the measurement, do NOT loosen it)`).toBeLessThanOrEqual(SPEC_FLOOR_MS)

    // ── Codes-only copy (SECURITY-03) ──
    // The dedicated code slots are frozen code-only surfaces (unit-108
    // job-error: the EngineError CODE; unit-111/112 toast-detail: codes
    // joined by ' · '). Human copy belongs in toast-primary only.
    const codeSlots: string[] = []
    for (const selector of ['[data-testid=job-error]', '[data-testid=toast-detail]']) {
      const located = page.locator(selector)
      const count = await located.count()
      for (let i = 0; i < count; i += 1) codeSlots.push(((await located.nth(i).textContent()) ?? '').trim())
    }
    const coded = codeSlots.filter((text) => /WORKER|BOOT/iu.test(text))
    expect(coded.length, 'a WORKER/BOOT-class coded failure renders in a code slot (status job-error or toast detail)').toBeGreaterThanOrEqual(1)
    for (const text of codeSlots) {
      expect(text, `the coded surface must render codes only, never prose: "${text}"`).toMatch(CODE_ONLY)
    }
    const canaryLeak = codeSlots.filter((text) => text.includes(CANARY_MARKER))
    expect(canaryLeak, 'canary never appears on the failure surfaces').toEqual([])

    // ── Honest capability reflection at the Start affordance (#50 req. 1) ──
    // After the coded failure, the popover must carry a code/notice, or the
    // Start affordance must stop offering a run that cannot run.
    const popoverText = ((await page.getByTestId('transcribe-popover').textContent().catch(() => '')) ?? '')
    const startDisabled = await page.getByTestId('transcribe-start-button').isDisabled().catch(() => false)
    const popoverCarriesCode = /[A-Z][A-Z0-9_]{3,}/u.test(popoverText)
    expect(popoverCarriesCode || startDisabled, `the Start affordance still silently offers a doomed run — popover carries no code and Start is enabled (popover: "${popoverText}")`).toBe(true)

    expect(audit.external, 'no non-allowlisted host was touched').toEqual([])
  })
})
