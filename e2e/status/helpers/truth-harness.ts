// Shared L5 glue for the unit-114 status-truth specs (CC-114.1/.2). Doctrine:
// production preview (4310), REAL whisper-tiny through the sanctioned
// routeAsrNetwork policy (bytes from the LOCAL model cache; zero external
// origins), real picker intake, real TranscribePopover, real jobs slice →
// real asr.worker. Fresh context per test (Playwright default) = fresh
// profile per L5 leg. SECURITY-03: everything collected is codes/numbers/
// labels — the status bar and live regions are asserted by PATTERN, and the
// canary marker must never appear in any sampled text.
import { expect, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../../tests/helpers/repo'

export const MP4 = join(REPO_ROOT, 'fixtures', 'speech-2min.mp4')
export const TINY_ID = 'whisper-tiny_timestamped@51724429'

export function assertFixture(): void {
  if (!existsSync(MP4)) throw new Error(`${MP4} missing — run \`pnpm fixtures\` (setup step, never during a test)`)
}

export async function boot(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.getByTestId('workbench-shell'), 'the production shell booted').toBeVisible({ timeout: 20_000 })
}

/** Real picker intake: media-only project (empty transcript). */
export async function intakeMedia(page: Page): Promise<void> {
  await expect(page.getByTestId('drop-zone'), 'first-run screen before intake').toBeVisible({ timeout: 10_000 })
  await page.getByTestId('media-intake-button').setInputFiles({ name: 'speech-2min.mp4', mimeType: 'video/mp4', buffer: readFileSync(MP4) })
  await page.getByTestId('tab-media').click()
  await expect(page.getByTestId('media-asset-card'), 'precondition: the media-only project owns its asset card').toBeVisible({ timeout: 60_000 })
  await page.getByTestId('tab-subtitles').click()
  await expect(page.getByTestId('transcript-row')).toHaveCount(0)
}

/** Open the popover, pick whisper-tiny and press Start. Returns immediately
 *  after the Start click so the caller can arm the sampler BEFORE the
 *  download confirmation (the #60 `Idle · transcribing` window is between
 *  Start and confirm). */
export async function startTinyJob(page: Page): Promise<void> {
  await page.getByTestId('transcribe-button').click()
  await expect(page.getByTestId('transcribe-popover'), 'the Transcribe popover opened').toBeVisible({ timeout: 10_000 })
  await page.locator(`[data-testid=transcribe-model-option][data-model-id="${TINY_ID}"]`).click()
  await page.getByTestId('transcribe-start-button').click()
}

/** Accept the > 100 MB confirm gate if (as for the 125 MB tiny row) it
 *  appears. Safe to call repeatedly while a job runs. */
export async function dismissConfirmGate(page: Page): Promise<void> {
  const confirm = page.getByTestId('model-download-confirm-button')
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (await confirm.isVisible({ timeout: 3_000 }).catch(() => false)) await confirm.click()
    else break
  }
}

export interface StatusSample {
  /** ms since the sampler armed. */
  t: number
  status: string
  /** status-bar text with the nested save-state span removed (the save
   *  indicator flaps INSIDE the footer — #60 — and is judged separately by
   *  CC-114.2; phase/%/cache assertions read this). */
  core: string
  save: string
  /** aria-valuenow of the first page progressbar outside the offline panel, or null. */
  ariaNow: number | null
  rows: number
}

export interface SaveChange {
  t: number
  text: string
}

export interface JobSamples {
  samples: StatusSample[]
  saveChanges: SaveChange[]
  rows: number
  elapsedMs: number
  ended: boolean
}

/**
 * Arms an in-page sampler (~intervalMs polls of the status bar / save
 * indicator / progressbar / row count, plus a MutationObserver on the save
 * live region so NO announced transition is missed between polls) and
 * resolves once the job has ENDED — operationally: ≥ rowFloor rows streamed
 * and both the row count and the status text have been unchanged for
 * settleMs (the job's own terminal state is what the assertions judge, so
 * the sampler must never invent one). Resolves with `ended: false` at the
 * overall timeout so a hung job surfaces as an honest prereq failure.
 */
