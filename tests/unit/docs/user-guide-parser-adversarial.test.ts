// ADVERSARY unit-123 — parser/matcher counterexamples (#49, FR-123.2/.3).
// The frozen L1 suite (user-guide-parser.test.ts) pins the happy contract;
// these legs attack the EDGES a plausible wrong implementation would slip
// through, each mutation-proved in the adversary report:
//   - invalid testid must THROW WITH the line number (the frozen suite never
//     exercises the throw at all);
//   - unterminated fences must throw;
//   - the name splits on the FIRST pipe (a name may contain `|`);
//   - a trailing pipe with no name is a NULL name, never an empty string;
//   - fence detection tolerates indentation + trailing whitespace and CRLF
//     line endings (the guide is authored on macOS);
//   - unlisted prose tokens dedupe (first-seen order);
//   - tokens inside NON-controls code fences are NOT prose (pinned decision:
//     the FR-123.2 scan is prose-only — a fenced snippet is not a mention);
//   - duplicate testid entries are kept in document order (characterization);
//   - the testid vocabulary is the DOM's own (uppercase allowed) and names
//     carry unicode;
//   - matcher containment direction: the DOCUMENTED name must be contained in
//     the LIVE text (a stricter live label passes); the reverse would fail a
//     guide that names a control by its short label;
//   - the leg merges snapshots across traversal states, so a testid collected
//     MORE THAN ONCE is present, not missing (count === 0 is the only miss);
//   - a documented name against a live element with NO text fails
//     (name-mismatch), never passes on a null.
// Every leg is a green contract pin; every leg is additive.
import { describe, expect, test } from 'vitest'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'

const PARSER_MODULE = '../../../e2e/docs/user-guide-controls'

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

function fakeQuery(counts: Record<string, number>, names: Record<string, string | null> = {}): ControlQuery {
  return {
    count: (testid) => counts[testid] ?? 0,
    nameOf: (testid) => (testid in names ? (names[testid] ?? null) : null),
  }
}

/** A minimal valid guide wrapper: prose + one controls fence. */
function guide(controlsLines: readonly string[], prose: readonly string[] = []): string {
  return [...prose, '', '```controls', ...controlsLines, '```', ''].join('\n')
}

