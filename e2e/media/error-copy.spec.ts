// unit-119 (#65 + 2026-12-06 QA residuals 1/2) — L5 (chromium, production
// preview build via playwright.config webServer on 4310): the REAL media
// worker, the REAL toast/export surfaces, the REAL mediabunny metadata. The
// L2/L1 legs (tests/unit/workbench/error-copy-toast.test.tsx,
// tests/unit/workbench/audio-card-fallback.test.tsx,
// tests/unit/export/export-version-line.test.tsx,
// src/engine/audio/decode-probe-metadata.test.ts,
// src/engine/audio/adapters/{mediabunny,ffmpeg}-probe-metadata.test.ts) pin
// the copy/metadata contract against faked seams; THIS spec proves the same
// contract end-to-end on the shipped pipeline — the actual worker's probe
// rejection, the actual container's audio metadata, the actual export footer.
//
// Boot/drop/console doctrine is COPIED (never edited) from the frozen
// e2e/media/intake-picker.spec.ts: `/?ziptest=1` boot gate on
// __zipPersistenceBridge + __zipWorkbenchBridge, DataTransfer drop, and
// absence-of-content console asserts. Fixtures cross from fixtures/ on the
// Node side as setInputFiles payloads / base64 drops — never fetched at test
// time (no network). SECURITY-03: assertions carry codes/numbers/testids
// only — fixture NAMES and content strings must never reach the toast DOM or
// the console.
//
// RED-before at 6561c1d:
//   • CC-119.1 / CC-119.7 — the job-error toast effect is NETWORK-scoped
//     (Workbench.tsx:1048-1057); a probe-side rejection (not-audio.mp3) codes
//     the frozen status bar (jobs.ts:872-889 records job:error with no running
//     job) but raises NO toast → total silence.
//   • CC-119.2 — regression guard (green-by-design): garbage.txt (.txt →
//     UNSUPPORTED_TYPE, the frozen intake-picker precedent) still announces
//     with its existing human copy; the builder must not break it.
//   • CC-119.4 — the export footer renders `snapshot v<epoch ms>` (a version
//     NUMBER), not a human-readable stamp.
//   • CC-119.5 — the probe omits sampleRate/channels (mediabunny.ts:121-132),
//     so the m4a card shows the bare "—" fallback instead of the container's
//     real numbers.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../tests/helpers/repo'
import { EXPORT_BLOCKS, TAXI_ASSET, openExportProject } from '../export/helpers/export-harness'

test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

interface PersistenceBridge {
  listProjects(): Promise<Array<{ id: string; name: string; updatedAt: number }>>
}

interface DropFile {
  name: string
  type: string
  base64: string
}

async function boot(page: Page): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => {
    const w = window as unknown as { __zipPersistenceBridge?: unknown; __zipWorkbenchBridge?: unknown }
    return w.__zipPersistenceBridge !== undefined && w.__zipWorkbenchBridge !== undefined
  }, undefined, { timeout: 30_000 })
}

function fixtureBuffer(rel: string): Buffer {
  return readFileSync(join(REPO_ROOT, 'fixtures', rel))
}

async function listProjects(page: Page): Promise<Array<{ id: string; name: string; updatedAt: number }>> {
  return page.evaluate(() => (window as unknown as { __zipPersistenceBridge: PersistenceBridge }).__zipPersistenceBridge.listProjects())
}

/** Drop-path entry, byte-identical to the frozen intake-picker doctrine. */
async function dropOnto(page: Page, selector: string, files: DropFile[]): Promise<void> {
  await page.evaluate(([sel, payload]) => {
    const zone = document.querySelector(sel)
    if (!zone) throw new Error(`${sel} missing — cannot drop`)
    const dataTransfer = new DataTransfer()
    for (const file of payload) {
      const binary = Uint8Array.from(atob(file.base64), (character) => character.charCodeAt(0))
      dataTransfer.items.add(new File([binary], file.name, { type: file.type }))
    }
    zone.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }))
    zone.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  }, [selector, files] as [string, DropFile[]])
}

/** A raw engine code dump must never be the human primary (FR-119.1). */
const RAW_CODE = /\b[A-Z_]{5,}\b/u

