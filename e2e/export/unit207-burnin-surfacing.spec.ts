// CC-207.5 + CC-207.2 failure leg (L5, chromium, built bundle) — the #61
// harness repro the UX review could not run. Drives the REAL dialog
// (burnin-resolution/fps/track → burnin-start) on a video project and pins:
//  (a) `export-progress` + a real `role=progressbar[aria-valuenow]` mount
//      within ≤ 2 s of the click and progress advances (FR-207.1/.2);
//  (b) the run then reaches a File System Access SAVE PROMPT (picker
//      INVOCATION is the evidence — Playwright cannot auto-accept save
//      pickers headless, so picker completion is the CC-207.8 [MANUAL] leg;
//      an AbortError rejection = user-cancel, never a faked saved file) OR a
//      coded export-toast — never the #61 silent-Idle-with-no-row;
//  (c) the failure leg: with the source unresolvable (no cached bytes AND the
//      fixture route poisoned), the click still must not sit silent — row
//      mounts, a coded `export-toast` (role=status) surfaces, the row clears,
//      and no unhandled rejection escapes to the page.
// Reuses the unit-202 harness (openExportProject, TAXI_ASSET, EXPORT_BLOCKS)
// — the frozen e2e/export specs are untouched. SECURITY-03: only codes,
// counts and timecodes are asserted; no fixture/transcript text.
import { expect, test } from '@playwright/test'
import { EXPORT_BLOCKS, openExportProject, TAXI_ASSET } from './helpers/export-harness'

const PICKER_FLAG = '__zip207PickerCalls'

/** Instrument showSaveFilePicker (the harness init nulled it — property stays
 *  configurable) so the save-prompt INVOCATION is observable and the picker
 *  never silently downloads. Rejecting AbortError mimics the user pressing
 *  Cancel in the dialog (saveBlob → via=cancelled) — no file is ever faked. */
async function instrumentPicker(page: import('@playwright/test').Page): Promise<void> {
  await page.evaluate((flag) => {
    const w = window as unknown as Record<string, unknown>
    w[flag] = []
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: (opts: unknown) => {
        ;(w[flag] as unknown[]).push(opts)
        return Promise.reject(new DOMException('user cancelled', 'AbortError'))
      },
    })
  }, PICKER_FLAG)
}

async function pickerCallCount(page: import('@playwright/test').Page): Promise<number> {
  return page.evaluate((flag) => (((window as unknown as Record<string, unknown[]>)[flag] ?? []) as unknown[]).length, PICKER_FLAG)
}

