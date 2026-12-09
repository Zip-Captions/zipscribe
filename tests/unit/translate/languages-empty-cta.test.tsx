// CC-123.3 (L2, jsdom): the Languages empty state becomes ACTIONABLE (#49
// failure-2, FR-123.4) — the frozen honest copy stays, and a new CTA
// `languages-open-transcribe` renders ONLY in the empty branch
// (`resolvedSource === null && tracked.length === 0`) and fires the additive
// `onOpenTranscribe` callback. Unit level proves the callback contract; the
// popover itself is Workbench state, proven at L5 in
// e2e/docs/discoverability.spec.ts. The non-empty branches are pinned
// UNCHANGED (languages-add / languages-source / the FR-112.4 track truth).
// Harness mirrors the frozen tests/unit/translate/languages-section*.test.tsx
// (createTestApp + jobs store + fake translation engine + redaction spy).
// RED until the builder ships the CTA + the prop. Self-skips under the
// gates-scaffold child run.
// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import { createTestApp } from '../editor/helpers/editor-app'
import { createFakeTranslationEngine } from '../editor/helpers/fake-export-port'
import { createFakeModelCache, createProbingEngine } from '../workbench/helpers/fake-engine'
import { createJobsStore } from '@state/jobs'
import { block, sampleProject, speaker, word } from '../editor/helpers/fixture-project'
import { installDomStubs } from '../transcript/helpers/dom-stubs'
import { LanguagesSection } from '@ui/translate/LanguagesSection'
import type { LanguagesSectionProps } from '@ui/translate/LanguagesSection'
import { createRedactionSpy } from '../../../src/test-support/redaction'
import type { Project, TranslationTrack } from '@engine/model@104'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'

const SPEAKERS = [speaker('SPK_1', 'Speaker 1', '#4c8dff')]
const BLOCKS = [block('b1', 0, 2, 'SPK_1', [word('alpha', 0, 1)]), block('b2', 3, 5, 'SPK_1', [word('beta', 3, 4)])]
const ES_TRACK: TranslationTrack = { language: 'es', origin: 'imported', engine: null, entries: {} }

function project(overrides: Partial<Project> = {}): Project {
  return sampleProject({ speakers: SPEAKERS.map((s) => ({ ...s })), blocks: BLOCKS.map((b) => ({ ...b, words: b.words.map((w) => ({ ...w })) })), ...overrides })
}

let DISPOSE: (() => void) | null = null

// unit-123 (FR-123.4): `onOpenTranscribe` is the ADDITIVE prop the builder
// adds to LanguagesSectionProps (wired at Workbench.tsx:1810 to
// setPopoverOpen(true)). The cast keeps this file honest while the prop is
// not yet declared on the interface.
type LanguagesWithCta = LanguagesSectionProps & { onOpenTranscribe?: () => void }

function mount(proj: Project, onOpenTranscribe?: () => void): void {
  installDomStubs()
  const t = createTestApp({ project: proj })
  const jobs = createJobsStore({ engine: createProbingEngine(), modelCache: createFakeModelCache(), translation: { engine: createFakeTranslationEngine({ available: ['es', 'fr'] }), editorApp: t.app } })
  const props: LanguagesWithCta = { app: t.app, jobs, onOpenTranscribe }
  act(() => {
    render(<LanguagesSection {...(props as unknown as LanguagesSectionProps)} />)
  })
  DISPOSE = () => t.app.dispose()
}

const cta = (): HTMLElement | null => document.querySelector('[data-testid="languages-open-transcribe"]')

afterEach(() => {
  cleanup()
  DISPOSE?.()
  DISPOSE = null
})

describe('CC-123.3: the Languages empty state is actionable (#49 failure-2)', () => {
  test('CC-123.3: the empty branch renders the CTA `languages-open-transcribe` beside the frozen honest copy', async () => {
    if (CHILD) return
    const spy = createRedactionSpy()
    mount(project({ language: null, translations: [] }))
    await act(async () => {})
    const empty = document.querySelector('.lang-empty')
    expect(empty?.textContent ?? '', 'the frozen honest copy stays (FR-123.4 keeps the copy family)').toContain('Transcribe or set a source language')
    const button = cta()
    expect(button, 'the actionable CTA renders in the empty branch — users must not read "feature missing"').not.toBeNull()
    expect(button?.tagName, 'the CTA is a button').toBe('BUTTON')
    spy.restore()
  })

  test('CC-123.3: clicking the empty-state CTA fires the additive open-transcribe callback (the popover wiring contract)', async () => {
    if (CHILD) return
    const spy = createRedactionSpy()
    let opened = 0
    mount(
      project({ language: null, translations: [] }),
      () => {
        opened += 1
      },
    )
    await act(async () => {})
    const button = cta()
    expect(button, 'the CTA renders').not.toBeNull()
    act(() => button?.click())
    expect(opened, 'the click reaches the Workbench popover wiring (setPopoverOpen(true) at L5)').toBe(1)
    spy.restore()
  })

  test('CC-123.3: the non-empty branch renders NO CTA and keeps languages-add / languages-source unchanged', async () => {
    if (CHILD) return
    const spy = createRedactionSpy()
    mount(
      project({ language: 'en', translations: [] }),
      () => undefined,
    )
    await act(async () => {})
    expect(cta(), 'no CTA once a source language exists').toBeNull()
    expect(document.querySelector('[data-testid="languages-add"]'), 'the Add affordance is unchanged').not.toBeNull()
    const source = document.querySelector('[data-testid="languages-source"]') as HTMLElement | null
    expect(source, 'the source language row is unchanged').not.toBeNull()
    expect(source?.getAttribute('data-language'), 'the source tag still rides the project language').toBe('en')
    spy.restore()
  })

  test('CC-123.3: tracks without a source language also suppress the CTA — the empty branch is `resolvedSource === null && tracked.length === 0` exactly', async () => {
    if (CHILD) return
    const spy = createRedactionSpy()
    mount(
      project({ language: null, translations: [ES_TRACK] }),
      () => undefined,
    )
    await act(async () => {})
    expect(cta(), 'an imported track beats the transcribe-only empty state (frozen FR-112.4 truth)').toBeNull()
    expect(document.querySelector('[data-testid="languages-row"]'), 'the imported track still renders').not.toBeNull()
    spy.restore()
  })
})