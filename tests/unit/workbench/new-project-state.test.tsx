// CC-113.3 + CC-113.5 (L2, jsdom, unit-113): component-level integrity of the
// New-project workspace and the interrupted-transcription affordance.
//
// (a) CC-113.3 / #58: pressing `new-project-button` must ACTIVATE a blank
// workspace — header 'Untitled project', NO stale asset card, and a
// blank-workspace intake affordance (the DropZone 'Choose file…' family).
// HEAD renders the previous project's header + card with no way in → RED.
// The mount carries the same caller glue src/App.tsx wires (onOpenProject →
// project.loadProject), so the FR-106.5 open seam the fix must reuse is live.
//
// (b) GREEN GUARD (pre-existing correct render): a genuinely project-less
// mount renders the blank-state copy — proving the "blank workspace" render
// itself works and (a)'s red is about ACTIVATION, not about missing CSS.
//
// (c) CC-113.5 / #70: a project row whose serialized project carries
// `transcription: 'partial'` must surface the coded interrupted status (the
// banner exists — green guard for its render) AND at least one
// resume/restart affordance (absent in HEAD → RED).
//
// SECURITY-03: every mount loads canary block text through the redaction spy;
// the assertions read names, counts, attributes and codes only.
// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, describe, expect, test } from 'vitest'
import { Workbench } from '@ui/shell/Workbench'
import { ProjectList } from '@ui/shell/ProjectList'
import { createJobsStore } from '@state/jobs'
import { createSettingsStore } from '@state/settings'
import { createEditorStore } from '@state/editor'
import { createEditorApp } from '@state/history'
import { createIntakeService } from '@state/services/intake'
import { createFakeClock } from '../../../src/test-support/fake-clock'
import { CANARY_MARKER, createRedactionSpy } from '../../../src/test-support/redaction'
import { createFakePersistenceService, createFakeTimers, makeProjectRow } from '../editor/helpers/fake-persistence'
import type { FakePersistenceService, FakeTimers } from '../editor/helpers/fake-persistence'
import { createFakeRafs } from '../editor/helpers/fake-rafs'
import { createFakeImportService, createFakeModelCache, createFakeSettingsStorage, createProbingEngine, MEDIA_ASSET } from './helpers/fake-engine'
import { sampleBlocks, sampleProject } from '../editor/helpers/fixture-project'
import type { Project } from '@engine/model@102'

let redaction: ReturnType<typeof createRedactionSpy>
afterEach(() => {
  cleanup()
  const verdict = redaction.settle()
  redaction.restore()
  expect(verdict.leaks, 'SECURITY-03: no canary content reached any console channel').toEqual([])
})

/** Canary project: block TEXT carries the marker; names/counts stay distinct. */
function canaryProject(id: string, overrides: Partial<Project> = {}): Project {
  const blocks = sampleBlocks().map((b, i) => (i === 0 ? { ...b, text: `${CANARY_MARKER} tail`, words: [{ text: CANARY_MARKER, start: b.start, end: b.start + 0.5 }, { text: 'tail', start: b.start + 0.5, end: b.end }] } : b))
  return sampleProject({ id, name: `Canary ${CANARY_MARKER.slice(0, 0)}Project A`, blocks, transcription: 'complete', ...overrides })
}

interface MountedShell {
  persistence: FakePersistenceService
  app: ReturnType<typeof createEditorApp>
}

/**
 * Workbench mount with the unit-106 persistence seam AND the slice-D caller
 * glue src/App.tsx owns: onOpenProject feeds the loaded project into the
 * editor-app ProjectStore (which implements loadProject — the reopen path the
 * FR-113.3 fix must reuse, no parallel seam).
 */
async function mountShell(seed?: (p: FakePersistenceService) => void): Promise<MountedShell> {
  redaction = createRedactionSpy()
  const persistence = createFakePersistenceService()
  seed?.(persistence)
  const engine = createProbingEngine(MEDIA_ASSET)
  const jobs = createJobsStore({ engine, modelCache: createFakeModelCache() })
  const { storage } = createFakeSettingsStorage()
  const settings = await createSettingsStore({ storage })
  const app = createEditorApp({ clock: createFakeClock(1_730_000_000_000), rafs: createFakeRafs(0) })
  const { service } = createFakeImportService()
  const intake = createIntakeService({ engine, jobs, project: app.project, importService: service })
  render(
    <Workbench
      jobs={jobs}
      settings={settings}
      project={app.project}
      intake={intake}
      persistence={persistence}
      onOpenProject={(_projectId, loaded) => {
        if (loaded !== null) app.project.loadProject?.(structuredClone(loaded.project))
      }}
    />,
  )
  return { persistence, app }
}