test.describe('CC-119.1 + CC-119.7: a probe-side rejection is announced worded + coded, console stays name-free (chromium)', () => {
  test('CC-119.1: dropping not-audio.mp3 raises a worded toast; CC-119.7: the status bar keeps its code and the console never sees the file name', async ({ page }) => {
    test.setTimeout(240_000)
    const consoleLines: string[] = []
    const errors: string[] = []
    page.on('console', (message) => consoleLines.push(`${message.type()}: ${message.text()}`))
    page.on('pageerror', (error) => errors.push(`${error.name}: ${error.message}`))
    await boot(page)
    await expect(page.getByTestId('drop-zone'), 'first-run screen').toBeVisible({ timeout: 10_000 })
    await dropOnto(page, '[data-testid=drop-zone]', [
      { name: 'not-audio.mp3', type: 'audio/mpeg', base64: fixtureBuffer('audio/not-audio.mp3').toString('base64') },
    ])
    // GREEN anchor (true at 6561c1d): the REAL worker's probe rejection reaches
    // the frozen status-bar surface (jobs.ts records job:error with no running
    // job — SM.5). Settle on its PRESENCE before reading the signature, the
    // intake-picker settle doctrine.
    await expect(page.getByTestId('job-error'), 'the real worker codes the probe rejection in the status bar').toBeVisible({ timeout: 120_000 })
    // CC-119.1 RED core: the never-silent worded toast (absent at 6561c1d —
    // the job-error toast effect is NETWORK-scoped, so this times out today).
    await expect(page.getByTestId('toast'), 'a probe-side rejection must raise a toast — never silent').toBeVisible({ timeout: 20_000 })
    const primary = ((await page.getByTestId('toast-primary').first().textContent()) ?? '').trim()
    const detail = (await page.getByTestId('toast-detail').first().textContent()) ?? ''
    expect(primary, 'the toast primary is human copy, never a raw code dump').not.toMatch(RAW_CODE)
    expect(primary, 'a real human sentence, not a bare token').not.toBe('')
    expect(detail, 'the frozen CODE rides the secondary detail line').toMatch(/[A-Z_]{3,}/)
    expect(await listProjects(page), 'a probe-rejected file creates no project').toHaveLength(0)
    // CC-119.7: the status-bar code surface is unchanged, and the console never
    // sees the fixture NAME or any content (SECURITY-03 — absence asserted
    // after the outcome is present, the frozen hygiene doctrine).
    const jobError = ((await page.getByTestId('job-error').first().textContent()) ?? '').trim()
    expect(jobError, 'CC-119.7: the status-bar code surface is unchanged').toMatch(/[A-Z_]{3,}/)
    const joined = consoleLines.join('\n')
    expect(joined, 'CC-119.7 / SECURITY-03: the file NAME never reaches the console').not.toContain('not-audio')
    expect(errors, 'no uncaught errors escape the journey').toEqual([])
  })
})

test.describe('CC-119.2: existing rejection copy is untouched (regression guard, chromium)', () => {
  test('CC-119.2: dropping garbage.txt still announces UNSUPPORTED_TYPE with a worded primary — the builder does not break the frozen intake path', async ({ page }) => {
    test.setTimeout(120_000)
    await boot(page)
    await expect(page.getByTestId('drop-zone'), 'first-run screen').toBeVisible({ timeout: 10_000 })
    await dropOnto(page, '[data-testid=drop-zone]', [
      { name: 'garbage.txt', type: 'text/plain', base64: fixtureBuffer('captions/garbage.txt').toString('base64') },
    ])
    await expect(page.getByTestId('toast'), 'the intake rejection is announced').toBeVisible({ timeout: 40_000 })
    const primary = ((await page.getByTestId('toast-primary').first().textContent()) ?? '').trim()
    const detail = (await page.getByTestId('toast-detail').first().textContent()) ?? ''
    expect(detail, 'the code is the frozen UNSUPPORTED_TYPE (intake-picker .txt precedent)').toContain('UNSUPPORTED_TYPE')
    expect(primary, 'the existing human copy survives — it never renders a raw code').not.toMatch(RAW_CODE)
  })
})

test.describe('CC-119.4: the export footer carries a human version stamp, not a version number (chromium)', () => {
  test('CC-119.4: the export dialog footer shows a human-readable snapshot stamp — never `snapshot v<digits>`', async ({ page }) => {
    test.setTimeout(120_000)
    await openExportProject(page, {
      asset: TAXI_ASSET,
      src: '/fixtures/taxi-en-accented-1.mp4',
      blocks: EXPORT_BLOCKS,
      mediaBytes: { path: '/fixtures/taxi-en-accented-1.mp4', type: 'video/mp4' },
    })
    await page.getByTestId('export-button').click()
    await expect(page.getByTestId('export-dialog'), 'the export dialog opens').toBeVisible({ timeout: 20_000 })
    const footer = ((await page.getByTestId('snapshot-version').first().textContent()) ?? '').trim()
    expect(footer, 'the footer is a human stamp, not a version number').not.toMatch(/snapshot\s*v\s*\d+/i)
    expect(footer, 'the footer still names the snapshot').toMatch(/snapshot/i)
  })
})

test.describe("CC-119.5: the media card shows the container's real audio metadata (chromium)", () => {
  test("CC-119.5: importing speech-2min.m4a renders numeric sample rate + channels — never the bare em-dash fallback", async ({ page }) => {
    test.setTimeout(240_000)
    await boot(page)
    await expect(page.getByTestId('drop-zone'), 'first-run screen').toBeVisible({ timeout: 10_000 })
    await page.getByTestId('media-intake-button').setInputFiles({
      name: 'speech-2min.m4a',
      mimeType: 'audio/mp4',
      buffer: fixtureBuffer('audio/speech-2min.m4a'),
    })
    await expect(page.getByTestId('drop-zone'), 'the m4a probes and opens a project').toBeHidden({ timeout: 120_000 })
    await page.getByTestId('tab-media').click()
    const card = page.getByTestId('media-asset-card')
    await expect(card, 'the asset card renders from the probe').toBeVisible({ timeout: 20_000 })
    const sampleRate = ((await card.locator('dt:text-is("Sample rate") + dd').first().textContent()) ?? '').trim()
    const channels = ((await card.locator('dt:text-is("Channels") + dd').first().textContent()) ?? '').trim()
    // Measurements for the builder's benefit — numbers only (SECURITY-03).
    console.log(`CC-119.5 measured — sampleRate: ${sampleRate} | channels: ${channels}`)
    expect(sampleRate, "the container's real sample rate renders as a number + Hz").toMatch(/^\d[\d ,.]*\s*Hz$/)
    expect(channels, "the container's real channel count renders as a number").toMatch(/^\d+$/)
  })
})