// CC-120.2 (L5, chromium, production build): the #50 residual-b FAILED half —
// a Start that cannot proceed keeps the popover open with the coded reason
// inline (codes-only, SECURITY-03), never inert-silent. This leg drives the
// OFFLINE-TOGGLE variant of the forced failure (offline + uncached model →
// the FR-204.2 fast-fail, US-204.2).
//
// The broken-worker variant is the FROZEN e2e/status/worker-boot-failure.spec.ts
// (req 1, verified fixed 2026-12-06 — do NOT rebuild it). What this leg adds
// is the [RULING] 2 popover contract the frozen leg asserts only loosely
// ("popover carries a code token OR Start disabled"): the popover-error code
// SLOT, bounded at the 2 s contract floor, with the popover still open.
//
// SECURITY-03: the code slot renders codes only — never the `detail` string,
// never content; the request audit stays clean.
import { expect, test } from '@playwright/test'
import { routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import { attachSecurityGuards, CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { CANARY_MARKER } from '../../src/test-support/redaction'
import { assertFixture, boot, intakeMedia, TINY_ID } from './helpers/truth-harness'

const PREVIEW_BASE = 'http://127.0.0.1:4310'

/** Coded, code-only copy (SECURITY-03): an uppercase code token, no prose. */
const CODE_ONLY = /^[A-Z][A-Z0-9_]+$/u

/** The contract floor from the criterion ("within 2 s") — never loosened. */
const SURFACE_BUDGET_MS = 2_000

test.describe('CC-120.2 (L5): a failed Start is never inert-silent — the popover stays open with the code inline', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-120.2: offline + uncached model → Start fast-fails: the popover stays open and popover-error carries the CODE within 2 s (codes-only)', async ({ page, context }) => {
    test.setTimeout(150_000)
    assertFixture()
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    const audit = attachSecurityGuards(context, page)
    await routeAsrNetwork(page, PREVIEW_BASE, counters)

    await boot(page)
    await intakeMedia(page)
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover'), 'the Transcribe popover opened').toBeVisible({ timeout: 10_000 })
    await page.locator(`[data-testid=transcribe-model-option][data-model-id="${TINY_ID}"]`).click()

    // Fresh profile → the tiny row is NOT in the Cache API; offline makes the
    // FR-204.2 preflight fast-fail BEFORE any worker post.
    await context.setOffline(true)
    try {
      const startedAt = Date.now()
      await page.getByTestId('transcribe-start-button').click()
      await expect(page.getByTestId('popover-error'), '#50: a failed Start is never inert-silent — a coded reason must surface inline').toBeVisible({ timeout: SURFACE_BUDGET_MS })
      const elapsed = Date.now() - startedAt
      expect(elapsed, `the coded reason surfaced in ${String(elapsed)}ms — the contract floor is ${String(SURFACE_BUDGET_MS)}ms (report the measurement, never loosen it)`).toBeLessThanOrEqual(SURFACE_BUDGET_MS)
      const codeText = ((await page.getByTestId('popover-error').textContent()) ?? '').trim()
      expect(codeText, `the code slot renders the CODE only, never prose: "${codeText}"`).toMatch(CODE_ONLY)
      expect(codeText, 'never the detail string (SECURITY-03)').not.toMatch(/offline_model_missing/iu)
      expect(codeText, 'never content (SECURITY-03)').not.toContain(CANARY_MARKER)
      await expect(page.getByTestId('transcribe-popover'), 'a failed Start keeps the popover open ([RULING] 2)').toBeVisible()
      expect(audit.external, 'no non-allowlisted host was touched').toEqual([])
    } finally {
      await context.setOffline(false)
    }
  })
})