function headerName(): HTMLInputElement {
  return screen.getByTestId('project-name') as HTMLInputElement
}

describe('CC-113.3/CC-113.5 (L2, unit-113): New-project activation and interrupted-job affordance', () => {
  test('CC-113.3: clicking new-project-button activates a blank workspace — header Untitled, no stale card, intake affordance present', async () => {
    const { persistence, app } = await mountShell((p) => {
      p.rows.set('a', makeProjectRow('a', canaryProject('a')))
    })
    const user = userEvent.setup()
    app.project.createProject(MEDIA_ASSET)
    const beforeName = headerName().value
    expect(beforeName, 'precondition: project A is the active workspace (stale source for the bug)').not.toBe('')

    await user.click(screen.getByTestId('tab-media'))
    await user.click(screen.getByTestId('new-project-button'))

    // #58 RED legs: the created row never becomes the active workspace.
    await waitFor(
      () => expect(headerName().value, '#58: New project did not activate — the header still shows the previous project').toBe('Untitled project'),
      { timeout: 2_000 },
    )
    expect(screen.queryByTestId('media-asset-card'), '#58: the previous project still owns the stage — its asset card renders').toBeNull()
    const intakeControls = (screen.queryAllByTestId('drop-zone').length > 0 ? 1 : 0) + (screen.queryAllByTestId('media-intake-button').length > 0 ? 1 : 0)
    expect(intakeControls, '#58: the blank workspace offers no DropZone/Choose file… intake affordance').toBeGreaterThanOrEqual(1)
    expect(persistence.calls.createProjectRow.length, 'the row itself is created (the half that works today)').toBeGreaterThanOrEqual(1)
  })

  test('CC-113.3 (green guard): a genuinely project-less workspace renders the blank media copy', async () => {
    await mountShell()
    const user = userEvent.setup()
    await user.click(screen.getByTestId('tab-media'))
    expect(screen.getByText(/No media loaded/i), 'the blank-state copy renders when there is truly no project (the (a) red is about activation, not this render)').toBeTruthy()
    expect(screen.queryByTestId('media-asset-card')).toBeNull()
  })

  test('CC-113.5: a reopened partial project shows the coded interrupted banner AND a resume/restart affordance', async () => {
    redaction = createRedactionSpy()
    const persistence = createFakePersistenceService()
    persistence.rows.set('p1', makeProjectRow('p1', canaryProject('p1', { transcription: 'partial' })))
    const timers: FakeTimers = createFakeTimers()
    const editor = createEditorStore()
    const opens: string[] = []
    render(<ProjectList persistence={persistence} editor={editor} timers={timers} onOpen={(id) => opens.push(id)} />)
    const user = userEvent.setup()

    await user.click(await screen.findByTestId('project-open-p1'))
    expect(opens, 'the open seam fired').toEqual(['p1'])

    // Green guard: the coded status renders for transcription 'partial'
    // (copy is block-count only — SECURITY-03).
    const banner = await screen.findByTestId('interrupted-transcription')
    expect(banner.textContent, 'the banner carries a numeric kept-block count').toMatch(/\d+/)
    expect(banner.textContent).not.toContain(CANARY_MARKER)

    // RED leg: nothing lets the user resume or restart the interrupted job.
    const affordances = Array.from(document.querySelectorAll('[data-testid=interrupted-transcription] button, [data-testid=interrupted-transcription] a, button')).filter((el) => /resume|restart|re-run|retry|try again|transcribe again/i.test(`${el.textContent ?? ''} ${el.getAttribute('aria-label') ?? ''}`))
    expect(affordances.length, '#70: the interrupted status is a dead end — no resume/restart affordance exists').toBeGreaterThanOrEqual(1)
  })
})
