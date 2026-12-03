// unit-117 (#64, L2 jsdom): the Style preset cards must expose their pressed
// state (#64 defect 7: "Style preset buttons — no pressed/selected state
// after click, aria-pressed null"). The applied preset's card carries
// aria-pressed="true" and ONLY it (the others stay "false" — a toggle-group
// contract, not a stuck-true button set). Non-vacuity per the spec: applying
// another preset reddens the test that expects the prior card unpressed.
//
// Seam: `app.dispatch('style-preset', …)` is the only way the style changes
// here, and the REAL reducer sets project.style = the preset patch
// (state/commands/style.ts) — the fake below applies the same public
// transition and notifies the store subscribers, exactly as the real
// EditorApp does.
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
      }
      return null
    })) as EditorApp['dispatch'],
  } as unknown as EditorApp
}

function pressed(id: string): string | null {
  return screen.getByTestId(`preset-${id}`).getAttribute('aria-pressed')
}

afterEach(cleanup)

describe('CC-117.6: the applied Style preset card is aria-pressed (and only it)', () => {
  test('CC-117.6: applying a preset presses its card only; applying another moves the press (non-vacuity)', () => {
    render(<StyleTab app={makeApp()} />)
    for (const id of PRESET_ORDER) {
      expect(pressed(id), `a fresh project presses NO preset (style ≠ any patch)`).toBe('false')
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
})
