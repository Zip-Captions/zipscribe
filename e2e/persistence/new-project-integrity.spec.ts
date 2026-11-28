// CC-113.3 + CC-113.4 (L5, chromium, unit-113): the New-project integrity legs
// on the PRODUCTION build (`/`). Issues #58 and #59.
//
// CC-113.3 (issue #58, US-2.4.2): pressing "New project" must ACTIVATE a
// genuinely empty workspace — header 'Untitled project', no stale asset card,
// intake controls present — and a subsequent drop must land in the NEW
// project, leaving project A untouched. HEAD characterization (RED by design):
// the New button only creates the row (src/ui/shell/ProjectList.tsx
// new-project-button); `currentProject` keeps pointing at A, the asset card
// and header still show A, the DropZone is unmounted with the first-run
// screen (src/ui/shell/Workbench.tsx), and the next drop reimports INTO A.
//
// CC-113.4 (issue #59, FR-113.4): stage media must be resolved PER PROJECT.
// The #59 bleed shape: project B (audio .m4a, 119.888 s) is the last-intaked
// project, then opening A (video, 320×180) shows <video> 0×0 with B's
// 119.888 s duration — A's stage wearing B's blob. This file runs the matrix
// both directions (A→New→B→A and B→New→A→B) and probes the bleed ISOLATION
// invariant while the last-opened project is the video one:
//   if a stage media element exists it must match the project's OWN asset
//   (dimensions floors for video kinds; duration within tolerance of the own
//   asset card) — never the sibling project's fingerprint.
// If pre-fix the bleed does not reproduce (e.g. the stage simply stays blank
// — CC-113.2 territory, not CC-113.4), these legs are honest GREEN GUARDS:
// the seed precondition (the sibling's media demonstrably entered the session)
// keeps them non-vacuous. Reproduction verdict is recorded in the unit report.
//
// Harness characterization at HEAD (documented, not asserted): the plain
// `runIntake` drop path never drives the save-state indicator to `saved`
// (only the picker path saveNow's manually) — first-creations therefore use
// the real picker; the post-New drop (the behaviour under test) settles
// bounded, and the downstream seed preconditions carry the non-vacuity.
//
// SECURITY-03: counts, timecodes, dimensions, attributes and codes only.
import { expect, test, type Page } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../tests/helpers/repo'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit'

const MP4 = join(REPO_ROOT, 'fixtures', 'speech-2min.mp4')
const M4A = join(REPO_ROOT, 'fixtures', 'audio', 'speech-2min.m4a')
const SRT = join(REPO_ROOT, 'fixtures', 'captions', 'en-clean-ref.srt')
const EXPECTED_ROWS = 12
/** J-108/#59 measurement: the m4a decodes to 119.888 s; A's mp4 is 320×180. */
const M4A_DURATION = 119.888

function assertFixtures(): void {
  for (const path of [MP4, M4A, SRT]) {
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

async function awaitSaved(page: Page): Promise<void> {
  await expect
    .poll(() => page.getByTestId('save-state').innerText(), { timeout: 30_000, message: 'autosave never reached "saved"' })
    .toBe('saved')
}

/**
 * Settle after a SHELL drop (the post-New step under test). HEAD
 * characterization: the plain `runIntake` (drop) path does not drive the
 * save-state indicator to `saved` at all (only the picker path calls
 * `saveNow` manually; a plain drop-creation leaves the indicator `idle`) —
 * so this is a bounded settle, not a proof. The non-vacuity proof is the
 * downstream seed precondition (the sibling media demonstrably became some
 * project's asset), which fails loudly when the drop never landed.
 */
async function settleAfterDrop(page: Page): Promise<void> {
  await page
    .waitForFunction(() => document.querySelector('[data-testid=save-state]')?.textContent?.trim() === 'saved', undefined, { timeout: 20_000 })
    .catch(() => undefined)
  await page.waitForTimeout(1_000)
}

/** Production drop path: DataTransfer (real File objects, in-page fetch of
 *  fixture bytes through the preview origin) dispatched on the shell. */
async function dropOnShell(page: Page, files: Array<{ path: string; type: string }>): Promise<void> {
  const payloads = files.map((file) => ({ name: file.path.split('/').pop() as string, type: file.type, base64: readFileSync(file.path).toString('base64') }))
  await page.evaluate(async (items) => {
    // The sanctioned drop pattern (e2e/workbench/import.spec.ts): DragEvent
    // CONSTRUCTED with the DataTransfer, dragover then drop, on the live
    // drop-zone when present, else the shell (the production shell handler).
    const target = document.querySelector('[data-testid=drop-zone]') ?? document.querySelector('[data-testid=workbench-shell]')
    if (target === null) throw new Error('neither drop-zone nor workbench shell present for the drop')
    const dataTransfer = new DataTransfer()
    for (const item of items) {
      const bytes = Uint8Array.from(atob(item.base64), (c) => c.charCodeAt(0))
      dataTransfer.items.add(new File([bytes], item.name, { type: item.type }))
    }
    target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer }))
    target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }))
  }, payloads)
}

