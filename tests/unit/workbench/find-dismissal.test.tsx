// CC-118.2 (L2, jsdom): Esc closes the find/search overlay (#66). The find
// overlay joins the unit-116 single-overlay model through the EXISTING
// `registerOverlayOpenReader` gate + the ALREADY-BOUND `overlay.close`
// (Escape, when: overlay-open) — NO new binding row (registry/test/design
// stay byte-identical, CC-118.8). While find is open Escape resolves to
// `overlay.close` (the `overlay-open` gate outranks `not-editing`), so
// `transcript.deselect` does NOT also fire — the selection survives. Opening
// find closes the header overlays and vice versa (single overlay).
// Mounting mirrors tests/unit/workbench (fake seams), with the editor
// transport attached so the real Transcript + registry bridge are live.
// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { Workbench } from '@ui/shell/Workbench'
import { dispatchCommand } from '@ui/commands/registry'
import { createJobsStore } from '@state/jobs'
import { createSettingsStore } from '@state/settings'
import { createIntakeService } from '@state/services/intake'
import { createStageController } from '../../../src/app/stage'
import { createTestApp } from '../editor/helpers/editor-app'
import { bulkBlocks, transcriptProject } from '../transcript/helpers/transcript-fixture'
import { createFakeImportService, createFakeModelCache, createFakeSettingsStorage, createProbingEngine } from './helpers/fake-engine'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

function pressEscape(): void {
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  })
}

interface Mounted {
  app: ReturnType<typeof createTestApp>['app']
  dispose(): void
}

async function mountShell(): Promise<Mounted> {
  const t = createTestApp({ project: transcriptProject(bulkBlocks(4)) })
  const engine = createProbingEngine()
  const jobs = createJobsStore({ engine, modelCache: createFakeModelCache() })
  const settings = await createSettingsStore({ storage: createFakeSettingsStorage().storage })
  const { service } = createFakeImportService()
  const intake = createIntakeService({ engine, jobs, project: t.app.project, importService: service })
  const stage = createStageController({ onAttachElement: () => undefined })
  act(() => {
    render(<Workbench jobs={jobs} settings={settings} project={t.app.project} intake={intake} transport={{ app: t.app, stage, rafs: t.rafs }} />)
  })
  return { app: t.app, dispose: () => t.app.dispose() }
}

function openFind(): void {
  act(() => {
    dispatchCommand('transcript.search-open')
  })
}

afterEach(() => {
  cleanup()
})

describe('CC-118.2 (L2): Esc closes the find overlay via the unit-116 overlay-dismissal path', () => {
  test('CC-118.2: Esc with the find box open closes find (RED-before: the search input stayed)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const m = await mountShell()
    try {
      openFind()
      expect(screen.getByTestId('transcript-search'), 'the find box is open').toBeInTheDocument()
      expect(m.app.editor.getState().searchOpen, 'the truth: searchOpen').toBe(true)
      pressEscape()
      expect(screen.queryByTestId('transcript-search'), 'Esc unmounts the find box').toBeNull()
      expect(m.app.editor.getState().searchOpen, 'searchOpen closed through the registry overlay.close path').toBe(false)
    } finally {
      m.dispose()
    }
  })

  test('CC-118.2: Esc from INSIDE the focused find input closes it (the measured #66 focus state)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const m = await mountShell()
    try {
      openFind()
      const input = screen.getByTestId('transcript-search-input') as HTMLInputElement
      act(() => {
        input.focus()
      })
      expect(document.activeElement, 'precondition: the query field has focus').toBe(input)
      pressEscape()
      expect(screen.queryByTestId('transcript-search'), 'Esc closes find even while the input holds focus').toBeNull()
      expect(document.activeElement, 'focus left the removed input (restored, never stranded on a dead node)').not.toBe(input)
    } finally {
      m.dispose()
    }
  })

  test('CC-118.2: transcript.deselect does NOT also fire while find is open (the overlay-open gate outranks not-editing)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const m = await mountShell()
    try {
      act(() => {
        m.app.editor.setSelection({ anchorBlockId: 'blk_p1', focusBlockId: 'blk_p2' })
      })
      openFind()
      pressEscape()
      expect(screen.queryByTestId('transcript-search'), 'find closed').toBeNull()
      expect(m.app.editor.getState().selection, 'the selection SURVIVES — deselect never ran (single dispatch)').toEqual({ anchorBlockId: 'blk_p1', focusBlockId: 'blk_p2' })
    } finally {
      m.dispose()
    }
  })

  test('CC-118.2: no overlay open ⇒ Esc still deselects (unit-116 failure case preserved)', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const m = await mountShell()
    try {
      act(() => {
        m.app.editor.setSelection({ anchorBlockId: 'blk_p1', focusBlockId: 'blk_p1' })
      })
      pressEscape()
      expect(m.app.editor.getState().selection, 'deselect keeps Escape when nothing is open').toEqual({ anchorBlockId: null, focusBlockId: null })
    } finally {
      m.dispose()
    }
  })

  test('CC-118.2: single overlay — opening find closes the Transcribe popover; opening the popover closes find', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const m = await mountShell()
    try {
      fireEvent.click(screen.getByTestId('transcribe-button'))
      expect(screen.getByTestId('transcribe-popover'), 'the popover is open').toBeInTheDocument()
      openFind()
      expect(screen.getByTestId('transcript-search'), 'find opened').toBeInTheDocument()
      expect(screen.queryByTestId('transcribe-popover'), 'opening find closed the popover (single overlay)').toBeNull()

      fireEvent.click(screen.getByTestId('transcribe-button'))
      expect(screen.getByTestId('transcribe-popover'), 'the popover re-opened').toBeInTheDocument()
      expect(screen.queryByTestId('transcript-search'), 'opening the popover closed find').toBeNull()
      expect(m.app.editor.getState().searchOpen).toBe(false)
    } finally {
      m.dispose()
    }
  })
})
