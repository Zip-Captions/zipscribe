// ADVERSARY unit-123 — the Languages empty-state CTA under hostile edits
// (#49 failure-2, FR-123.4). The frozen suite pins the CTA's presence and
// its click contract on MOUNTED states; these legs attack the two holes a
// plausible wrong implementation leaves:
//   - the omitted-prop contract: frozen mounts (no `onOpenTranscribe`) click
//     the CTA — the optional call must not throw;
//   - live derivation: the CTA tracks the LIVE resolvedSource — stamping the
//     project language retires it, clearing it brings it back. A
//     mount-time snapshot of the empty branch would freeze the CTA in place
//     (or freeze it away) across store updates.
// Every leg is a green contract pin; every leg is additive — no existing
// file is touched. Harness mirrors the frozen languages-empty-cta suite.
// SECURITY-03: redaction spy on every leg; canned copy only.
// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createTestApp } from '../editor/helpers/editor-app'
import type { TestApp } from '../editor/helpers/editor-app'
import { createFakeTranslationEngine } from '../editor/helpers/fake-export-port'
import { createFakeModelCache, createProbingEngine } from '../workbench/helpers/fake-engine'
import { createJobsStore } from '@state/jobs'
import { block, sampleProject, speaker, word } from '../editor/helpers/fixture-project'
import { installDomStubs } from '../transcript/helpers/dom-stubs'
import { LanguagesSection } from '@ui/translate/LanguagesSection'
import type { LanguagesSectionProps } from '@ui/translate/LanguagesSection'
import { createRedactionSpy } from '../../../src/test-support/redaction'
import type { Project } from '@engine/model@104'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'

const SPEAKERS = [speaker('SPK_1', 'Speaker 1', '#4c8dff')]
const BLOCKS = [block('b1', 0, 2, 'SPK_1', [word('alpha', 0, 1)]), block('b2', 3, 5, 'SPK_1', [word('beta', 3, 4)])]

function project(overrides: Partial<Project> = {}): Project {
  return sampleProject({ speakers: SPEAKERS.map((s) => ({ ...s })), blocks: BLOCKS.map((b) => ({ ...b, words: b.words.map((w) => ({ ...w })) })), ...overrides })
}

let DISPOSE: (() => void) | null = null
let CURRENT_APP: TestApp | null = null

function mount(proj: Project, onOpenTranscribe?: () => void): void {
  installDomStubs()
  const t = createTestApp({ project: proj })
  const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache(), translation: { engine: createFakeTranslationEngine({ available: ['es', 'fr'] }), editorApp: t.app } })
  const props = { app: t.app, jobs, onOpenTranscribe } as unknown as LanguagesSectionProps
  act(() => {
    render(<LanguagesSection {...props} />)
  })
  CURRENT_APP = t.app
  DISPOSE = () => t.app.dispose()
}

const cta = (): HTMLElement | null => document.querySelector('[data-testid="languages-open-transcribe"]')

afterEach(() => {
  cleanup()
  DISPOSE?.()
  DISPOSE = null
  CURRENT_APP = null
})

describe('CC-123.3 adversarial: the CTA never throws on frozen mounts and tracks live state', () => {
  test('CC-123.3 adversarial: the omitted-prop contract — a frozen mount (no onOpenTranscribe) clicking the CTA does not throw', async () => {
    if (CHILD) return
    const redaction = createRedactionSpy()
    mount(project({ language: null, translations: [] }), undefined)
    await act(async () => {})
    const button = cta()
    expect(button, 'the CTA renders in the empty branch').not.toBeNull()
    // React re-throws event-handler errors via reportError → an `error`
    // event on window, NOT the act() call stack — capture both channels.
    const windowErrors: unknown[] = []
    const onError = (event: Event): void => windowErrors.push(event)
    window.addEventListener('error', onError)
    let threw: unknown = null
    try {
      act(() => button?.click())
    } catch (error) {
      threw = error
    }
    window.removeEventListener('error', onError)
    expect(threw, 'the optional call never throws on the frozen mounts that omit the prop').toBeNull()
    expect(windowErrors, 'and no error event escapes to window (a missing ?. would surface here)').toEqual([])
    expect(cta(), 'the empty state survives the no-op click').not.toBeNull()
    redaction.restore()
  })

  test('CC-123.3 adversarial: the CTA tracks the LIVE source language — stamping it retires the CTA, clearing it brings it back (no mount-time snapshot)', async () => {
    if (CHILD) return
    const redaction = createRedactionSpy()
    mount(project({ language: null, translations: [] }), () => undefined)
    await act(async () => {})
    expect(cta(), 'precondition: the empty branch shows the CTA').not.toBeNull()
    act(() => {
      CURRENT_APP?.applyWithoutHistory((draft) => {
        if (draft.project !== null) draft.project.language = 'es'
      })
    })
    expect(cta(), 'a source language now exists — the CTA must retire with the empty branch').toBeNull()
    expect(document.querySelector('[data-testid="languages-add"]'), 'the non-empty branch takes over').not.toBeNull()
    act(() => {
      CURRENT_APP?.applyWithoutHistory((draft) => {
        if (draft.project !== null) draft.project.language = null
      })
    })
    expect(cta(), 'the source clears — the empty branch returns WITH its CTA (live derivation, not a mount-time snapshot)').not.toBeNull()
    redaction.restore()
  })
})