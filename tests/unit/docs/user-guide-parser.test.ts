// CC-123.2 + CC-123.3 (L1, node): the user-guide doc-lint contract (#49
// defect-1) — a PURE parser (markdown → controls-block entries + unlisted
// prose tokens; FR-123.2) and an injectable-query matcher (entries × fake
// DOM → pass/fail; FR-123.3 falsification: a nonexistent testid or a wrong
// accessible name must FAIL the match). The parser module is co-located with
// the e2e leg (e2e/docs/user-guide-controls.ts) so BOTH runners share ONE
// implementation; the dynamic import below is the intended missing-module
// seam until the builder ships it (same RED pattern as
// tests/unit/editor/project-list.test.tsx — a variable specifier keeps tsc
// quiet while the module does not exist yet). Verified empirically that
// vitest resolves relative dynamic imports across tests/unit → e2e, so no
// relocation was needed. Self-skips under the gates-scaffold child run
// (unresolved-import precedent, unit-04 audio RED).
import { describe, expect, test } from 'vitest'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'

const PARSER_MODULE = '../../../e2e/docs/user-guide-controls'

// Structural mirror of the parser module's exports — the builder implements
// exactly this shape at e2e/docs/user-guide-controls.ts (pure functions, no
// DOM; the e2e leg supplies the real query, L1 drives it with fakes).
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

async function loadParser(): Promise<UserGuideControls> {
  return (await import(/* @vite-ignore */ PARSER_MODULE)) as unknown as UserGuideControls
}

/** Fixture guide: prose mentions three testids (all listed) inside the
 *  intake-journey walkthrough; the controls block carries two named + one
 *  nameless entry. */
const GUIDE = [
  '# Zipscribe user guide',
  '',
  '## Intake → transcribe',
  '',
  'Drop a file onto the drop zone (`data-testid="drop-zone"`), then press',
  '**Transcribe** (`data-testid=transcribe-button`) and choose the spoken',
  'language (`data-testid=transcribe-language-select`) before starting.',
  '',
  '```controls',
  'drop-zone|Drop a video or audio file to begin',
  'transcribe-button|Transcribe',
  'transcribe-language-select',
  '```',
  '',
  'Press Start to run.',
  '',
].join('\n')

function fakeQuery(present: Record<string, string | null>): ControlQuery {
  return {
    count: (testid) => (testid in present ? 1 : 0),
    nameOf: (testid) => (testid in present ? (present[testid] ?? null) : null),
  }
}

describe('CC-123.2: the pure guide parser extracts the controls block + flags unlisted prose tokens', () => {
  test('CC-123.2: one entry per controls-block line — `testid|name`, the name optional', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const parsed = parseUserGuide(GUIDE)
    expect(parsed.entries).toEqual([
      { testid: 'drop-zone', name: 'Drop a video or audio file to begin' },
      { testid: 'transcribe-button', name: 'Transcribe' },
      { testid: 'transcribe-language-select', name: null },
    ])
  })

  test('CC-123.2: a data-testid-shaped token mentioned in prose but absent from the controls block is flagged (listed tokens are not)', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const withGhost = GUIDE.replace('Press Start to run.', 'Press Start to run. The `data-testid="ghost-panel"` chevron opens the right sidebar.')
    const parsed = parseUserGuide(withGhost)
    expect(parsed.unlistedProseTokens, 'the unlisted prose token is flagged').toContain('ghost-panel')
    for (const entry of parsed.entries) {
      expect(parsed.unlistedProseTokens, `listed token ${entry.testid} is not flagged`).not.toContain(entry.testid)
    }
  })

  test('CC-123.2: a guide without exactly one ```controls block is rejected (zero or multiple)', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    expect(() => parseUserGuide('# Guide\n\nNo controls block here.\n'), 'zero controls blocks').toThrow()
    const two = `${GUIDE}\n\n\`\`\`controls\nexport-button\n\`\`\`\n`
    expect(() => parseUserGuide(two), 'two controls blocks').toThrow()
  })
})

describe('CC-123.2: the matcher is falsifiable — nonexistent testids and wrong names FAIL', () => {
  test('CC-123.2: an entry naming a testid the query cannot find fails the match', async () => {
    if (CHILD) return
    const { matchControls } = await loadParser()
    const results = matchControls([{ testid: 'panels-chevron', name: null }], fakeQuery({}))
    expect(results).toHaveLength(1)
    expect(results[0]?.ok, 'a documented control that does not exist fails the leg').toBe(false)
    expect(results[0]?.code).toBe('testid-missing')
  })

  test('CC-123.2: an entry whose accessible name does not match the live element fails the match', async () => {
    if (CHILD) return
    const { matchControls } = await loadParser()
    const results = matchControls([{ testid: 'transcribe-button', name: 'Export' }], fakeQuery({ 'transcribe-button': 'Transcribe' }))
    expect(results[0]?.ok, 'a wrong documented name fails the leg').toBe(false)
    expect(results[0]?.code).toBe('name-mismatch')
  })

  test('CC-123.2: an existing testid with a contained accessible name passes; a nameless entry passes on existence alone', async () => {
    if (CHILD) return
    const { matchControls } = await loadParser()
    const results = matchControls(
      [
        { testid: 'transcribe-popover', name: 'Transcribe options' },
        { testid: 'transcribe-start-button', name: null },
      ],
      fakeQuery({ 'transcribe-popover': 'Transcribe options', 'transcribe-start-button': 'Start' }),
    )
    expect(results.every((r) => r.ok), 'happy path passes').toBe(true)
    expect(results.map((r) => r.code)).toEqual(['present', 'present'])
  })
})