/** Read the asset card's dl by dt label (dd order differs between the video
 *  and audio card shapes, so positional dd indexing would mis-key). */
async function cardField(page: Page, label: string): Promise<string> {
  const card = page.getByTestId('media-asset-card')
  const dts = card.locator('dt')
  const dds = card.locator('dd')
  const count = await dts.count()
  for (let i = 0; i < count; i += 1) {
    if ((await dts.nth(i).innerText()).trim() === label) return (await dds.nth(i).innerText()).trim()
  }
  return ''
}

async function mediaProfile(page: Page): Promise<{ kind: 'none' | 'video' | 'audio'; durationText: string; resolutionText: string; rows: number; stage: { tag: string; duration: number; videoWidth: number; videoHeight: number } | null }> {
  // Row/testids live in the SUBTITLES panel, the asset card in the MEDIA one
  // (panels mount conditionally): count rows first, then switch for the card.
  const rows = await page.getByTestId('transcript-row').count()
  await page.getByTestId('tab-media').click()
  const hasCard = (await page.getByTestId('media-asset-card').count()) > 0
  if (!hasCard) return { kind: 'none', durationText: '', resolutionText: '', rows, stage: await stageProfile(page) }
  const durationText = await cardField(page, 'Duration')
  const resolutionText = await cardField(page, 'Resolution')
  const kind: 'video' | 'audio' = resolutionText.includes('×') ? 'video' : 'audio'
  return { kind, durationText, resolutionText, rows, stage: await stageProfile(page) }
}

async function stageProfile(page: Page): Promise<{ tag: string; duration: number; videoWidth: number; videoHeight: number } | null> {
  const stage = page.getByTestId('stage-video').first()
  if ((await stage.count()) === 0) return null
  // Wait for the element to decode its own metadata before reading it once.
  await expect
    .poll(() => stage.evaluate((el) => (Number.isFinite((el as HTMLVideoElement).duration) ? (el as HTMLVideoElement).duration : -1)), { timeout: 15_000, message: 'stage media element never decoded a real duration' })
    .toBeGreaterThan(0)
  return stage.evaluate((el) => {
    const media = el as HTMLVideoElement
    return { tag: el.tagName, duration: Number.isFinite(media.duration) ? media.duration : -1, videoWidth: media.videoWidth ?? 0, videoHeight: media.videoHeight ?? 0 }
  })
}

function parseTimecode(text: string): number {
  const match = /^(?:(\d+):)?(\d{2}):(\d{2})\.(\d)$/.exec(text.trim()) ?? null
  if (match === null) throw new Error(`unexpected timecode shape: ${JSON.stringify(text)}`)
  const [, h = '0', m, s, t] = match as unknown as [string, string | undefined, string, string, string]
  return Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(t) / 10
}

/** Open a list row. With a project ACTIVE the ProjectList mounts on the
 *  MEDIA tab (below the asset card); the Subtitles-tab list only exists in
 *  the no-project state. */
async function openRow(page: Page, index: number): Promise<void> {
  await page.getByTestId('tab-media').click()
  const button = page.locator('[data-testid^=project-open-]').nth(index)
  await expect(button).toBeVisible({ timeout: 15_000 })
  await button.click()
  await expect.poll(() => projectName(page), { timeout: 20_000, message: `open(nth ${String(index)}) never activated a project` }).not.toBe('')
  await page.waitForTimeout(300) // let the reopen settle (blob attach / stage mount)
  await page.getByTestId('tab-subtitles').click() // back to the panel holding the rows
}

/** Bleed ISOLATION probe for the currently-open project (CC-113.4 invariant):
 *  a present stage element must match the project's OWN asset — never wear a
 *  sibling project's fingerprint. Absent stage = CC-113.2 territory (this
 *  probe stays vacuous-safe by design; the seed precondition elsewhere keeps
 *  the leg honest). */
