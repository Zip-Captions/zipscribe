// CC-120.1 (L5, chromium, production build): the #50 residual-b ACCEPTED half —
// an accepted Start closes the Transcribe popover and the status bar carries
// the run (phase + percent). REAL whisper-tiny through the sanctioned
// routeAsrNetwork policy (bytes from the LOCAL model cache; zero external
// origins), real picker intake, real popover, real jobs slice → real
// asr.worker — the truth-harness doctrine of e2e/status (unit-114).
//
// The >100 MB download-confirm gate (the uncached 125 MB tiny row) is NOT an
// acceptance — when it fires, the popover survives it and the user answers it
// ([RULING] 1). RED-before: the popover stays open on Start (#50's "popup does
// not close") — the frozen intent/persistence Start legs are NOT touched by
// this file; they stay frozen and must stay green on their own.
//
// SECURITY-03: asserted strings are codes/numbers/labels; the request audit
// stays empty of non-allowlisted hosts.
import { expect, test } from '@playwright/test'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import { attachSecurityGuards, CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { parseStatusText, assertFixture, boot, intakeMedia, TINY_ID } from './helpers/truth-harness'

const PREVIEW_BASE = 'http://127.0.0.1:4310'

test.describe('CC-120.1 (L5): accepted Start closes the popover; the status bar carries the run', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-120.1: Start accepted (confirm gate answered) → the popover is gone and the status bar shows the active phase + percent', async ({ page, context }) => {
    test.setTimeout(240_000)
    assertFixture()
    assertModelCachePresent()
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    const audit = attachSecurityGuards(context, page)
    await routeAsrNetwork(page, PREVIEW_BASE, counters)

    await boot(page)
    await intakeMedia(page)

    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover'), 'the Transcribe popover opened').toBeVisible({ timeout: 10_000 })
    await page.locator(`[data-testid=transcribe-model-option][data-model-id="${TINY_ID}"]`).click()
    await page.getByTestId('transcribe-start-button').click()

    // The uncached 125 MB row may raise the >100 MB gate. If it does, the
    // gate is NOT an acceptance: the popover must survive it and the user
    // answers it. (Absent gate — e.g. an already-warm profile — the leg
    // proceeds; the acceptance contract below is unconditional.)
    const confirm = page.getByTestId('model-download-confirm-button')
    // isVisible() ignores its timeout and returns immediately (Playwright docs:
    // class-locator#locator-is-visible) — the gate can raise ~40 ms after
    // Start, so waitFor is the only correct probe for "did the gate fire".
    const gateRaised = await confirm.waitFor({ state: 'visible', timeout: 15_000 }).then(() => true, () => false)
    if (gateRaised) {
      await expect(page.getByTestId('transcribe-popover'), 'the confirm gate is NOT an acceptance — the job has not started ([RULING] 1)').toBeVisible()
      await confirm.click()
    }

    // [RULING] 1: after an accepted Start the popover is GONE — and the
    // compound predicate is what makes this ACCEPTANCE-specific: the existing
    // FR-204 completion-dismiss effect ALSO closes the popover, but only when
    // the run is OVER (status back to completed/idle, progressbar gone). The
    // predicate demands the popover be gone WHILE the status bar still
    // carries an active phase + printed percent — a state only an accepted,
    // still-running Start produces. RED-before: the popover stays open
    // through the whole active run (it closes only at completion) — #50's
    // "popup does not close". After the builder: it closes at acceptance,
    // while the run is active.
    await expect
      .poll(
        async () => {
          const popoverGone = (await page.getByTestId('transcribe-popover').count()) === 0
          if (!popoverGone) return null
          const bar = await page.getByTestId('job-progressbar').count()
          if (bar === 0) return null // the run ended — completion-dismiss is not acceptance
          const status = ((await page.getByTestId('status-bar').textContent()) ?? '').toLowerCase()
          if (!/downloading|warming|transcribing|aligning/u.test(status)) return null
          return parseStatusText(status).percent !== null ? status : null
        },
        { timeout: 150_000, message: 'the popover never closed WHILE the run was still active — #50: an accepted Start must close the popup; the FR-204 completion-dismiss only closes it after the run ends' },
      )
      .not.toBeNull()
    expect(audit.external, 'no non-allowlisted host was touched').toEqual([])
  })
})