export async function sampleJob(page: Page, opts: { intervalMs?: number; rowFloor?: number; settleMs?: number; overallTimeoutMs?: number } = {}): Promise<JobSamples> {
  return page.evaluate(
    (options: { intervalMs: number; rowFloor: number; settleMs: number; overallTimeoutMs: number }) =>
      new Promise<JobSamples>((resolve) => {
        const t0 = Date.now()
        const interval = options.intervalMs
        const rowFloor = options.rowFloor
        const settleMs = options.settleMs
        const overall = options.overallTimeoutMs
        const samples: StatusSample[] = []
        const saveChanges: SaveChange[] = []
        const statusEl = () => document.querySelector('[data-testid=status-bar]')
        const saveEl = () => document.querySelector('[data-testid=save-state]')
        // Text at arm time — the diff baseline. (Computing the baseline
        // lazily from the LIVE element would compare a mutation against the
        // ALREADY-mutated text and record nothing — measured.)
        const initialSaveText = saveEl()?.textContent ?? ''
        // Status text WITHOUT the nested save-state span — the save
        // indicator flaps inside the footer (#60) and must not hold the
        // job-settle detection hostage.
        const statusCore = (): string => {
          const el = statusEl()
          const sv = saveEl()
          const full = el?.textContent ?? ''
          const save = sv !== null && el !== null && el.contains(sv) ? (sv.textContent ?? '') : ''
          return save === '' ? full : full.replace(save, '')
        }
        const rowCount = () => document.querySelectorAll('[data-testid=transcript-row]').length
        const lastSaveText = (): string => (saveChanges.length > 0 ? saveChanges[saveChanges.length - 1]!.text : initialSaveText)
        const observer = new MutationObserver(() => {
          const text = saveEl()?.textContent ?? ''
          if (text !== lastSaveText()) saveChanges.push({ t: Date.now() - t0, text })
        })
        const attach = (): void => {
          const el = saveEl()
          if (el !== null) observer.observe(el, { childList: true, subtree: true, characterData: true })
          else globalThis.setTimeout(attach, 100)
        }
        attach()
        const tick = (): void => {
          const status = statusEl()?.textContent ?? ''
          const core = statusCore()
          const bar = Array.from(document.querySelectorAll('[role=progressbar]')).find((element) => element.closest('[data-testid=offline-cache-panel]') === null) ?? null
          const raw = bar?.getAttribute('aria-valuenow')
          samples.push({ t: Date.now() - t0, status, save: saveEl()?.textContent ?? '', core, ariaNow: raw === null || raw === undefined ? null : Number(raw), rows: rowCount() })
        }
        tick()
        const timer = globalThis.setInterval(tick, interval)
        const watchdog = globalThis.setInterval(() => {
          const now = Date.now() - t0
          // Operational end: rows (which only ever INCREASE during a
          // transcribe) have been quiescent at/above the floor. A status-core
          // quiescence accelerates it; otherwise a long row-stall (post-done
          // warming keeps the core moving legitimately) ends the watch.
          const rowsNow = rowCount()
          let lastRowChangeAt = 0
          let lastCoreChangeAt = 0
          for (let i = 1; i < samples.length; i += 1) {
            if (samples[i]!.rows !== samples[i - 1]!.rows) lastRowChangeAt = samples[i]!.t
            if (samples[i]!.core !== samples[i - 1]!.core) lastCoreChangeAt = samples[i]!.t
          }
          const rowsQuiescent = rowsNow >= rowFloor && now - lastRowChangeAt >= settleMs
          const coreQuiescent = now - lastCoreChangeAt >= Math.min(6_000, settleMs)
          const longRowStall = rowsNow >= rowFloor && now - lastRowChangeAt >= 45_000
          if (rowsQuiescent && (coreQuiescent || longRowStall)) {
            globalThis.clearInterval(timer)
            globalThis.clearInterval(watchdog)
            observer.disconnect()
            resolve({ samples, saveChanges, rows: rowsNow, elapsedMs: now, ended: true })
          } else if (now > overall) {
            globalThis.clearInterval(timer)
            globalThis.clearInterval(watchdog)
            observer.disconnect()
            resolve({ samples, saveChanges, rows: rowsNow, elapsedMs: now, ended: false })
          }
        }, 500)
      }),
    {
      intervalMs: opts.intervalMs ?? 300,
      rowFloor: opts.rowFloor ?? 5,
      settleMs: opts.settleMs ?? 10_000,
      overallTimeoutMs: opts.overallTimeoutMs ?? 260_000,
    },
  )
}

/** Parse the percent + the set of spec phase labels present in one status
 *  sample (labels per unit-114 FR-114.1, lowercase; the cache-segment copy
 *  never contains a full label token). */
export function parseStatusText(text: string): { percent: number | null; phases: string[] } {
  const lower = text.toLowerCase()
  const match = /(\d+(?:\.\d+)?)\s*%/u.exec(lower)
  const phases = (['completed', 'failed', 'downloading', 'warming', 'transcribing', 'aligning', 'idle'] as const).filter((phase) => lower.includes(phase))
  return { percent: match === null ? null : Number(match[1]), phases: [...phases] }
}
