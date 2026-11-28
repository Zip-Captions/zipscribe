// CC-113.1 + CC-113.2 (L5, chromium, unit-113): the reload/reopen completeness
// legs on the PRODUCTION build (`/`, no `?ziptest=1` — the persistence bridge
// is deliberately absent so nothing but user-visible DOM is touched).
//
// CC-113.1 (issue #58 cluster, US-2.4.1): after importing media + captions and
// editing/selecting/scrolling, `page.reload()` must bring the SAME project
// back with its rows, the edit, the selection, the playhead and the scroll
// position — WITHOUT visiting the Projects list (FR-113.1: boot restores the
// last-open project; no last-open id is persisted in HEAD, so this leg is the
// intended RED — rows 0, header empty).
//
// CC-113.2 (issue #57): after reload + reopen, the stage must NEVER land
// silently blank: the user gets either their own media (video element with
// A's duration/size floors + transport) or a wired relink affordance.
// Characterization at HEAD for the branch documentation: real intake never
// calls `cacheMediaBlob`/`storeMediaHandle` outside the bridge/relink paths
// (src/state/services/persistence.ts; only src/app/context.ts setSourceBlob
// and the relink replace path populate them), so post-reload `getMediaBlob`
// is null AND `relinkAfterOpen` maps to 'no-handle' → App sets relink state
// only for 'mismatch' → neither branch exists → blank stage with no prompt.
// The OWN-MEDIA branch is reachable today only when a blob/handle row exists
// (e.g. a project whose media was cached through the silent relink path), and
// the PROMPT branch only on a true fingerprint 'mismatch' — HEAD's plain
// reload+reopen yields NEITHER (the #57 defect this leg pins).
//
// Non-negotiable floor (spec RISK note): media + rows + selection are asserted
// unconditionally; playhead/scroll are the documented lower floor — both are
// observable here (transport renders in production, transcript-root is the
// virtualizer scroller), so they are asserted too rather than skipped.
//
// SECURITY-03: assertions carry counts, timecodes, attributes and codes only —
// never transcript text; the edit types a neutral marker and the flag is read
// from `data-timing` (imported words are 'estimated'; a text edit re-spans
// words, flipping edited words to 'asr' — src/engine/model.ts word.timing).
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../tests/helpers/repo'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit'

const MP4 = join(REPO_ROOT, 'fixtures', 'speech-2min.mp4')
const SRT = join(REPO_ROOT, 'fixtures', 'captions', 'en-clean-ref.srt')
/** Measured (docs/ux-review-evidence/2026-11-27/J-07): 12 SRT cues → 12 rows. */
const EXPECTED_ROWS = 12

function assertFixtures(): void {
  for (const path of [MP4, SRT]) {
    if (!existsSync(path)) throw new Error(`${path} missing — run \`pnpm fixtures\` (setup step, never during a test)`)
  }
}

async function boot(page: Page): Promise<void> {
  await page.goto('/')
  await expect(page.getByTestId('workbench-shell')).toBeVisible({ timeout: 20_000 })
}

async function projectName(page: Page): Promise<string> {
  return (await page.getByTestId('project-name').inputValue()).trim()
}

/** Real picker path (unit-109 pinned): setInputFiles drives the app's own
 *  hidden input → onChange → runIntakeFromPicker — the production intake. */
async function createProjectViaPicker(page: Page): Promise<string> {
  await expect(page.getByTestId('drop-zone')).toBeVisible({ timeout: 10_000 })
  await page.getByTestId('media-intake-button').setInputFiles([MP4, SRT])
  await expect(page.getByTestId('transcript-row')).toHaveCount(EXPECTED_ROWS, { timeout: 60_000 })
  const name = await projectName(page)
  expect(name).not.toBe('')
  return name
}

async function awaitSaved(page: Page): Promise<void> {
  await expect
    .poll(() => page.getByTestId('save-state').innerText(), { timeout: 30_000, message: 'autosave never reached "saved" (precondition: the pre-reload state was persisted)' })
    .toBe('saved')
}

/** Tenths-format timecode 'MM:SS.T' (or 'H:MM:SS.T') → seconds. */
function parseTimecode(text: string): number {
  const match = /^(?:(\d+):)?(\d{2}):(\d{2})\.(\d)$/.exec(text.trim()) ?? null
  if (match === null) throw new Error(`unexpected timecode shape: ${JSON.stringify(text)}`)
  const [, h = '0', m, s, t] = match as unknown as [string, string | undefined, string, string, string]
  return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(t) / 10
}

