// CC-123.3 + CC-123.4 (L5, chromium): the actionable empty states in the
// BUILT app (#49 failure-2/.3, FR-123.4/.5) — the Languages CTA and the
// transcript never-run CTA each open the Transcribe popover with the
// spoken-language select reachable, and a language-stamped project shows the
// DISTINCT lost state (never-run ≠ lost). Driven through the sanctioned
// __zipEditorBridge (ziptest=1) on the production preview (:4310, the
// existing webServer — no new servers, no network). RED until the builder
// ships the CTAs, the two sibling states and the Workbench prop wiring.
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { SIDECAR_ASSET } from '../export/helpers/export-harness'

const RUN_SRC = '/fixtures/audio/speech-2min.m4a'

interface EditorBridge {
  openProjectWithMedia(asset: unknown, srcUrl: string, blocks?: unknown): void
  setProjectLanguage(language: string): void
}

async function boot(page: Page): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => Boolean((window as unknown as { __zipEditorBridge?: unknown }).__zipEditorBridge), undefined, { timeout: 20_000 })
}

/** A media project that was NEVER run: blocks=[] skips both bridge seed
 *  paths (ground-truth seed needs `blocks === undefined`), so the project
 *  stays zero-block + `language: null` (buildProjectFromAsset). */
async function openNeverRunProject(page: Page): Promise<void> {
  await page.evaluate(
    ([asset, src]) => {
      ;(window as unknown as { __zipEditorBridge: EditorBridge }).__zipEditorBridge.openProjectWithMedia(asset, src, [])
    },
    [SIDECAR_ASSET, RUN_SRC] as const,
  )
  await expect(page.getByTestId('transcribe-button')).toBeEnabled({ timeout: 20_000 })
}

test.describe('CC-123.3/CC-123.4: actionable empty states in the built app (chromium)', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')
  test.setTimeout(120_000)

  test('CC-123.3: the Languages empty state offers the CTA — clicking it opens the Transcribe popover with the spoken-language select reachable', async ({ page }) => {
    await boot(page)
    await openNeverRunProject(page)
    await expect(page.getByTestId('languages-open-transcribe'), 'the empty-state CTA renders in the built app').toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('languages-add'), 'the empty branch shows no Add affordance').toHaveCount(0)
    await page.getByTestId('languages-open-transcribe').click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('transcribe-language-select'), 'the spoken-language setting is reachable in the opened popover').toBeVisible()
  })

  test('CC-123.4: the transcript never-run state offers the CTA → popover; a language-stamped project shows the DISTINCT lost state', async ({ page }) => {
    await boot(page)
    await openNeverRunProject(page)
    const noTranscript = page.getByTestId('transcript-no-transcript')
    await expect(noTranscript, 'the never-run state renders').toBeVisible({ timeout: 20_000 })
    await expect(noTranscript, 'the pinned canned copy (FR-123.5)').toContainText('No transcript yet')
    const cta = page.getByTestId('transcript-open-transcribe')
    await expect(cta, 'the actionable CTA renders beside the copy').toBeVisible()
    await cta.click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('transcribe-language-select')).toBeVisible()
    // Close the popover (the frozen header toggle) before stamping the language.
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover')).toBeHidden({ timeout: 5_000 })
    await page.evaluate(() => {
      ;(window as unknown as { __zipEditorBridge: EditorBridge }).__zipEditorBridge.setProjectLanguage('en')
    })
    await expect(page.getByTestId('transcript-lost'), 'the language-stamped state is DISTINCT from the never-run state (#49 failure-3)').toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('transcript-no-transcript'), 'lost replaces the never-run state').toHaveCount(0)
    await expect(page.getByTestId('transcript-open-transcribe'), 'the never-run CTA retires with its state').toHaveCount(0)
    await expect(page.getByTestId('languages-open-transcribe'), 'the Languages CTA retires once a source language exists').toHaveCount(0)
    await expect(page.getByTestId('languages-add'), 'the non-empty Languages branch takes over').toBeVisible()
  })
})