async function assertStageMatchesOwnAsset(profile: Awaited<ReturnType<typeof mediaProfile>>, context: string): Promise<void> {
  if (profile.stage === null) return
  const own = parseTimecode(profile.durationText)
  expect(Math.abs(profile.stage.duration - own), `${context}: stage duration ${String(profile.stage.duration)} must match the own asset card ${profile.durationText} (a sibling's fingerprint is the #59 bleed)`).toBeLessThanOrEqual(1.5)
  if (profile.kind === 'video') {
    expect(profile.stage.videoWidth, `${context}: #59 bleed shape — video stage collapsed to 0×0 while wearing a sibling's media`).toBeGreaterThan(0)
    expect(profile.stage.videoHeight, `${context}: #59 bleed shape — video stage collapsed to 0×0`).toBeGreaterThan(0)
  }
}

async function createProjectA(page: Page): Promise<string> {
  await expect(page.getByTestId('drop-zone')).toBeVisible({ timeout: 10_000 })
  await page.getByTestId('media-intake-button').setInputFiles([MP4, SRT])
  await expect(page.getByTestId('transcript-row')).toHaveCount(EXPECTED_ROWS, { timeout: 60_000 })
  await page.getByTestId('tab-media').click()
  await expect(page.getByTestId('media-asset-card'), 'precondition: A owns its probed asset card').toBeVisible({ timeout: 15_000 })
  await page.getByTestId('tab-subtitles').click()
  const name = await projectName(page)
  expect(name).not.toBe('')
  await awaitSaved(page)
  return name
}

