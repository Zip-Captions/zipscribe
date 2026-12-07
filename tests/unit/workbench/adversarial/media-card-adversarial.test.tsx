// ADVERSARY unit-119 — the media card's fallback-copy boundary.
//
// [RULING] 2 moved the audio card's Sample rate / Channels fallback from a
// bare em-dash to the honest "Not reported by container" — and explicitly left
// the CODEC-row em-dashes (`audioCodec ?? '—'`, `videoCodec ?? '—'`) untouched
// and the video card unaffected. These legs attack the boundary from the
// mutation side: a mutant that broadens the replacement swallows a codec row,
// a mutant that uses a LOOSE copy ("Not reported by container (approx)")
// passes toContain but fails these exact-string legs, a mutant that flips the
// video card's rows reddens the unaffected leg. The falsy-but-defined 0 edge
// is RECORDED here (the === undefined check renders a reported 0 as a value —
// honest: the container DID report it; real decodable probes never report 0).
// SECURITY-03: names/numbers/testids only.
// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react'
import { afterEach, describe, expect, test } from 'vitest'
import type { MediaAsset } from '@engine/model'
import { mountWorkbench } from '../helpers/mount'

const HONEST_COPY = 'Not reported by container'

function audioAsset(overrides: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: 'ASSET_119adv_audio',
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

function videoAsset(overrides: Partial<MediaAsset> = {}): MediaAsset {
  return {
    id: 'ASSET_119adv_video',
    name: 'speech-2min.mp4',
    kind: 'video',
    container: 'mp4',
    audioCodec: 'aac',
    videoCodec: 'avc1',
    duration: 121.44,
    width: 1280,
    height: 720,
    fps: 25,
    fingerprint: { name: 'speech-2min.mp4', size: 2_000_000, durationMs: 121_440, sampleHashes: ['h1', 'h2', 'h3'] },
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

function rowLabels(card: HTMLElement): string[] {
  return Array.from(card.querySelectorAll('dt')).map((el) => (el.textContent ?? '').trim())
}

afterEach(cleanup)

describe('ADVERSE 119.9: the codec-row em-dashes are OUT OF SCOPE — byte-preserved', () => {
  test('ADVERSE 119.9: a null audioCodec STILL renders the em-dash on the Audio row while the metadata rows carry the honest copy', async () => {
    await mountWorkbench({ project: { asset: audioAsset({ audioCodec: null, sampleRate: undefined, channels: undefined }) } })
    await openMediaTab()
    const card = await screen.findByTestId('media-asset-card')
    expect(rowValue(card, 'Audio'), 'the codec-row em-dash is untouched ([RULING] 2 out-of-scope)').toBe('—')
    expect(rowValue(card, 'Sample rate'), 'the metadata rows carry the honest copy (EXACT string — a loose mutant fails)').toBe(HONEST_COPY)
    expect(rowValue(card, 'Channels'), 'the metadata rows carry the honest copy (EXACT string)').toBe(HONEST_COPY)
  })

  test('ADVERSE 119.9: a null videoCodec STILL renders the em-dash on the video card', async () => {
    await mountWorkbench({ project: { asset: videoAsset({ videoCodec: null }) } })
    await openMediaTab()
    const card = await screen.findByTestId('media-asset-card')
    expect(rowValue(card, 'Video'), 'the codec-row em-dash is untouched ([RULING] 2 out-of-scope)').toBe('—')
  })
})

describe('ADVERSE 119.10: the video card is UNAFFECTED by the audio-card change', () => {
  test('ADVERSE 119.10: the video card keeps its frozen row set — no Sample rate/Channels rows, no honest copy, real resolution/fps', async () => {
    // Even when a video asset CARRIES the metadata fields, the video card
    // never renders them (the rows are audio-kind-gated) — and the honest
    // copy never appears on a video card.
    await mountWorkbench({ project: { asset: videoAsset({ sampleRate: 48_000, channels: 2 }) } })
    await openMediaTab()
    const card = await screen.findByTestId('media-asset-card')
    expect(rowLabels(card), 'the video card row set is byte-frozen (unit-107)').toEqual(['Duration', 'Container', 'Audio', 'Video', 'Resolution'])
    expect(card.textContent ?? '', 'the honest copy never appears on a video card').not.toContain(HONEST_COPY)
    expect(rowValue(card, 'Resolution'), 'the resolution/fps row renders real values').toBe('1280×720 · 25 fps')
  })
})

describe('ADVERSE 119.11: row independence — one metadata row absent never swallows the other', () => {
  test('ADVERSE 119.11: sampleRate present + channels absent renders "44100 Hz" + the honest copy (and the mirror)', async () => {
    await mountWorkbench({ project: { asset: audioAsset({ sampleRate: 44_100, channels: undefined }) } })
    await openMediaTab()
    let card = await screen.findByTestId('media-asset-card')
    expect(rowValue(card, 'Sample rate'), 'the present value renders unchanged').toBe('44100 Hz')
    expect(rowValue(card, 'Channels'), 'the absent row alone carries the honest copy').toBe(HONEST_COPY)

    cleanup()
    await mountWorkbench({ project: { asset: audioAsset({ sampleRate: undefined, channels: 2 }) } })
    await openMediaTab()
    card = await screen.findByTestId('media-asset-card')
    expect(rowValue(card, 'Sample rate'), 'the mirror: absent row alone carries the honest copy').toBe(HONEST_COPY)
    expect(rowValue(card, 'Channels'), 'the mirror: present value renders unchanged').toBe('2')
  })
})

describe('ADVERSE 119.12: the falsy-but-defined 0 edge — RECORDED behavior (a reported 0 renders as a value)', () => {
  test('ADVERSE 119.12: sampleRate 0 / channels 0 render "0 Hz" / "0" — the === undefined check is faithful, never a silent fallback', async () => {
    // Judgment per the attack brief: real probes never report 0 for decodable
    // audio (mediabunny awaits the track's geometry; the ffmpeg entry carries
    // the transcode geometry), so 0 is unreachable in production — but the
    // card must stay HONEST about whatever the probe carried: a reported 0 is
    // a value, not an absence. This leg records that; a `||`-coalescing
    // mutant (0 → fallback copy) reddens it.
    await mountWorkbench({ project: { asset: audioAsset({ sampleRate: 0, channels: 0 }) } })
    await openMediaTab()
    const card = await screen.findByTestId('media-asset-card')
    expect(rowValue(card, 'Sample rate'), 'a reported 0 is a VALUE, not an absence').toBe('0 Hz')
    expect(rowValue(card, 'Channels'), 'a reported 0 is a VALUE, not an absence').toBe('0')
  })
})