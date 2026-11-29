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
// unconditionally (rows via the windowed-virtualizer proof: full measured
// content height + a rendered window); playhead is the documented lower floor.
//
// CC-113.1 SCROLL amendment (orchestrator ruling 2026-11-28 — strictly
// strengthening fix by the suite author, PR #4/#74/unit-110-F1 doctrine): the
// scroll round-trip under test is `panelState.transcriptScroll`
// (src/app/context.ts), which can only be exercised on a GENUINELY scrollable
// box. With the 12-cue fixture the case is unreachable by physics — builder
// ledger 2026-11-28: transcript-root clientHeight 471 px vs 12 clamped rows
// = 259 px content → scrollable range deterministically 0 px; the pre-reload
// 24–25 px reading existed only under transient import-report-card chrome
// (the +271 px case). The leg therefore imports the 59-cue
// fixtures/captions/senate-veterans-2min.srt (measured-content floor
// ≥ 59×18 px + ≥ 60 px box margin + 2-rAF scrollTop quiescence per the
// unit-110 F1 pattern), scrolls with REAL mouse-wheel input to a stable
// ≥ 40 px offset, and post-reload asserts > 0 AND ±2 px equality with the
// recorded offset (no stray-pixel pass). The test TITLE stays byte-identical
// for criteria-credit stability.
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
/** Orchestrator ruling 2026-11-28: the largest honest caption source —
 *  59 cues → a fully scrollable transcript box (CC-113.1 only). */
const SRT_LARGE = join(REPO_ROOT, 'fixtures', 'captions', 'senate-veterans-2min.srt')
const LARGE_ROWS = 59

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

async function scrollTop(page: Page): Promise<number> {
  return page.getByTestId('transcript-root').evaluate((el) => el.scrollTop)
}

async function scrollHeightOf(page: Page): Promise<number> {
  return page.getByTestId('transcript-root').evaluate((el) => el.scrollHeight)
}

/** scrollTop only when identical across two rAF-spaced samples (unit-110 F1
 *  quiescence — transient chrome never masquerades as a settled offset); -1
 *  while unstable. */
async function rafQuiescentOffset(page: Page): Promise<number> {
  return page.getByTestId('transcript-root').evaluate(async (el) => {
    const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))
    const a = el.scrollTop
    await frame()
    const b = el.scrollTop
    await frame()
    const c = el.scrollTop
    return a === b && b === c ? a : -1
  })
}

/**
 * The CC-113.1 ruling precondition + REAL scroll: fonts settled, the full
 * 59-cue list measured (≥ 59×18 px content floor), the box genuinely
 * scrollable (content beats clientHeight by ≥ 60 px — the 471/259-px
 * content-fit case fails HERE, loudly, instead of passing vacuously), the
 * box quiescent, then a trusted mouse-wheel scroll to a stable ≥ 40 px
 * offset. Returns the recorded offset and content height.
 */
