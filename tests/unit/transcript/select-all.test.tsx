// CC-118.1 (L2, jsdom): ⌘A ("transcript.select-all", the frozen Meta+A/Ctrl+A
// rows) selects the FULL ordered project.blocks — every block, regardless of
// what the virtualizer currently mounts — via the useEditorCommands handler
// over the command registry (chord→binding resolution is registry-frozen; the
// binding rows themselves are byte-identical, CC-118.8). RED-before (issue
// #66): the endpoint-only selection predicate marked only anchor+focus
// (measured 2 of 12 rows), never the range between them.
// SECURITY-03: bulkBlocks synthetic words only; ids/counts asserted.
// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { dispatchCommand } from '@ui/commands/registry'
import { useEditorCommands } from '@ui/commands/useEditorCommands'
import type { EditorApp } from '@state/history'
import { createTestApp } from '../editor/helpers/editor-app'
import type { TestApp } from '../editor/helpers/editor-app'
import { bulkBlocks, transcriptProject } from './helpers/transcript-fixture'

const SPEC_TRANSCRIPT = '@ui/transcript/Transcript'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

/** The useEditorCommands mount point (the Workbench registers it in
 * production; here the hook owns the `transcript.select-all` handler exactly
 * like the shell does). */
function CommandHost({ app }: { app: EditorApp }): null {
  useEditorCommands(app)
  return null
}

async function mount(app: EditorApp, t: TestApp): Promise<void> {
  const { Transcript } = (await import(/* @vite-ignore */ SPEC_TRANSCRIPT)) as typeof import('@ui/transcript/Transcript')
  act(() => {
    render(
      <>
        <Transcript app={app} rafs={t.rafs} heightPx={480} />
        <CommandHost app={app} />
      </>,
    )
  })
}

function selectedRowIds(): string[] {
  return screen
    .getAllByTestId('transcript-row')
    .filter((row) => row.classList.contains('ts-row-selected') || row.getAttribute('aria-current') === 'true')
    .map((row) => row.getAttribute('data-block-id') ?? '')
}

afterEach(() => {
  cleanup()
})

describe('CC-118.1 (L2): ⌘A selects ALL blocks — the full ordered list, not the mounted window', () => {
  test('CC-118.1: select-all on a 12-block project selects all 12 block ids (RED-before: 2 of 12 — endpoints only)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const t = createTestApp({ project: transcriptProject(bulkBlocks(12)) })
    await mount(t.app, t)
    try {
      const rows = screen.getAllByTestId('transcript-row')
      expect(rows, 'non-vacuity: 12 block rows mounted (jsdom layoutless full list)').toHaveLength(12)
      expect(selectedRowIds(), 'nothing selected before the command').toEqual([])

      act(() => {
        dispatchCommand('transcript.select-all')
      })

      const { selection } = t.app.editor.getState()
      expect(selection.anchorBlockId, 'anchor = FIRST block of the full ordered list').toBe('blk_p0')
      expect(selection.focusBlockId, 'focus = LAST block of the full ordered list').toBe('blk_p11')
      expect(selectedRowIds().sort(), 'ALL 12 rows carry the selected state').toEqual(bulkBlocks(12).map((b) => b.id).sort())
    } finally {
      t.app.dispose()
    }
  })

  test('CC-118.1: non-vacuity vs a 1-block project — select-all yields exactly ONE selected row', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const t = createTestApp({ project: transcriptProject(bulkBlocks(1)) })
    await mount(t.app, t)
    try {
      act(() => {
        dispatchCommand('transcript.select-all')
      })
      const { selection } = t.app.editor.getState()
      expect(selection, 'single block: anchor === focus').toEqual({ anchorBlockId: 'blk_p0', focusBlockId: 'blk_p0' })
      expect(selectedRowIds(), 'exactly one selected row').toEqual(['blk_p0'])
    } finally {
      t.app.dispose()
    }
  })

  test('CC-118.1: the selection spans blocks the click never touched — a mid-list row is selected by the RANGE (the endpoint-only defect)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const t = createTestApp({ project: transcriptProject(bulkBlocks(12)) })
    await mount(t.app, t)
    try {
      act(() => {
        dispatchCommand('transcript.select-all')
      })
      const middle = screen.getAllByTestId('transcript-row').find((row) => row.getAttribute('data-block-id') === 'blk_p6')
      expect(middle, 'the middle row is mounted').toBeTruthy()
      expect(middle?.classList.contains('ts-row-selected'), 'a row between anchor and focus is selected (range, not endpoints)').toBe(true)
    } finally {
      t.app.dispose()
    }
  })

  test('CC-118.1: empty project — select-all is a no-op (selection stays empty, nothing throws)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const t = createTestApp({ project: transcriptProject([]) })
    await mount(t.app, t)
    try {
      expect(() => {
        act(() => {
          dispatchCommand('transcript.select-all')
        })
      }).not.toThrow()
      expect(t.app.editor.getState().selection, 'empty → no-op').toEqual({ anchorBlockId: null, focusBlockId: null })
    } finally {
      t.app.dispose()
    }
  })
})
