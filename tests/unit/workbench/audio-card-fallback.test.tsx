// unit-119 (issue #65 residual 4 / FR-119.5 / [RULING] 2) — L2 (jsdom): the
// audio card's Sample rate / Channels rows. Genuinely-absent probe metadata
// must render the honest "Not reported by container" — NEVER a bare em-dash —
// and real metadata must keep rendering `<n> Hz` / `<n>` unchanged.
//
// RED-before at 6561c1d: Workbench.tsx:426,428 render a bare '—' for absent
// metadata (the m4a card showed "Sample rate —" / "Channels —" for a REAL
// file, because the probe never carried the fields — fixed at the engine by
// CC-119.5; this leg pins the honest COPY once they arrive). The frozen
// CC-107.8 degradation leg (tests/unit/audio-preview/audio-ui.test.tsx:66-71,
// `toContain('—')`) receives the ONE ruling-authorized replacement from the
// BUILDER — this new file is additive and leaves that frozen file untouched.
// SECURITY-03: names/numbers/testids only.
// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import type { MediaAsset } from '@engine/model'
import { mountWorkbench } from './helpers/mount'

function audioAsset(overrides: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: 'ASSET_119_audio',
    name: 'podcast.m4a',
    kind: 'audio',
    container: 'm4a',
    audioCodec: 'aac',
    videoCodec: null,
    duration: 121.44,
    width: 0,
    height: 0,
    fps: 0,
    sampleRate: 44_100,
    channels: 1,
    fingerprint: { name: 'podcast.m4a', size: 4096, durationMs: 121_440, sampleHashes: ['a', 'b', 'c'] },
    ...overrides,
  }
}

async function openMediaTab(): Promise<void> {
  const tab = await screen.findByTestId('tab-media')
  tab.dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

/** The `<dd>` value paired with the `<dt>` row of the given label. */
function rowValue(card: HTMLElement, label: string): string {
  const dt = Array.from(card.querySelectorAll('dt')).find((el) => (el.textContent ?? '').trim() === label)
  if (dt === undefined) throw new Error(`row "${label}" not found on the media card`)
  return (dt.nextElementSibling?.textContent ?? '').trim()
}

afterEach(cleanup)

describe('CC-119.6: genuinely-absent audio metadata renders the honest copy, never a bare em-dash', () => {
  test('CC-119.6: absent sampleRate/channels render "Not reported by container" on BOTH rows — never a bare —', async () => {
    await mountWorkbench({ project: { asset: audioAsset({ sampleRate: undefined, channels: undefined }) } })
    await openMediaTab()
    const card = await screen.findByTestId('media-asset-card')
    expect(rowValue(card, 'Sample rate'), 'honest copy, never a bare em-dash').toBe('Not reported by container')
    expect(rowValue(card, 'Channels'), 'honest copy, never a bare em-dash').toBe('Not reported by container')
  })

  test('CC-119.6: real metadata still renders `<n> Hz` / `<n>` (the fallback did not swallow the values)', async () => {
    await mountWorkbench({ project: { asset: audioAsset({ sampleRate: 48_000, channels: 2 }) } })
    await openMediaTab()
    const card = await screen.findByTestId('media-asset-card')
    expect(rowValue(card, 'Sample rate'), 'the real sample rate renders unchanged').toMatch(/48000\s*Hz/)
    expect(rowValue(card, 'Channels'), 'the real channel count renders unchanged').toBe('2')
  })
})