/**
 * Edit the first row through the production editor (dblclick word →
 * BlockEditor → replace all → type → Enter) and prove the pre-state flag:
 * imported rows carry only `data-timing=estimated` words; a committed text
 * edit re-spans the block, so an edited row gains `data-timing=asr` words
 * (the word-level provenance flag — no transcript strings are asserted).
 */
async function editFirstRow(page: Page): Promise<void> {
  const row = page.getByTestId('transcript-row').nth(0)
  await expect(row.locator('[data-testid=transcript-word][data-timing=estimated]').first()).toBeVisible({ timeout: 10_000 })
  expect(await row.locator('[data-testid=transcript-word][data-timing=asr]').count(), 'precondition: imported rows must carry only estimated timings before the edit').toBe(0)
  await row.locator('[data-testid=transcript-word]').first().dblclick()
  const editor = page.locator('[data-testid=transcript-row] [contenteditable=true], [data-testid=transcript-row] textarea').first()
  await expect(editor).toBeVisible({ timeout: 5_000 })
  await editor.click({ clickCount: 3 })
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.type('reedited-phrase-marker-xyz')
  await page.keyboard.press('Enter')
  await expect(row.locator('[data-testid=transcript-word][data-timing=asr]').first()).toBeVisible({ timeout: 10_000 })
}

/** Select row 6 and seek via its timecode (the pinned row-6 contract: the
 *  timecode click sets the selection AND moves the playhead). Returns the
 *  observed playhead readout for the post-reload comparison. */
async function selectAndSeekRow6(page: Page): Promise<string> {
  const row = page.getByTestId('transcript-row').nth(5)
  const timecode = row.getByTestId('transcript-row-timecode')
  await expect(timecode).toBeVisible()
  await timecode.click()
  await expect(row).toHaveClass(/ts-row-selected/, { timeout: 5_000 })
  const playhead = (await page.getByTestId('transport-time-current').innerText()).trim()
  expect(playhead).toMatch(/^(?:\d+:)?\d{2}:\d{2}\.\d$/)
  return playhead
}

async function scrollTranscript(page: Page): Promise<void> {
  const root = page.getByTestId('transcript-root')
  await root.evaluate((el) => {
    el.scrollTop = 60
  })
  await expect
    .poll(() => root.evaluate((el) => el.scrollTop), { timeout: 5_000, message: 'precondition: transcript never held scroll > 0' })
    .toBeGreaterThan(0)
}

async function scrollTop(page: Page): Promise<number> {
  return page.getByTestId('transcript-root').evaluate((el) => el.scrollTop)
}

/**
 * Land on the opened project by whichever LEGITIMATE route exists: boot
 * auto-restore (CC-113.1, absent in HEAD) or the Projects-list Open button
 * (the #57 user route). Never fabricates state — pure UI only.
 */
async function reachOpenedProject(page: Page, name: string): Promise<'auto-restore' | 'projects-list'> {
  const settle = 4_000
  const deadline = Date.now() + settle
  while (Date.now() < deadline && (await projectName(page)) === '') await page.waitForTimeout(100)
  if ((await projectName(page)) !== '') return 'auto-restore'
  const firstOpen = page.locator('[data-testid^=project-open-]').first()
  await expect(firstOpen, 'neither boot auto-restore nor a Projects-list Open affordance exists').toBeVisible({ timeout: 20_000 })
  await firstOpen.click()
  await expect.poll(() => projectName(page), { timeout: 20_000, message: `reopen never restored the project name (expected the captured name)` }).toBe(name)
  return 'projects-list'
}

