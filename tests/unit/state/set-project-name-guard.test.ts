// CC-122.3 (L2): the `setProjectName` guard — FR-122.3 / US-122.2 (issue #95,
// the frozen-src follow-up from #93). `src/state/project.ts` `setProjectName`
// SILENTLY no-ops when `project === null` today (the root of the CC-204.8
// offline-autosave race hardened e2e-side in #93 — docs/spikes/
// 2026-12-02-frozen-e2e-flake-determinism-2.md, class 2). The unit's additive
// fix: an explicit dev-visible warning with a STATIC message (SECURITY-03:
// never interpolate the name or any user content), no state change, no throw;
// the with-project path stays byte-behavior-identical (rename + `updatedAt`
// via the existing setState; no warning; FR-122.4: the guard adds no undo
// step — name stays outside history as today).
//
// RED-before prediction (spec): the null-project warn leg is RED today (silent
// no-op — no warning fires); the with-project leg is a GREEN pin of today's
// behavior and must stay green after the fix.
//
// NOTE (orchestrator, for the report): the editor-app composition
// (`src/state/history.ts` project slice) carries its OWN `setProjectName`
// implementation with the same null no-op. The unit's Boundaries put the
// guard in `src/state/project.ts` only — the shell store is what these legs
// pin; the history.ts copy is a flagged follow-up, not a test target here.
import { describe, expect, test, vi } from 'vitest'
import { createProjectStore } from '@state/project'
import { createFakeClock } from '../../../src/test-support/fake-clock'
import { SAMPLE_ASSET } from '../editor/helpers/fixture-project'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

describe('CC-122.3: setProjectName guard (src/state/project.ts)', () => {
  test('CC-122.3: no project open → static dev-visible warning, no state change, no throw, no commit', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const store = createProjectStore({ clock: createFakeClock(1_730_000_000_000) })
    expect(store.getState().project, 'precondition: no project open').toBeNull()
    let notifications = 0
    const unsubscribe = store.subscribe(() => {
      notifications += 1
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let calls: Array<unknown[]> = []
    try {
      expect(() => store.setProjectName('x'), 'nothing throws on the guarded path').not.toThrow()
      calls = [...warn.mock.calls]
    } finally {
      warn.mockRestore()
      unsubscribe()
    }
    expect(calls.length, 'the silent no-op becomes a dev-visible warning (US-122.2)').toBeGreaterThan(0)
    for (const call of calls) {
      const message = call.map((arg) => String(arg)).join(' ')
      expect(message, 'SECURITY-03: the warning is STATIC — the name is never interpolated').not.toContain('x')
    }
    expect(store.getState().project, 'state unchanged: still no project').toBeNull()
    expect(notifications, 'no commit — FR-122.4: the guard adds no undo step (the null path never touches the store)').toBe(0)
  })

  test('CC-122.3: with a project open → rename + updatedAt refresh, no warning, exactly one commit (today-behavior pin)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const clock = createFakeClock(1_730_000_000_000)
    const store = createProjectStore({ clock })
    store.createProject(SAMPLE_ASSET)
    const before = store.getState().project
    if (before === null) throw new Error('precondition: createProject must install a project')
    clock.advance(1_000)
    let notifications = 0
    const unsubscribe = store.subscribe(() => {
      notifications += 1
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let calls: Array<unknown[]> = []
    try {
      store.setProjectName('renamed')
      calls = [...warn.mock.calls]
    } finally {
      warn.mockRestore()
      unsubscribe()
    }
    const after = store.getState().project
    expect(after, 'the rename lands').not.toBeNull()
    expect(after?.name, 'the name is the handed one').toBe('renamed')
    expect(after?.updatedAt, 'updatedAt refreshes through the existing setState').toBe(clock.now())
    expect(after?.updatedAt, 'the refresh is observable (not a same-tick no-op)').not.toBe(before.updatedAt)
    expect(calls.length, 'the with-project path stays warning-free').toBe(0)
    expect(notifications, 'exactly ONE commit — the existing setState path, byte-behavior-identical').toBe(1)
  })
})