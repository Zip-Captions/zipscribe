// unit-123 (FR-123.2/FR-123.3, #49 defect-1) — the doc-lint contract for
// `docs/user-guide.md`, shared by BOTH runners: the L1 suite
// (tests/unit/docs/user-guide-parser.test.ts) drives these PURE functions
// with fixture markdown + fake queries (the falsification: a nonexistent
// testid or a wrong accessible name must FAIL), and the L5 leg
// (e2e/docs/user-guide.spec.ts) supplies the real live-DOM query collected
// across the app's traversal states. NO DOM lives in this module — the
// matcher takes an injectable query interface (FR-123.2 "parser purity").
//
// Contract (pinned by the frozen L1 tests — do not reshape):
// - `parseUserGuide` extracts the ONE ```controls fence (`testid|name` per
//   line, the name optional; split on the FIRST `|`), throws unless exactly
//   one fence exists, and throws with the line number on an invalid testid;
//   it also scans the prose OUTSIDE every fence for `data-testid`-shaped
//   tokens and returns the ones absent from the controls block, deduped.
// - `matchControls` maps entries × query → `{ testid, ok, code }` with codes
//   `testid-missing` (count === 0), `name-mismatch` (the documented name is
//   not contained in the live element's text) and `present`.

export interface GuideControlEntry {
  testid: string
  /** The documented accessible name — `null` for a nameless entry (passes on existence alone). */
  name: string | null
}

export interface GuideParse {
  /** Controls-block entries, in document order. */
  entries: readonly GuideControlEntry[]
  /** `data-testid`-shaped prose tokens NOT listed in the controls block (deduped, first-seen order). */
  unlistedProseTokens: readonly string[]
}

/** The injectable query interface — L1 drives it with fakes, the e2e leg with the real DOM. */
export interface ControlQuery {
  /** How many elements carry this testid in the collected DOM. */
  count(testid: string): number
  /** The element's accessible name / text for this testid (null when the element carries no text). */
  nameOf(testid: string): string | null
}

export interface ControlMatch {
  testid: string
  ok: boolean
  code: string
}

/** A controls-block testid: a letter, then letters/digits/underscore/hyphen (the DOM's own testid vocabulary). */
const TESTID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/

/** A `data-testid`-shaped token in prose — quoted or bare, `=` with optional spaces. */
const PROSE_TOKEN_PATTERN = /data-testid\s*=\s*["'`]?([A-Za-z][A-Za-z0-9_-]*)["'`]?/g

const CONTROLS_FENCE = 'controls'

/**
 * Parse the guide markdown: exactly one ```controls fence is required (zero
 * or multiple throw), each of its non-empty lines is `testid|name` (the name
 * optional; split on the first `|`), and an invalid testid throws WITH the
 * markdown line number. Prose outside every fence is scanned for
 * `data-testid`-shaped tokens; the ones the controls block does not list are
 * returned deduped (FR-123.2 — the guide may not mention a control it has
 * not declared).
 */
export function parseUserGuide(markdown: string): GuideParse {
  const lines = markdown.split('\n')
  const entries: GuideControlEntry[] = []
  const proseTokens: string[] = []
  const listed = new Set<string>()
  let controlsFences = 0
  let inFence = false
  let fenceIsControls = false

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    const trimmed = line.trim()

    if (!inFence && trimmed.startsWith('```')) {
      inFence = true
      fenceIsControls = trimmed.slice(3).trim() === CONTROLS_FENCE
      if (fenceIsControls) controlsFences += 1
      continue
    }
    if (inFence && trimmed.startsWith('```')) {
      inFence = false
      fenceIsControls = false
      continue
    }
    if (inFence) {
      if (!fenceIsControls || trimmed === '') continue
      const bar = trimmed.indexOf('|')
      const testid = bar === -1 ? trimmed : trimmed.slice(0, bar)
      if (!TESTID_PATTERN.test(testid)) {
        throw new Error(`user guide: controls block line ${String(index + 1)} — invalid testid "${testid}" (expected /^[A-Za-z][A-Za-z0-9_-]*$/)`)
      }
      const name = bar === -1 ? null : trimmed.slice(bar + 1)
      entries.push({ testid, name: name === null || name === '' ? null : name })
      listed.add(testid)
      continue
    }

    // Prose (outside every fence): collect the data-testid-shaped tokens in
    // first-seen order; the listed filter runs AFTER the whole document was
    // scanned (prose may precede the controls fence).
    for (const match of line.matchAll(PROSE_TOKEN_PATTERN)) {
      const token = match[1]
      if (token === undefined || proseTokens.includes(token)) continue
      proseTokens.push(token)
    }
  }

  if (inFence) {
    throw new Error(`user guide: unterminated code fence — the controls contract requires balanced fences`)
  }
  if (controlsFences !== 1) {
    throw new Error(`user guide: expected exactly one \`\`\`${CONTROLS_FENCE} fence, found ${String(controlsFences)}`)
  }

  return { entries, unlistedProseTokens: proseTokens.filter((token) => !listed.has(token)) }
}

/**
 * Match the parsed entries against an injectable query (the leg's live-DOM
 * snapshot, or an L1 fake). Falsifiable by construction (FR-123.3): an entry
 * naming a testid the query cannot find fails with `testid-missing`; an entry
 * whose documented name is not CONTAINED in the live element's name fails
 * with `name-mismatch`; everything else is `present`. The leg never weakens
 * this — a documented control that vanishes fails the run.
 */
export function matchControls(entries: readonly GuideControlEntry[], query: ControlQuery): readonly ControlMatch[] {
  return entries.map((entry) => {
    if (query.count(entry.testid) === 0) {
      return { testid: entry.testid, ok: false, code: 'testid-missing' }
    }
    if (entry.name === null) {
      return { testid: entry.testid, ok: true, code: 'present' }
    }
    const live = query.nameOf(entry.testid)
    if (live === null || !live.includes(entry.name)) {
      return { testid: entry.testid, ok: false, code: 'name-mismatch' }
    }
    return { testid: entry.testid, ok: true, code: 'present' }
  })
}