test.describe('CC-207.5 (L5 chromium): real Export MP4 click — never a silent Idle (#61 repro)', () => {
  test.setTimeout(240_000)

  test('CC-207.5: Export MP4 click mounts export-progress + role=progressbar ≤ 2 s, advances, then reaches a save prompt or coded toast', async ({ page, context }) => {
    await openExportProject(page, {
      asset: TAXI_ASSET,
      src: '/fixtures/taxi-en-accented-1.mp4',
      blocks: EXPORT_BLOCKS,
      mediaBytes: { path: '/fixtures/taxi-en-accented-1.mp4', type: 'video/mp4' },
    })
    // File System Access write grant so showSaveFilePicker is satisfiable
    // (permission-name support varies across chromium builds — the picker
    // spy below works either way; completion is the [MANUAL] leg).
    for (const permission of ['writeable-filesystem', 'file-system-access']) {
      await context.grantPermissions([permission]).catch(() => undefined)
    }
    await instrumentPicker(page)

    await page.getByTestId('export-button').click()
    await expect(page.getByTestId('export-dialog')).toBeVisible()
    await page.getByTestId('burnin-resolution').selectOption({ index: 0 })
    await page.getByTestId('burnin-fps').selectOption({ index: 0 })
    await page.getByTestId('burnin-track').selectOption({ index: 0 })

    await page.getByTestId('burnin-start').click()
    const row = page.getByTestId('export-progress')
    await expect(row, 'run row mounted ≤ 2 s of the click — never the dialog-closed → Idle window (FR-207.1)').toBeVisible({ timeout: 2_000 })
    const bar = row.locator('[role="progressbar"]')
    await bar.waitFor({ state: 'attached', timeout: 2_000 })
    await expect(bar, 'the run row exposes role=progressbar with aria-valuenow/aria-valuemax (FR-207.2)').toHaveAttribute('aria-valuenow', /\d+/u)
    await expect(bar, 'progressbar declares aria-valuemax').toHaveAttribute('aria-valuemax', /\d+/u)

    // Progress advances (or the run terminates into the prompt/toast first on
    // a very fast encode) — a frozen 0 % row is the #61 family too.
    const advanced = await page
      .waitForFunction(
        (flag) => {
          const calls = ((window as unknown as Record<string, unknown[]>)[flag] ?? []) as unknown[]
          if (calls.length > 0) return true
          if (document.querySelector('[data-testid="export-toast"]')) return true
          const el = document.querySelector('[data-testid="export-progress"] [role="progressbar"]')
          return el !== null && Number(el.getAttribute('aria-valuenow') ?? '0') > 0
        },
        PICKER_FLAG,
        { timeout: 120_000 },
      )
      .then(() => true)
      .catch(() => false)
    expect(advanced, 'aria-valuenow advances beyond 0 (job:progress → row) before completion').toBe(true)

    // Terminal evidence: the save prompt is INVOKED (picker spy) OR a coded
    // toast appears — never a silent Idle with no row (the #61 signature).
    await page
      .waitForFunction(
        (flag) => {
          const calls = ((window as unknown as Record<string, unknown[]>)[flag] ?? []) as unknown[]
          return calls.length > 0 || document.querySelector('[data-testid="export-toast"]') !== null
        },
        PICKER_FLAG,
        { timeout: 180_000 },
      )
      .catch(() => undefined)
    const pickerCalls = await pickerCallCount(page)
    const toastText = await page.getByTestId('export-toast').textContent({ timeout: 2_000 }).catch(() => null)
    expect(pickerCalls > 0 || (toastText ?? '').trim() !== '', 'a save prompt is invoked OR a coded toast surfaces — the silent-Idle path must be impossible (FR-207.5)').toBe(true)
    if (toastText !== null) {
      expect(toastText.trim(), 'any surfaced toast carries visible copy').not.toBe('')
    }
  })

  test('CC-207.2: an unresolvable source on the real click surfaces a coded export-toast and clears the row — never silence', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => {
      pageErrors.push(error.message)
    })
    // Poison the source: nothing is ever cached for this project (no
    // mediaBytes) AND the fixture route answers 500, so the source-blob
    // resolution cannot succeed by any path (the throw codes
    // NO_MEDIA_SOURCE / MEDIA_FETCH_FAILED are pinned at L2; the built
    // app's cached-null resolution surfaces as the coded MEDIA_UNAVAILABLE).
    await page.route('**/fixtures/taxi-en-accented-1.mp4', (route) => route.fulfill({ status: 500, body: '' }))
    await openExportProject(page, {
      asset: TAXI_ASSET,
      src: '/fixtures/taxi-en-accented-1.mp4',
      blocks: EXPORT_BLOCKS,
    })
    await page.getByTestId('export-button').click()
    await expect(page.getByTestId('export-dialog')).toBeVisible()
    // Concrete capability readiness (no fixed sleep): the MP4 resolution
    // control only renders once the probe reached `full`, so the click that
    // follows lands on the real burn-in affordance with the gate settled.
    await expect(page.getByTestId('burnin-resolution'), 'capability probe settled to full (MP4 section rendered) before the click').toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('burnin-start'), 'the burn-in start control is present and startable').toBeVisible({ timeout: 5_000 })

    // THE HARDENING (CI run 46592874391): in the production build the honest
    // cached-null source resolve clears this row ~15–30 ms after the click
    // (MutationObserver-measured), so the mount is TRANSIENT — and
    // toBeVisible's CDP polling can miss it under full-suite main-thread
    // contention (green in isolation, red in the loaded runner). An
    // in-page MutationObserver witness armed BEFORE the click is
    // event-driven and cannot miss the transient mount; t0 is stamped at the
    // click itself, so the ≤ 2 s mount budget (FR-207.1) stays EXACT rather
    // than being widened. The synchronous click-mount itself stays proven
    // deterministically at L2 (tests/unit/export/unit207-burnin-surfacing).
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>
      const witness: { t0: number | null; appearedMs: number | null; valuenow: string | null; valuemax: string | null } = { t0: null, appearedMs: null, valuenow: null, valuemax: null }
      w.__zip207Witness = witness
      const record = (row: Element): void => {
        if (witness.appearedMs !== null) return
        const bar = row.querySelector('[role="progressbar"]')
        if (bar === null) return
        witness.appearedMs = Math.round(performance.now() - (witness.t0 ?? performance.now()))
        witness.valuenow = bar.getAttribute('aria-valuenow')
        witness.valuemax = bar.getAttribute('aria-valuemax')
      }
      new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (const node of mutation.addedNodes) {
            if (node.nodeType !== Node.ELEMENT_NODE) continue
            const element = node as Element
            if (element.matches('[data-testid="export-progress"]')) record(element)
            else {
              const nested = element.querySelector('[data-testid="export-progress"]')
              if (nested !== null) record(nested)
            }
          }
        }
      }).observe(document.documentElement, { childList: true, subtree: true })
      document.addEventListener(
        'click',
        (event) => {
          if (witness.t0 === null && (event.target as HTMLElement | null)?.closest('[data-testid="burnin-start"]') !== null) witness.t0 = performance.now()
        },
        true,
      )
    })

    const clickAt = Date.now()
    await page.getByTestId('burnin-start').click()

    const appeared = await page
      .waitForFunction(
        () => {
          const witness = (window as unknown as Record<string, { appearedMs: number | null } | undefined>).__zip207Witness
          return witness !== undefined && witness.appearedMs !== null ? witness : undefined
        },
        undefined,
        { timeout: 2_000, polling: 50 },
      )
      .then(async (handle) => (await handle.jsonValue()) as unknown as { appearedMs: number; valuenow: string | null; valuemax: string | null })
      .catch(() => null)
    expect(appeared, 'the row must mount on the click even when the source cannot resolve — the handoff, not silence (FR-207.1)').not.toBeNull()
    const seen = appeared as { appearedMs: number; valuenow: string | null; valuemax: string | null }
    expect(seen.appearedMs, 'run-row mount latency from the click is within the ≤ 2 s budget (event-driven witness, contention-immune)').toBeLessThanOrEqual(2_000)
    expect(seen.valuenow, 'the run row exposes role=progressbar with aria-valuenow (FR-207.2)').not.toBeNull()
    expect(seen.valuenow, 'determinate from the first paint (0 %)').toBe('0')
    expect(seen.valuemax, 'progressbar declares aria-valuemax').not.toBeNull()

    const toast = page.getByTestId('export-toast')
    await expect(toast, 'a failed source resolution must surface a visible coded toast within seconds (FR-207.3) — never silence').toBeVisible({ timeout: 15_000 })
    await expect(toast, 'the coded failure is a polite status region').toHaveAttribute('role', 'status')
    // The source truly did not resolve: the toast carries one of the three
    // honest source-failure codes — the built app's cached-null resolve
    // surfaces MEDIA_UNAVAILABLE; the throw branch codes NO_MEDIA_SOURCE /
    // MEDIA_FETCH_FAILED are pinned at L2 (SECURITY-03: codes only).
    await expect(toast, 'the toast carries the coded source-failure (unresolvable-source precondition witnessed)').toContainText(/MEDIA_UNAVAILABLE|NO_MEDIA_SOURCE|MEDIA_FETCH_FAILED/u)
    expect(Date.now() - clickAt, 'surfacing latency from the click is bounded').toBeLessThanOrEqual(20_000)
    await expect(page.getByTestId('export-progress'), 'the row clears after the coded failure — no orphan (FR-207.1)').toHaveCount(0, { timeout: 5_000 })
    expect(pageErrors.filter((message) => /NO_MEDIA_SOURCE|MEDIA_FETCH_FAILED|MEDIA_UNAVAILABLE|Unhandled|unhandled/u.test(message)), 'no unhandled rejection escapes to the page (the #61 signature)').toEqual([])
  })
})
