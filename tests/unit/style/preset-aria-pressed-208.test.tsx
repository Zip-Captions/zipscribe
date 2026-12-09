// CC-208.3 (L2, jsdom): the aria-pressed PIN for the Style preset cards
// (FR-208.3, issue #56 leg 3). Root-cause status: the issue measured
// `pressed: null` at HEAD 7819d70 (2026-11-26), but unit-117 (#64 defect 7)
// landed the selected-state exposure since — StyleTab.tsx:116-131: the
// APPLIED preset exposes aria-pressed="true" and only it (one truth source:
// `style-preset` sets project.style to the preset's COMPLETE patch, so
// "applied" = the preset shape matches, and a manual patch leaves the preset
// shape). This unit PINS that behavior; if the pin is red it is an honest
// finding (W2 CC-120.2 precedent), NOT a rebuild.
//
// Seam: same fake-app pattern as the CC-117.6 suite (preset-aria-pressed.test
// .tsx) — `app.dispatch` is the only style-change path, and the fake applies
// the REAL reducer transitions (state/commands/style.ts): `style-preset`
// replaces the whole style with the preset patch; `style-patch` merges the
// patch into the current style. The manual-patch leg drives the REAL Size %
// control (change + blur commits `style-patch`, the unit-102 coalescing rule).
// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { StyleTab } from '@ui/style/StyleTab'
import type { EditorApp } from '@state/history'
import type { CaptionStyle, Project } from '@engine/model'
import { CAPTION_PRESETS, PRESET_ORDER } from '@engine/style/presets'

const BASE_STYLE: CaptionStyle = {
  fontFamily: 'Inter',
  fontWeight: 400,
  fontSizePct: 4,
  textTransform: 'none',
  color: '#ffffff',
  highlightColor: '#4c8dff',
  outlineColor: '#0d0f12',
  outlineWidth: 0,
  backgroundOpacity: 0,
  position: 'bottom',
  marginVPct: 6,
  alignment: 'center',
  maxLinesPerBlock: 2,
  highlightMode: 'none',
  showSpeakerBar: false,
}

function makeApp(): EditorApp {
  const project: Project = {
    id: 'p',
    name: 'x',
    schemaVersion: 1,
    asset: { id: 'a', name: 'v.mp4', kind: 'video', container: 'mp4', audioCodec: 'aac', videoCodec: 'h264', duration: 120, width: 1920, height: 1080, fps: 30, fingerprint: { name: 'v', size: 1, durationMs: 120000, sampleHashes: ['a', 'b', 'c'] } },
    blocks: [],
    captionOrigin: 'none',
    translations: [],
    speakers: [],
    speakerSource: 'none',
    language: 'en',
    modelId: null,
    style: { ...BASE_STYLE },
    outputAspect: '16:9',
    transcription: 'none',
    updatedAt: 0,
  }
  const listeners = new Set<() => void>()
  return {
    project: { getState: () => ({ project }), subscribe: (l) => { listeners.add(l); return (): boolean => listeners.delete(l) } },
    dispatch: vi.fn(((id: string, payload: unknown): null => {
      if (id === 'style-preset') {
        const preset = CAPTION_PRESETS[(payload as { presetId: string }).presetId as keyof typeof CAPTION_PRESETS]
        if (preset !== undefined) {
          // The real `style-preset` reducer transition (state/commands/style.ts):
          // the whole style becomes the preset patch.
          project.style = structuredClone(preset.patch)
          listeners.forEach((l) => l())
        }
      } else if (id === 'style-patch') {
        // The real `style-patch` reducer transition: merge the defined-values
        // patch into the current style.
        const patch = (payload as { patch: Partial<CaptionStyle> }).patch
        project.style = { ...project.style, ...patch }
        listeners.forEach((l) => l())
      }
      return null
    })) as EditorApp['dispatch'],
  } as unknown as EditorApp
}

function pressed(id: string): string | null {
  return screen.getByTestId(`preset-${id}`).getAttribute('aria-pressed')
}

afterEach(cleanup)

describe('CC-208.3: aria-pressed pin (unit-117 semantics — pinned, not rebuilt)', () => {
  test('CC-208.3: clicking a preset presses its card and only it; the press moves between presets', () => {
    render(<StyleTab app={makeApp()} />)
    for (const id of PRESET_ORDER) {
      expect(pressed(id), 'a fresh project presses NO preset (style ≠ any patch)').toBe('false')
    }

    fireEvent.click(screen.getByTestId('preset-karaoke'))
    expect(pressed('karaoke'), 'the APPLIED preset is pressed').toBe('true')
    for (const id of PRESET_ORDER.filter((p) => p !== 'karaoke')) {
      expect(pressed(id), `only the applied preset is pressed — ${id} is not`).toBe('false')
    }

    // Non-vacuity: the press MOVES — the previous card must be unpressed.
    fireEvent.click(screen.getByTestId('preset-broadcast-box'))
    expect(pressed('broadcast-box'), 'the newly applied preset is pressed').toBe('true')
    expect(pressed('karaoke'), 'the previously applied preset is NOT pressed anymore').toBe('false')
  })

  test('CC-208.3: a manual style patch that breaks the preset shape clears the pressed state', () => {
    render(<StyleTab app={makeApp()} />)
    fireEvent.click(screen.getByTestId('preset-minimal'))
    expect(pressed('minimal'), 'sanity: the applied preset is pressed').toBe('true')

    // The REAL control: Size % commits `style-patch {fontSizePct}` on blur
    // (unit-102 coalescing rule). 12 leaves the minimal patch shape
    // (fontSizePct 4.0) — the one-truth-source rule must un-press it.
    const size = screen.getByLabelText('Size %')
    fireEvent.change(size, { target: { value: '12' } })
    fireEvent.blur(size)
    expect(pressed('minimal'), 'a manual patch leaves the preset shape — no card stays pressed').toBe('false')
    for (const id of PRESET_ORDER.filter((p) => p !== 'minimal')) {
      expect(pressed(id), 'the manual patch matches no other preset either').toBe('false')
    }
  })
})