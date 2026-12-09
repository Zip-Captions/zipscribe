// CC-123.1 + CC-123.2 (L5, chromium): the doc-lint leg — `docs/user-guide.md`
// is verified against the LIVE app DOM so the guide cannot rot into fiction
// (#49 defect-1, FR-123.1/.2/.3). Test 1 is the guide-existence gate: its RED
// is the intended "guide missing" failure (the builder authors the guide from
// the live DOM before it can pass). Test 2 parses the controls block with the
// PURE parser (e2e/docs/user-guide-controls.ts — shared with
// tests/unit/docs/user-guide-parser.test.ts), walks the app through every
// state the three journeys traverse (intake → project open → language
// stamped → each tab → Transcribe popover), and asserts each `testid|name`
// entry exists in the collected DOM with its name contained in the element
// text; every data-testid-shaped prose token must be listed. The leg is NOT
// weakened to pass (FR-123.3): a documented control that vanishes fails it.
// Waits only use FROZEN testids (the new states are the thing under test,
// never traversal furniture).
import { existsSync, readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { SIDECAR_ASSET } from '../export/helpers/export-harness'

const GUIDE_PATH = 'docs/user-guide.md'
const RUN_SRC = '/fixtures/audio/speech-2min.m4a'
const PARSER_MODULE = './user-guide-controls'

// Structural mirror of the parser module's exports (the builder implements
// exactly this shape — pure functions, no DOM inside the module).
interface GuideControlEntry {
  testid: string
  name: string | null
}
interface GuideParse {
  entries: readonly GuideControlEntry[]
  unlistedProseTokens: readonly string[]
}
interface ControlQuery {
  count(testid: string): number
  nameOf(testid: string): string | null
}
interface ControlMatch {
  testid: string
  ok: boolean
  code: string
}
interface UserGuideControls {
  parseUserGuide(markdown: string): GuideParse
  matchControls(entries: readonly GuideControlEntry[], query: ControlQuery): readonly ControlMatch[]
}

interface EditorBridge {
  openProjectWithMedia(asset: unknown, srcUrl: string, blocks?: unknown): void
  setProjectLanguage(language: string): void
}

/** The guide-existence gate — a clear "guide missing" failure is the intended
 *  RED until the builder ships docs/user-guide.md (FR-123.1). */
function readGuide(): string {
  if (!existsSync(GUIDE_PATH)) {
    throw new Error(`user guide missing: ${GUIDE_PATH} — FR-123.1 requires the three journey walkthroughs (intake→transcribe, translate, style→export) plus the controls block; the builder authors it from the LIVE DOM. This failure is the intended RED.`)
  }
  return readFileSync(GUIDE_PATH, 'utf8')
}

async function boot(page: Page): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => Boolean((window as unknown as { __zipEditorBridge?: unknown }).__zipEditorBridge), undefined, { timeout: 20_000 })
}

/** One DOM snapshot pass: every `[data-testid]` element's testid + trimmed
 *  text, merged across the traversal states (the first non-empty text per
 *  testid is the name the matcher asserts against). */
interface Snapshot {
  counts: Map<string, number>
  names: Map<string, string[]>
}

async function collect(page: Page, into: Snapshot): Promise<void> {
  const rows = await page.evaluate(() =>
    [...document.querySelectorAll('[data-testid]')].map((el) => ({
      testid: el.getAttribute('data-testid') ?? '',
      text: (el.textContent ?? '').trim(),
    })),
  )
  for (const row of rows) {
    if (row.testid === '') continue
    into.counts.set(row.testid, (into.counts.get(row.testid) ?? 0) + 1)
    const names = into.names.get(row.testid) ?? []
    if (row.text !== '' && !names.includes(row.text)) names.push(row.text)
    into.names.set(row.testid, names)
  }
}

test.describe('CC-123.1/CC-123.2: user guide doc-lint (chromium)', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')
  test.setTimeout(120_000)

  test('CC-123.1: docs/user-guide.md exists with the three journey walkthroughs', () => {
    const md = readGuide()
    expect(md, 'the intake → transcribe journey is documented').toMatch(/intake|drop/i)
    expect(md, 'the transcribe journey is documented').toMatch(/transcrib/i)
    expect(md, 'the translate journey is documented').toMatch(/translat/i)
    expect(md, 'the style → export journey is documented').toMatch(/style/i)
    expect(md, 'the export leg is documented').toMatch(/export/i)
  })

  test('CC-123.2: every controls-block entry verifies against the live DOM; prose testid tokens are all listed', async ({ page }) => {
    const md = readGuide()
    const { parseUserGuide, matchControls } = (await import(PARSER_MODULE)) as unknown as UserGuideControls
    const parsed = parseUserGuide(md)
    expect(parsed.entries.length, 'the guide names at least one control').toBeGreaterThan(0)
    expect(parsed.unlistedProseTokens, 'every data-testid-shaped prose token is listed in the controls block (FR-123.2)').toEqual([])

    const snap: Snapshot = { counts: new Map(), names: new Map() }
    await boot(page)
    await collect(page, snap)
    // Intake state: drop-zone + the header (transcribe/export buttons, tabs).
    await page.evaluate(
      ([asset, src]) => {
        ;(window as unknown as { __zipEditorBridge: EditorBridge }).__zipEditorBridge.openProjectWithMedia(asset, src, [])
      },
      [SIDECAR_ASSET, RUN_SRC] as const,
    )
    await expect(page.getByTestId('transcribe-button')).toBeEnabled({ timeout: 20_000 })
    await collect(page, snap)
    // Project open, never run: the empty states + the new CTAs + the tabs.
    await page.evaluate(() => {
      ;(window as unknown as { __zipEditorBridge: EditorBridge }).__zipEditorBridge.setProjectLanguage('en')
    })
    await expect(page.getByTestId('languages-source')).toBeVisible({ timeout: 10_000 })
    await collect(page, snap)
    // Language stamped: the lost state + the non-empty Languages section.
    for (const tab of ['tab-media', 'tab-style', 'tab-subtitles']) {
      await page.getByTestId(tab).click()
      await expect(page.getByTestId(`tabpanel-${tab.slice('tab-'.length)}`)).toBeVisible({ timeout: 10_000 })
      await collect(page, snap)
    }
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })
    await collect(page, snap)
    // Popover open: language select, model rows, start.

    const results = matchControls(parsed.entries, {
      count: (testid) => snap.counts.get(testid) ?? 0,
      nameOf: (testid) => snap.names.get(testid)?.[0] ?? null,
    })
    const failures = results.filter((r) => !r.ok)
    expect(
      failures.map((f) => `${f.testid}: ${f.code}`),
      'every controls-block entry exists in the live DOM with its name (FR-123.2/.3 — the leg fails when a documented control vanishes)',
    ).toEqual([])
  })
})