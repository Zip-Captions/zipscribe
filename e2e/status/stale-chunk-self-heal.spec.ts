// CC-114.4 (L5, chromium, production build): the stale-chunk self-heal path
// (#50-C: "stale service worker after mid-session rebuilds serves a 0.0 kB
// asr.worker-*.js chunk → Start does nothing, silently … owner hit exactly
// this"; FR-114.5: chunk-load failure / SW version mismatch must present an
// `unregister + reload` prompt, USER-CONFIRMED — never a surprise reload —
// and the reload must land a working app).
//
// Harness (sanctioned, scoped, fresh profile): one lazy app chunk
// (`ExportDialog-*.js`, dynamically imported by src/ui/shell/Workbench.tsx
// on the first Export click) is answered 500 ONCE. Today the dynamic import
// rejects into a void (no catch, no user feedback — the #50 "zero user
// feedback" family). The self-heal hooks to build on already exist in the
// PWA layer (src/ui/pwa/register.ts Workbox registration + useSwUpdate's
// waiting/controlling flow + UpdateToast's unregister+reload pattern).
//
// No-surprise-reload proof: a page-global flag set via page.evaluate (NOT an
// init script) must still be present when the prompt appears and after an
// extra dwell — any auto-reload would have cleared it. The confirm click then
// must produce the reload (flag gone) and a WORKING shell.
import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../tests/helpers/repo'
import { attachSecurityGuards, CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { assertFixture, boot } from './helpers/truth-harness'

const MP4 = join(REPO_ROOT, 'fixtures', 'speech-2min.mp4')
const SRT = join(REPO_ROOT, 'fixtures', 'captions', 'en-clean-ref.srt')

test.describe('CC-114.4 (L5): stale chunk (one failing lazy chunk) → user-confirmed unregister+reload prompt → working reload', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-114.4: one intercepted chunk failure surfaces a confirm-reload prompt, never reloads by itself, and the confirmed reload lands working', async ({ page, context }) => {
    test.setTimeout(120_000)
    assertFixture()
    const audit = attachSecurityGuards(context, page)

    let blocked = 0
    await page.route('**/ExportDialog-*.js', (route) => {
      blocked += 1
      if (blocked === 1) void route.fulfill({ status: 500, contentType: 'text/plain', body: 'blocked by unit-114 stale-chunk harness' })
      else void route.fallback()
    })

    await boot(page)
    // Media + caption in one chooser (unit-112 click path) → rows exist → the
    // Export affordance is enabled (it is gated on project.hasBlocks()).
    await expect(page.getByTestId('drop-zone'), 'first-run screen before intake').toBeVisible({ timeout: 10_000 })
    await page.getByTestId('media-intake-button').setInputFiles([
      { name: 'speech-2min.mp4', mimeType: 'video/mp4', buffer: readFileSync(MP4) },
      { name: 'en-clean-ref.srt', mimeType: 'application/x-subrip', buffer: readFileSync(SRT) },
    ])
    await expect(page.getByTestId('transcript-row').first(), 'precondition: the caption import produced rows (Export affordance enabled)').toBeVisible({ timeout: 60_000 })

    // Page-global sentinel set via evaluate (re-runs of init scripts would
    // survive a reload — this one does NOT: its disappearance IS the reload
    // witness, and its persistence is the no-surprise-reload witness).
    await page.evaluate(() => {
      ;(globalThis as unknown as Record<string, unknown>).__zipPreConfirm = true
    })

    await page.getByTestId('export-button').click()

    // ── Prerequisite: the harness really served the poisoned chunk ──
    expect(blocked, 'the lazy ExportDialog chunk was requested and intercepted once (harness proof)').toBeGreaterThanOrEqual(1)

    // ── The self-heal prompt (unregister + reload, user-confirmed) ──
    // Pinned by shape, not copy: a prompt carrying a Reload-class button
    // (the FR-204.4 UpdateToast pattern is the sanctioned surface to reuse).
    const prompt = page.locator('[role=alertdialog], [role=alert], [role=dialog]').filter({ has: page.getByRole('button', { name: /reload/iu }) }).first()
    await expect(prompt, '#50-C / FR-114.5: a failed chunk load left the app a silent half-loaded zombie — no unregister+reload prompt appeared').toBeVisible({ timeout: 15_000 })

    // ── No surprise auto-reload: still the same page instance ──
    const survivedPrompt = await page.evaluate(() => (globalThis as unknown as Record<string, unknown>).__zipPreConfirm === true)
    expect(survivedPrompt, 'the app reloaded WITHOUT user confirmation when the chunk failed (surprise reload)').toBe(true)
    await page.waitForTimeout(2_000)
    const survivedDwell = await page.evaluate(() => (globalThis as unknown as Record<string, unknown>).__zipPreConfirm === true)
    expect(survivedDwell, 'the app auto-reloaded shortly after the chunk failure — the reload must be user-confirmed').toBe(true)

    // ── unit-117 (#64): the retry-rendered Export dialog is now a native
    // modal (<dialog>.showModal()) — the top layer occludes the prompt, so
    // the real user closes it (native Esc, no component keybinding) before
    // confirming recovery. Additive step; the prompt must survive it. ──
    const exportDialog = page.getByTestId('export-dialog')
    if (await exportDialog.isVisible().catch(() => false)) {
      await page.keyboard.press('Escape')
      await expect(exportDialog, 'native Esc closes the export modal').toHaveCount(0)
      await expect(prompt, 'closing the export modal left the self-heal prompt in place').toBeVisible()
    }

    // ── Confirm: the prompt's reload action performs the recovery ──
    await prompt.getByRole('button', { name: /reload/iu }).first().click()
    await page.waitForFunction(() => (globalThis as unknown as Record<string, unknown>).__zipPreConfirm === undefined, undefined, { timeout: 30_000 })

    // ── The reload lands a WORKING app (not a half-loaded zombie) ──
    await expect(page.getByTestId('workbench-shell'), 'the confirmed reload did not land a working shell').toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('transcribe-button'), 'the reloaded shell offers the real affordances').toBeVisible({ timeout: 20_000 })
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover'), 'the reloaded app is interactive (popover opens)').toBeVisible({ timeout: 10_000 })

    expect(audit.external, 'no non-allowlisted host was touched').toEqual([])
  })
})
