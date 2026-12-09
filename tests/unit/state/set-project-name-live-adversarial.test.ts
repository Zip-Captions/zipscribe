// ADVERSARY unit-122 (#95, FR-122.3/US-122.2) — the setProjectName guard
// attacked on the LIVE path. The test-author's suite (set-project-name-guard
// .test.ts) pins the SHELL store (`createProjectStore` in src/state/project.ts)
// and flags the editor-app composition's copy (history.ts) as a follow-up —
// but the editor-app slice IS the live surface: the UI's inline rename
// (Workbench.tsx), the e2e editor bridge (editor-bridge.ts:159) and the
// launch-queue (launch-queue.ts:70) ALL ride `createEditorApp`'s project
// slice. The builder guarded BOTH implementations with the shared static
// `warnRenameWithoutProject()`; these legs pin that the guard is real where
// it counts — the live path — and that nothing user-shaped leaks.
//
// Every leg is a GREEN PIN (all attacks HELD). HISTORY ACCOUNTING NOTE (for
// the unit report): FR-122.3's "no undo step" clause describes the GUARD's
// null path (which commits nothing — pinned in RN.1) and the name's lack of
// a dedicated history surface; the WITH-project rename has ALWAYS recorded
// one zundo step at HEAD (the project reference changes; `partialize` includes
// project) — the builder's commit block is byte-identical to HEAD (diff
// 61dabd7..478634a touches only the guard lines), and RN.4 pins that HEAD
// accounting verbatim (one commit, one step).
import { describe, expect, test, vi } from 'vitest'
import { createEditorApp } from '@state/history'
import { createProjectStore } from '@state/project'
import { createFakeClock } from '../../../src/test-support/fake-clock'
import { createFakeRafs } from '../editor/helpers/fake-rafs'
import { sampleProject } from '../editor/helpers/fixture-project'
import { timelineBlocks } from '../timeline/helpers/timeline-fixture'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

/** SECURITY-03 canary: a name shaped like transcript content. It may NEVER
 *  appear in any console output on the guarded paths. */
const CANARY = 'zipscribe-canary-9f4c1e77-transcript-secret'

function liveAppWithoutProject() {
  // The production composition root omits initialProject — projects arrive
  // via createProject; a pre-intake app carries project === null (the exact
  // shape the guarded null path exists for).
  return createEditorApp({ clock: createFakeClock(1_730_000_000_000), rafs: createFakeRafs(0) })
}

describe('ADVERSE-122: setProjectName guard on the LIVE path (the editor-app slice the UI/e2e/launch-queue ride)', () => {
  test('ADVERSE-122.11: the guard FIRES on the live path — a null-project rename on createEditorApp\'s project slice warns (statically), changes no state, throws nothing and adds no history step', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const app = liveAppWithoutProject()
    expect(app.project.getState().project, 'precondition: the live app has no project open').toBeNull()
    let notifications = 0
    const unsubscribe = app.project.subscribe(() => {
      notifications += 1
    })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    let calls: Array<unknown[]> = []
    try {
      expect(() => app.project.setProjectName('x'), 'the guarded null path never throws').not.toThrow()
      calls = [...warn.mock.calls]
    } finally {
      warn.mockRestore()
      unsubscribe()
    }
    expect(calls.length, 'the live path warns — the silent no-op is dev-visible (US-122.2)').toBeGreaterThan(0)
    for (const call of calls) {
      const message = call.map((arg) => String(arg)).join(' ')
      expect(message, 'SECURITY-03: the warning is STATIC — the name is never interpolated').not.toContain('x')
    }
    expect(app.project.getState().project, 'no state change — still no project').toBeNull()
    expect(notifications, 'no commit — the null path never touches the store').toBe(0)
    expect(app.history.undoCount(), 'FR-122.4: the guard adds no undo step').toBe(0)
  })

  test('ADVERSE-122.12: BOTH setProjectName implementations share the guard — the shell store AND the editor-app slice each warn on the null path (the pair, not just one)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const shell = createProjectStore({ clock: createFakeClock(1_730_000_000_000) })
    const live = liveAppWithoutProject()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(shell.getState().project).toBeNull()
      shell.setProjectName(CANARY)
      const afterShell = warn.mock.calls.length
      expect(afterShell, 'the shell store (project.ts) warns').toBeGreaterThan(0)
      live.project.setProjectName(CANARY)
      const afterLive = warn.mock.calls.length
      expect(afterLive, 'the editor-app slice (history.ts — the LIVE path) warns too').toBeGreaterThan(afterShell)
    } finally {
      warn.mockRestore()
    }
    expect(live.project.getState().project, 'neither null path committed').toBeNull()
  })

  test('ADVERSE-122.13: SECURITY-03 canary — a canary rename name appears NOWHERE in ANY console channel on the guarded paths (the warning is static; the name never rides a log)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const channels = ['warn', 'error', 'log', 'info', 'debug'] as const
    const spies = channels.map((channel) => vi.spyOn(console, channel).mockImplementation(() => undefined))
    const shell = createProjectStore({ clock: createFakeClock(1_730_000_000_000) })
    const live = liveAppWithoutProject()
    try {
      shell.setProjectName(CANARY)
      live.project.setProjectName(CANARY)
      const allCalls = spies.flatMap((spy) => [...spy.mock.calls])
      expect(allCalls.length, 'precondition: the guard fired (a silent run would make this vacuous)').toBeGreaterThan(0)
      for (const call of allCalls) {
        const rendered = call.map((arg) => String(arg)).join(' ')
        expect(rendered, 'SECURITY-03: the canary name never reaches any console channel').not.toContain(CANARY)
      }
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
  })

  test('ADVERSE-122.14: with a project open the LIVE path behaves exactly as HEAD — rename + updatedAt, no warning, exactly one commit, the pre-existing one-step zundo accounting (the guard is additive, the commit block byte-identical)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const clock = createFakeClock(1_730_000_000_000)
    const app = createEditorApp({ clock, rafs: createFakeRafs(0), initialProject: sampleProject({ blocks: timelineBlocks() }) })
    const before = app.project.getState().project
    if (before === null) throw new Error('precondition: the seeded project must be open')
    clock.advance(1_000)
    let notifications = 0
    const unsubscribe = app.project.subscribe(() => {
      notifications += 1
    })
    const undoBefore = app.history.undoCount()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      app.project.setProjectName('renamed')
    } finally {
      const calls = [...warn.mock.calls]
      warn.mockRestore()
      unsubscribe()
      expect(calls, 'the with-project path stays warning-free').toHaveLength(0)
    }
    const after = app.project.getState().project
    expect(after, 'the rename lands').not.toBeNull()
    expect(after?.name, 'the name is the handed one').toBe('renamed')
    expect(after?.updatedAt, 'updatedAt refreshes through the existing commit').toBe(clock.now())
    expect(after?.updatedAt, 'the refresh is observable (not a same-tick no-op)').not.toBe(before.updatedAt)
    expect(notifications, 'exactly ONE commit — the existing path, byte-behavior-identical').toBe(1)
    // HEAD accounting (measured, not assumed): the project reference changes,
    // zundo's partialize includes project → ONE recorded step. The builder's
    // diff touches only the guard lines — this is unchanged HEAD behavior.
    expect(app.history.undoCount() - undoBefore, 'the rename carries the PRE-EXISTING one-step zundo accounting (unchanged by the guard)').toBe(1)
  })
})