test.describe('CC-113.1/CC-113.2 (L5, unit-113): reload restores the opened project', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-113.1: reload restores name, 12 rows, the edit flag, selection, playhead and scroll without visiting the Projects list', async ({ page }) => {
    assertFixtures()
    await boot(page)
    const name = await createProjectViaPicker(page)
    await editFirstRow(page)
    const playhead = await selectAndSeekRow6(page)
    await scrollTranscript(page)
    await awaitSaved(page)

    await page.reload()
    await expect(page.getByTestId('workbench-shell')).toBeVisible({ timeout: 20_000 })

    // No Projects-list visit happened (nothing was clicked post-reload): the
    // project must come back on its own — CC-113.1.
    await expect.poll(() => projectName(page), { timeout: 15_000, message: '#58 cluster: reload landed on an empty shell — boot never restores the last-open project' }).toBe(name)
    // Non-negotiable floor: rows, edit provenance, selection.
    await expect(page.getByTestId('transcript-row'), 'restored transcript must hold the same 12 rows').toHaveCount(EXPECTED_ROWS, { timeout: 15_000 })
    await expect(page.getByTestId('transcript-row').nth(0).locator('[data-testid=transcript-word][data-timing=asr]').first(), 'the committed edit must survive reload').toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('transcript-row').nth(5), 'the row-6 selection must survive reload').toHaveClass(/ts-row-selected/, { timeout: 15_000 })
    // Documented lower floor (both observable here → asserted, not skipped).
    await expect(page.getByTestId('transport-time-current'), 'the playhead position must survive reload').toHaveText(playhead, { timeout: 15_000 })
    await expect
      .poll(() => scrollTop(page), { timeout: 15_000, message: 'the transcript scroll position must survive reload' })
      .toBeGreaterThan(0)
  })

  test('CC-113.2: reload + reopen never lands silently blank — own media or a wired relink affordance', async ({ page }) => {
    assertFixtures()
    await boot(page)
    const name = await createProjectViaPicker(page)
    await awaitSaved(page)

    await page.reload()
    await expect(page.getByTestId('workbench-shell')).toBeVisible({ timeout: 20_000 })
    await reachOpenedProject(page, name)

    // Never-silent contract: own media OR a wired prompt — never both absent.
    const videoCount = await page.getByTestId('stage-video').count()
    let promptCount = await page.locator('[data-testid^=relink-]').count()
    if (videoCount === 0 && promptCount === 0) {
      // The relink prompt mounts on either tab panel — give it its chance.
      await page.getByTestId('tab-media').click()
      promptCount = await page.locator('[data-testid^=relink-]').count()
    }
    expect(videoCount + promptCount, '#57: reload+reopen landed with NEITHER the project media NOR any relink affordance — silent blank stage').toBeGreaterThanOrEqual(1)

    if (videoCount >= 1) {
      // Own-media branch: the stage element must show A's asset with floors.
      const stageLocator = page.getByTestId('stage-video').first()
      await expect
        .poll(() => stageLocator.evaluate((el) => (Number.isFinite((el as HTMLVideoElement).duration) ? (el as HTMLVideoElement).duration : -1)), { timeout: 15_000, message: 'stage media element never decoded a real duration' })
        .toBeGreaterThan(0)
      const profile = await stageLocator
        .evaluate((el) => {
          const media = el as HTMLVideoElement
          return { tag: el.tagName, duration: Number.isFinite(media.duration) ? media.duration : -1, videoWidth: media.videoWidth ?? 0, videoHeight: media.videoHeight ?? 0 }
        })
      expect(profile.tag, 'A is a video asset — the stage must not be an audio element wearing video chrome (the #59 bleed shape)').toBe('VIDEO')
      expect(profile.duration, '#59/#57: stage media never decoded a real duration').toBeGreaterThan(100)
      expect(profile.videoWidth, '#59: stage video collapsed to zero width').toBeGreaterThan(0)
      expect(profile.videoHeight, '#59: stage video collapsed to zero height').toBeGreaterThan(0)
      // Cross-check the card: stage duration must match the project's OWN asset card.
      if (await page.getByTestId('media-asset-card').count() === 0) await page.getByTestId('tab-media').click()
      const cardDuration = parseTimecode(await page.locator('[data-testid=media-asset-card] dd').first().innerText())
      expect(Math.abs(profile.duration - cardDuration), 'stage duration must match the project own-asset Duration').toBeLessThanOrEqual(1.5)
      await expect(page.getByTestId('transport-bar')).toBeVisible()
    } else {
      const prompt = page.locator('[data-testid^=relink-]').first()
      await expect(prompt, 'the relink branch must render a visible prompt').toBeVisible({ timeout: 10_000 })
      expect(await prompt.locator('button').count(), 'the relink prompt must carry at least one wired button').toBeGreaterThanOrEqual(1)
    }
  })
})
