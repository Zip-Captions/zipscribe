// CC-118.8 (L1, node): the unit-118 frozen-surface guard. The ⌘A/Esc/undo-scope
// work changed ZERO keyboard binding rows and ZERO history configuration:
//
//   • `git diff <develop-base>...HEAD` over src/ui/commands/registry.ts,
//     src/ui/commands/helpers/design-table.ts and tests/unit/commands/registry.test.ts
//     is EMPTY (no binding added/changed — including NO bindings for the new
//     removal actions, FR-118.6). Tiered doctrine (unit-112/304 anchor): the
//     diff leg runs wherever the develop base resolves; when its objects are
//     absent (shallow CI) a genuine CI checkout must be attested (never vacuous).
//   • The frozen FR-102 `temporal` configuration block in src/state/history.ts
//     (limit:150, partialize:{ project }, jumpable-by-absence, equality on the
//     project reference) is byte-present (exact substring of the committed
//     block) — the unit changed only WHICH dispatches record steps.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { isCiCheckoutContext } from '../intent/anchor-attestation'

const repoRoot = fileURLToPath(new URL('../../../', import.meta.url))

const KEYBOARD_FROZEN_PATHS = ['src/ui/commands/registry.ts', 'src/ui/commands/helpers/design-table.ts', 'tests/unit/commands/registry.test.ts']

function git(args: string[]): string {
  return execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' })
}

/** The develop diff base — origin/develop when present, else local develop. */
function developBase(): string | null {
  for (const candidate of ['origin/develop', 'develop']) {
    try {
      return git(['merge-base', candidate, 'HEAD']).trim()
    } catch {
      /* try the next spelling */
    }
  }
  return null
}

/** The frozen FR-102 temporal configuration block, VERBATIM (src/state/history.ts
 *  — the exact bytes committed under the FR-102.2 freeze). */
const FROZEN_TEMPORAL_BLOCK = `      {
        limit: ZUNDO_LIMIT,
        partialize: (state) => ({ project: state.project }),
        // Immer keeps subtree references for untouched slices — reference
        // equality IS "project unchanged" (UI-only/no-op commits stay
        // step-free, FR-102.2 \`undoable:false\` + no-op retime-all).
        equality: (a, b) => a.project === b.project,
      },`

describe('CC-118.8: the keyboard registry surface and the FR-102 history config stay byte-identical', () => {
  test('CC-118.8: the develop diff over registry.ts / design-table.ts / registry.test.ts is EMPTY (no binding rows added or changed — removal actions are NOT keyboard-bound)', () => {
    const base = developBase()
    if (base === null) {
      expect(isCiCheckoutContext(), 'no develop base resolves: the diff leg is only honest in a genuine CI checkout (shared Tier-B predicate)').toBe(true)
      return
    }
    const nameStatus = git(['diff', '--name-status', `${base}`, 'HEAD', '--', ...KEYBOARD_FROZEN_PATHS]).trim()
    expect(nameStatus, `unit-118 must not touch the frozen keyboard surface (empty diff required):\n${nameStatus}`).toBe('')
  })

  test('CC-118.8: the frozen FR-102 temporal configuration block is byte-present in src/state/history.ts (the unit moved dispatches, never the config)', () => {
    const history = readFileSync(`${repoRoot}src/state/history.ts`, 'utf8')
    expect(history, 'the frozen zundo block (limit/partialize/equality) is byte-identical to the FR-102.2 freeze').toContain(FROZEN_TEMPORAL_BLOCK)
    expect(history, 'the frozen limit stays 150 (its single home)').toContain('export const ZUNDO_LIMIT = 150 as const')
  })

  test('CC-118.8: the frozen Meta+A / Ctrl+A select-all rows are unchanged (id/keys/when) and the removal actions have NO keyboard bindings', async () => {
    const { getCommandBindings } = (await import('@ui/commands/registry')) as typeof import('@ui/commands/registry')
    const rows = getCommandBindings().filter((b) => b.id === 'transcript.select-all')
    expect(rows.map((b) => `${b.id}|${b.keys}|${b.when ?? ''}`).sort(), 'the frozen select-all binding rows are byte-identical').toEqual(['transcript.select-all|Ctrl+A|not-editing', 'transcript.select-all|Meta+A|not-editing'])
    for (const id of ['remove-media', 'remove-imported-captions', 'transcript.remove-imported-captions', 'project.remove-media']) {
      expect(getCommandBindings().some((b) => b.id === id), `no keyboard binding row exists for the removal action ${id} (FR-118.6 — explicit NON-keyboard menu items only)`).toBe(false)
    }
  })
})