test.describe('CC-113.3/CC-113.4 (L5, unit-113): New project integrity and per-project stage media', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-113.3: New project activates a blank workspace and the next drop lands in the NEW project, leaving A untouched', async ({ page }) => {
    assertFixtures()
    await boot(page)
    const nameA = await createProjectA(page)

    await page.getByTestId('tab-media').click()
    await page.getByTestId('new-project-button').click()

    // #58: HEAD never activates the created row — header/card/DropZone all
    // keep showing project A. (Intake controls are the DropZone family — the
    // blank-workspace "Choose file…" contract; the always-mounted list-level
    // project-intake-button routes into the ACTIVE project, so it does not
    // count as a blank-workspace intake affordance.)
    await expect
      .poll(() => projectName(page), { timeout: 10_000, message: '#58: New project did not activate — the header still shows the previous project' })
      .toBe('Untitled project')
    await expect(page.getByTestId('media-asset-card'), '#58: the stale asset card of the previous project still renders').toHaveCount(0)
    const intakeControls = (await page.getByTestId('drop-zone').count()) + (await page.getByTestId('media-intake-button').count())
    expect(intakeControls, '#58: no blank-workspace intake affordance after New — the stage/DropZone still belongs to the previous project').toBeGreaterThanOrEqual(1)

    // The drop must land in the NEW project (non-vacuous: its rows > 0).
    await dropOnShell(page, [
      { path: MP4, type: 'video/mp4' },
      { path: SRT, type: 'text/plain' },
    ])
    await expect(page.getByTestId('transcript-row'), 'the dropped media+captions must land in the NEW project').toHaveCount(EXPECTED_ROWS, { timeout: 60_000 })
    await awaitSaved(page)

    // Both rows must now be full copies (A unchanged + new complete) —
    // identity by the list row name (A's captured header name) and content.
    const openButtons = page.locator('[data-testid^=project-open-]')
    await page.getByTestId('tab-media').click()
    await expect(openButtons).toHaveCount(2)
    const rowNames = await page.locator('[data-testid^=project-row-] .ws-project-row-name').allInnerTexts()
    expect(rowNames.map((n) => n.trim()), 'the list must hold A (by its captured name) plus the new project as independent rows').toContain(nameA)
    for (const index of [0, 1]) {
      await openRow(page, index)
      const profile = await mediaProfile(page)
      expect(profile.rows, `reopened row ${String(index)} must hold its own 12 rows — #58 leaves the second project blank`).toBe(EXPECTED_ROWS)
      expect(profile.kind, `reopened row ${String(index)} must own its media asset`).toBe('video')
      expect(profile.resolutionText).toContain('320×180')
    }
  })

  test('CC-113.4: A→New→B(m4a)→A — A stage shows A video (320×180), never the m4a 119.888s/0×0 bleed', async ({ page }) => {
    assertFixtures()
    await boot(page)
    await createProjectA(page)

    // New → drop the AUDIO sibling into the (supposedly) new workspace.
    await page.getByTestId('tab-media').click()
    await page.getByTestId('new-project-button').click()
    await dropOnShell(page, [{ path: M4A, type: 'audio/mp4' }])
    await settleAfterDrop(page)

    // Two rows exist: A(video) and B(audio) — or #58 collapsed the drop into
    // A, leaving an empty second row (the RED this leg pins).
    await page.getByTestId('tab-media').click()
    await expect(page.locator('[data-testid^=project-open-]')).toHaveCount(2)

    // Seed precondition (non-vacuity): the m4a demonstrably entered the
    // session as SOME project's asset (audio card with ~119.888 s).
    const profiles: Array<{ index: number; profile: Awaited<ReturnType<typeof mediaProfile>>; name: string }> = []
    for (const index of [0, 1]) {
      await openRow(page, index)
      profiles.push({ index, profile: await mediaProfile(page), name: await projectName(page) })
    }
    const audioLeg = profiles.find((entry) => entry.profile.kind === 'audio' && Math.abs(parseTimecode(entry.profile.durationText) - M4A_DURATION) <= 1.5)
    const videoLeg = profiles.find((entry) => entry.profile.kind === 'video' && entry.profile.resolutionText.includes('320×180') && entry.profile.rows === EXPECTED_ROWS)
    if (audioLeg === undefined) throw new Error('#58/#59: the dropped m4a never became any project asset with its own ~119.888 s card — the drop did not land in a real project')
    if (videoLeg === undefined) throw new Error('#59/#58: no project resolves as the full video project (320×180 + 12 rows)')

    // Open the VIDEO project LAST and probe the bleed isolation invariant:
    // its stage must be its OWN video — never the m4a's 119.888 s / 0×0.
    await openRow(page, videoLeg.index)
    const finalProfile = await mediaProfile(page)
    expect(finalProfile.rows).toBe(EXPECTED_ROWS)
    await assertStageMatchesOwnAsset(finalProfile, 'CC-113.4 A-after-B')
    const stage = finalProfile.stage
    if (stage !== null) {
      expect(stage.tag, '#59: A stage media element is an audio element wearing video chrome').toBe('VIDEO')
      expect(Math.abs(stage.duration - M4A_DURATION) > 0.6 || stage.videoWidth > 0, '#59 bleed: A stage carries the m4a 119.888 s fingerprint').toBe(true)
    }
  })

  test('CC-113.4 (reverse): B→New→A→B — B stage stays the audio project, A is the full video copy', async ({ page }) => {
    assertFixtures()
    await boot(page)
    // B first: audio-only project through the real picker (the persistent
    // intake path at HEAD — see settleAfterDrop's characterization for why
    // the FIRST creation uses the picker while the post-New step stays a
    // drop: the drop-onto-New behaviour is what CC-113.3/.4 put under test).
    await expect(page.getByTestId('drop-zone')).toBeVisible({ timeout: 10_000 })
    await page.getByTestId('media-intake-button').setInputFiles([M4A])
    await page.getByTestId('tab-media').click()
    await expect(page.getByTestId('media-asset-card'), 'precondition: B (audio) owns its probed asset card').toBeVisible({ timeout: 60_000 })
    await page.getByTestId('tab-subtitles').click()
    await awaitSaved(page)

    await page.getByTestId('tab-media').click()
    await page.getByTestId('new-project-button').click()
    await dropOnShell(page, [
      { path: MP4, type: 'video/mp4' },
      { path: SRT, type: 'text/plain' },
    ])
    await settleAfterDrop(page)

    await page.getByTestId('tab-media').click()
    await expect(page.locator('[data-testid^=project-open-]')).toHaveCount(2)

    const profiles: Array<{ index: number; profile: Awaited<ReturnType<typeof mediaProfile>> }> = []
    for (const index of [0, 1]) {
      await openRow(page, index)
      profiles.push({ index, profile: await mediaProfile(page) })
    }
    // Seed precondition: the mp4+SRT demonstrably landed in SOME project.
    const videoLeg = profiles.find((entry) => entry.profile.kind === 'video' && entry.profile.resolutionText.includes('320×180') && entry.profile.rows === EXPECTED_ROWS)
    const audioLeg = profiles.find((entry) => entry.profile.kind === 'audio' && Math.abs(parseTimecode(entry.profile.durationText) - M4A_DURATION) <= 1.5)
    if (videoLeg === undefined) throw new Error('#58: the mp4+SRT drop never produced a full video project — it collapsed into the audio project or nowhere')
    if (audioLeg === undefined) throw new Error('#59/#58: the original audio project lost or never resolved its own asset card')

    // Reopen B LAST — its stage must match B (audio), never wear A's video.
    await openRow(page, audioLeg.index)
    const finalProfile = await mediaProfile(page)
    await assertStageMatchesOwnAsset(finalProfile, 'CC-113.4 B-after-A')
  })
})
