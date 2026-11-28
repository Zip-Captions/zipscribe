// CC-113.5 (L5, chromium, unit-113, issue #70): a reload that lands mid-run
// must NOT lose the blocks the transcription had already committed, and the
// reopened project must surface a CODED interrupted-transcription status with
// a resume/restart affordance — never silently claim an Idle/complete state.
//
// Real whisper-tiny through the sanctioned routeAsrNetwork policy (models
// served from the local cache / vite model-mirror, zero external origins —
// counters.blocked must stay empty). Production UI only (`/`, no bridges):
// real picker intake (media only — empty transcript), real TranscribePopover,
// real jobs slice → real asr.worker. The "crash": once ≥ 5 rows have
// STREAMED INTO THE TRANSCRIPT (the progress-frontier commits —
// src/state/transcribe-commit.ts dispatches `captions-import` at the frontier,
// so rows are user-visible before `job:done`), the page is reloaded
// immediately. HEAD characterization (RED by design): the autosave debounce
// (2 s, src/state/services/persistence.ts) starves under the continuous
// commit stream and there is no pagehide/commit-point flush, so reload shows
// 0 kept rows; `transcription` never becomes 'partial' for ASR (the banner in
// src/ui/shell/ProjectList.tsx is gated on it) and no affordance exists.
//
// SECURITY-03: the assertions read counts, the coded banner (numeric "blocks
// kept" pattern) and button roles — never transcript content.
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../tests/helpers/repo'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit'
const PREVIEW_BASE = 'http://127.0.0.1:4310'

const MP4 = join(REPO_ROOT, 'fixtures', 'speech-2min.mp4')
/** J-108 evidence floor: 5 rows had streamed before the observed crash. */
const ROWS_BEFORE_CRASH_FLOOR = 5

function assertFixture(): void {
  if (!existsSync(MP4)) throw new Error(`${MP4} missing — run \`pnpm fixtures\` (setup step, never during a test)`)
}

async function boot(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.getByTestId('workbench-shell')).toBeVisible({ timeout: 20_000 })
}

async function projectName(page: Page): Promise<string> {
  return (await page.getByTestId('project-name').inputValue()).trim()
}

async function rowEls(page: Page): Promise<number> {
  return page.getByTestId('transcript-row').count()
}

test.describe('CC-113.5 (L5, unit-113): mid-run reload keeps committed blocks and surfaces the interrupted status', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-113.5: real tiny ASR, reload mid-run, reopen keeps every committed row + coded interrupted status + resume affordance', async ({ page }) => {
    test.setTimeout(300_000)
    assertFixture()
    assertModelCachePresent()
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    await routeAsrNetwork(page, PREVIEW_BASE, counters)
    await boot(page)

    // Media-only project through the real picker — transcript starts empty.
    await expect(page.getByTestId('drop-zone')).toBeVisible({ timeout: 10_000 })
    await page.getByTestId('media-intake-button').setInputFiles([MP4])
    await page.getByTestId('tab-media').click()
    await expect(page.getByTestId('media-asset-card'), 'precondition: the media-only project owns its asset card').toBeVisible({ timeout: 60_000 })
    await page.getByTestId('tab-subtitles').click()
    await expect(page.getByTestId('transcript-row')).toHaveCount(0)

    // Real transcription: popover → whisper-tiny → Start (confirm the >100 MB
    // download gate if it appears).
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })
    await page.locator('[data-testid=transcribe-model-option][data-model-id*="whisper-tiny"]').click()
    await page.getByTestId('transcribe-start-button').click()
    const confirm = page.getByTestId('model-download-confirm-button')
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (await confirm.isVisible({ timeout: 3_000 }).catch(() => false)) await confirm.click()
      else break
    }

    // Non-vacuity: blocks must STREAM in (progress-frontier commits) —
    // 0-row sessions mean ASR never ran, and this leg would be vacuous.
    await expect
      .poll(() => rowEls(page), { timeout: 240_000, message: 'no ASR rows streamed before the crash — the model never ran (flaky infra, not CC-113.5)' })
      .toBeGreaterThanOrEqual(ROWS_BEFORE_CRASH_FLOOR)
    const rowsAtCrash = await rowEls(page)
    expect(rowsAtCrash).toBeGreaterThanOrEqual(ROWS_BEFORE_CRASH_FLOOR)

    // The user-crash: reload while the job is still running.
    await page.reload()
    await expect(page.getByTestId('workbench-shell')).toBeVisible({ timeout: 20_000 })

    // Reopen the crashed project (boot auto-restore when it exists, else the
    // Projects-list Open route — pure UI, no bridges).
    if ((await projectName(page)) === '') {
      const firstOpen = page.locator('[data-testid^=project-open-]').first()
      await expect(firstOpen, '#70: after the mid-run reload not even the project row is reachable').toBeVisible({ timeout: 20_000 })
      await firstOpen.click()
      await expect.poll(() => projectName(page), { timeout: 20_000, message: '#70: reopen never activated the crashed project' }).not.toBe('')
    }

    // Every committed block must have survived: rows_after ≥ rows_at_crash.
    await expect
      .poll(() => rowEls(page), { timeout: 20_000, message: `#70: ${String(rowsAtCrash)} blocks were committed (user-visible) before the mid-run reload — none of them survived` })
      .toBeGreaterThanOrEqual(rowsAtCrash)

    // Coded interrupted status — a count-bearing banner, never transcript
    // text — plus a resume/restart affordance.
    const banner = page.getByTestId('interrupted-transcription')
    await expect(banner, '#70: the reopened session silently claims a normal state — no coded interrupted-transcription status').toBeVisible({ timeout: 15_000 })
    await expect(banner).toContainText(/interrupted/i)
    await expect(banner).toContainText(/\d+/)
    await expect
      .poll(async () => page.getByRole('button', { name: /resume|restart|re-run|retry|try again|transcribe again/i }).count(), { timeout: 15_000, message: '#70: no resume/restart affordance for the interrupted job' })
      .toBeGreaterThanOrEqual(1)

    // Network policy held: real model traffic served, nothing external.
    expect(counters.modelHost, 'whisper-tiny must have been served (real ASR)').toBeGreaterThan(0)
    expect(counters.blocked, 'no runtime request may leave the preview origin').toEqual([])
  })
})