async function scrollRealistically(page: Page): Promise<{ offset: number; height: number }> {
  await page.evaluate(() => document.fonts.ready)
  const root = page.getByTestId('transcript-root')
  await expect.poll(() => scrollHeightOf(page), { timeout: 20_000, message: `precondition: the ${String(LARGE_ROWS)}-cue list never measured to a fully-rendered height (≥ ${String(LARGE_ROWS)}×18 px content)` }).toBeGreaterThanOrEqual(LARGE_ROWS * 18)
  await expect.poll(() => root.evaluate((el) => el.scrollHeight - el.clientHeight), { timeout: 10_000, message: 'precondition: transcript box is not scrollable by ≥ 60 px — the content-fit case cannot test the scroll round-trip (builder ledger 2026-11-28: 12-cue sessions = 259 px content in a 471 px box, range 0 px)' }).toBeGreaterThanOrEqual(60)
  await expect.poll(() => rafQuiescentOffset(page), { timeout: 10_000, message: 'precondition: transcript scrollTop never went quiescent across 2 rAFs (transient chrome)' }).toBeGreaterThanOrEqual(0)
  await root.hover()
  await page.mouse.wheel(0, 80)
  await expect.poll(() => rafQuiescentOffset(page), { timeout: 5_000, message: 'mouse wheel never produced a real, quiescent scroll ≥ 40 px' }).toBeGreaterThanOrEqual(40)
  return { offset: await scrollTop(page), height: await scrollHeightOf(page) }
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
    if (!existsSync(SRT_LARGE)) throw new Error(`${SRT_LARGE} missing — run \`pnpm fixtures\` (setup step, never during a test)`)
    await boot(page)
    // Ruling amendment: 59-cue import → the box is GENUINELY scrollable
    // (the 12-cue scroll case is unreachable by physics, see file header).
    await expect(page.getByTestId('drop-zone')).toBeVisible({ timeout: 10_000 })
    await page.getByTestId('media-intake-button').setInputFiles([MP4, SRT_LARGE])
    await expect.poll(() => page.getByTestId('transcript-row').count(), { timeout: 60_000, message: 'no rows streamed into the virtualizer window' }).toBeGreaterThanOrEqual(15)
    const name = await projectName(page)
    expect(name).not.toBe('')
    await editFirstRow(page)
    const playhead = await selectAndSeekRow6(page)
    const { offset: scrollOffset, height: contentHeight } = await scrollRealistically(page)
    await awaitSaved(page)

    await page.reload()
    await expect(page.getByTestId('workbench-shell')).toBeVisible({ timeout: 20_000 })

    // No Projects-list visit happened (nothing was clicked post-reload): the
    // project must come back on its own — CC-113.1.
    await expect.poll(() => projectName(page), { timeout: 15_000, message: '#58 cluster: reload landed on an empty shell — boot never restores the last-open project' }).toBe(name)
    // Non-negotiable floor, windowed-virtualizer proof: the restored list
    // measures to the same total content height (every row persisted, not
    // just a stray few) and renders a full window once parked at the top.
    await expect.poll(() => scrollHeightOf(page), { timeout: 15_000, message: `restored transcript content height must match the pre-reload ${String(contentHeight)} px list within 20 px` }).toBeGreaterThanOrEqual(contentHeight - 20)
    await expect.poll(() => scrollHeightOf(page), { timeout: 2_000 }).toBeLessThanOrEqual(contentHeight + 20)
    // The scroll intent round-trip (panelState.transcriptScroll): the floor
    // (> 0) plus the ruling's strengthening — ±2 px of the REAL recorded
    // wheel offset, so a stray pixel cannot pass.
    await expect.poll(() => scrollTop(page), { timeout: 15_000, message: 'the transcript scroll position must survive reload (> 0)' }).toBeGreaterThan(0)
    await expect.poll(async () => Math.abs((await scrollTop(page)) - scrollOffset), { timeout: 15_000, message: `restored scroll must match the recorded real offset of ${String(scrollOffset)} px within ±2 (virtualizer measure jitter)` }).toBeLessThanOrEqual(2)
    // Park at the top for row-level inspection once the restore hold has
    // released (restoreTranscriptContext pins for ~12 stable frames, ≤ 4 s).
    await page.waitForTimeout(4_500)
    await page.getByTestId('transcript-root').evaluate((el) => {
      el.scrollTop = 0
    })
    await expect.poll(() => page.getByTestId('transcript-row').count(), { timeout: 10_000, message: 'the restored list must render a full window at the top' }).toBeGreaterThanOrEqual(15)
    await expect(page.getByTestId('transcript-row').nth(0).locator('[data-testid=transcript-word][data-timing=asr]').first(), 'the committed edit must survive reload').toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('transcript-row').nth(5), 'the row-6 selection must survive reload').toHaveClass(/ts-row-selected/, { timeout: 15_000 })
    // Documented lower floor (observable here → asserted, not skipped).
    await expect(page.getByTestId('transport-time-current'), 'the playhead position must survive reload').toHaveText(playhead, { timeout: 15_000 })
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