describe('CC-123.2 adversarial: parser edges a wrong implementation would slip through', () => {
  test('CC-123.2 adversarial: an invalid testid inside the controls block throws WITH the markdown line number', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    // The invalid line is document line 4 (1-based): three prose lines, then
    // the fence opener on line 4 → the entry lands on line 5.
    const md = ['prose one', 'prose two', 'prose three', '```controls', 'good-id|Name', '1bad|Name', '```', ''].join('\n')
    expect(() => parseUserGuide(md), 'a malformed testid must fail the parse, not slip through').toThrow(/line 6/)
  })

  test('CC-123.2 adversarial: an unterminated fence throws (the parse never silently truncates)', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const md = ['# Guide', '', '```controls', 'drop-zone|Drop', '', ''].join('\n')
    expect(() => parseUserGuide(md), 'an unterminated fence swallows the rest of the document — it must throw').toThrow(/unterminated|fence/i)
  })

  test('CC-123.2 adversarial: the entry name splits on the FIRST pipe — a name containing `|` survives intact', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const parsed = parseUserGuide(guide(['drop-zone|Drop|a file to begin']))
    expect(parsed.entries).toEqual([{ testid: 'drop-zone', name: 'Drop|a file to begin' }])
  })

  test('CC-123.2 adversarial: a trailing pipe with no name yields a NULL name, never an empty string', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const parsed = parseUserGuide(guide(['transcribe-popover|']))
    expect(parsed.entries).toEqual([{ testid: 'transcribe-popover', name: null }])
    const results = (await loadParser()).matchControls(parsed.entries, fakeQuery({ 'transcribe-popover': 1 }, { 'transcribe-popover': null }))
    expect(results[0]?.ok, 'a null name passes on existence alone — an empty-string name would demand "" in the live text').toBe(true)
  })

  test('CC-123.2 adversarial: fence detection tolerates indentation, trailing whitespace and CRLF endings', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const indented = ['  ```controls  ', 'drop-zone|Drop  ', '  ```', ''].join('\n')
    expect(parseUserGuide(indented).entries, 'an indented/trailing-space fence is still the controls fence').toEqual([{ testid: 'drop-zone', name: 'Drop' }])
    const crlf = ['# Guide', '', 'Press **Transcribe** (`data-testid="transcribe-button"`).', '', '```controls', 'transcribe-button|Transcribe', '```', ''].join('\r\n')
    const parsedCrlf = parseUserGuide(crlf)
    expect(parsedCrlf.entries, 'CRLF line endings parse to the same entries').toEqual([{ testid: 'transcribe-button', name: 'Transcribe' }])
    expect(parsedCrlf.unlistedProseTokens, 'CRLF carriage returns never masquerade as prose tokens').toEqual([])
  })

  test('CC-123.2 adversarial: an unlisted prose token mentioned twice is flagged ONCE (deduped, first-seen order)', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const md = guide(['drop-zone|Drop'], ['Use the `data-testid="ghost-panel"` chevron.', 'Later: the `data-testid="ghost-panel"` again, then `data-testid="drop-zone"` (listed).'])
    const parsed = parseUserGuide(md)
    expect(parsed.unlistedProseTokens).toEqual(['ghost-panel'])
  })

  test('CC-123.2 adversarial: a data-testid token inside a NON-controls code fence is not prose — not flagged (pinned decision)', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const md = [
      '```ts',
      'const id = el.getAttribute(\'data-testid="snippet-only"\')',
      '```',
      '',
      '```controls',
      'drop-zone|Drop',
      '```',
      '',
    ].join('\n')
    const parsed = parseUserGuide(md)
    expect(parsed.unlistedProseTokens, 'the FR-123.2 scan is prose-only — a fenced snippet is not a mention of a live control').toEqual([])
  })

  test('CC-123.2 adversarial: duplicate testid entries are kept in document order (characterization pin)', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const parsed = parseUserGuide(guide(['transcribe-button|Transcribe', 'drop-zone|Drop', 'transcribe-button|Transcribe']))
    expect(parsed.entries.map((e) => e.testid)).toEqual(['transcribe-button', 'drop-zone', 'transcribe-button'])
  })

  test('CC-123.2 adversarial: the testid vocabulary is the DOM\'s own (uppercase allowed); names carry unicode', async () => {
    if (CHILD) return
    const { parseUserGuide } = await loadParser()
    const parsed = parseUserGuide(guide(['Tab-Style|Style ✓', 'drop_zone-2|Déposer — video ou audio']))
    expect(parsed.entries).toEqual([
      { testid: 'Tab-Style', name: 'Style ✓' },
      { testid: 'drop_zone-2', name: 'Déposer — video ou audio' },
    ])
  })
})

describe('CC-123.2 adversarial: matcher falsifiability holes the frozen suite cannot see', () => {
  test('CC-123.2 adversarial: containment direction — a documented name that is a strict SUBSTRING of the live text passes (live ⊇ documented)', async () => {
    if (CHILD) return
    const { matchControls } = await loadParser()
    const results = matchControls([{ testid: 'transcribe-button', name: 'Transcribe' }], fakeQuery({ 'transcribe-button': 1 }, { 'transcribe-button': 'Transcribe options…' }))
    expect(results[0]?.ok, 'the leg asserts the documented name is CONTAINED in the live element text — a longer live label must pass').toBe(true)
    expect(results[0]?.code).toBe('present')
  })

  test('CC-123.2 adversarial: a testid collected MORE THAN ONCE across traversal states is present — only count === 0 is a miss (the leg merges snapshots)', async () => {
    if (CHILD) return
    const { matchControls } = await loadParser()
    const results = matchControls([{ testid: 'transcribe-popover', name: null }, { testid: 'transcribe-button', name: 'Transcribe' }], fakeQuery({ 'transcribe-popover': 3, 'transcribe-button': 2 }, { 'transcribe-button': 'Transcribe' }))
    expect(results.every((r) => r.ok), 'the leg counts a testid once per collected DOM state — a count above 1 is normal, never "missing"').toBe(true)
    expect(results.map((r) => r.code)).toEqual(['present', 'present'])
  })

  test('CC-123.2 adversarial: a documented name against a live element with NO text (nameOf → null) fails — null never passes', async () => {
    if (CHILD) return
    const { matchControls } = await loadParser()
    const results = matchControls([{ testid: 'transcribe-language-select', name: 'Auto-detect' }], fakeQuery({ 'transcribe-language-select': 1 }, { 'transcribe-language-select': null }))
    expect(results[0]?.ok, 'a nameless live element cannot carry the documented name — the leg must fail, not wave it through').toBe(false)
    expect(results[0]?.code).toBe('name-mismatch')
  })
})