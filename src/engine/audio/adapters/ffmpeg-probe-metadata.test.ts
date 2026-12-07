// unit-119 (issue #65 residual 3 / FR-119.4) — L1 adapter guard: the ffmpeg
// fallback adapter must set the OPTIONAL probe metadata fields from the
// conversion entry it ALREADY destructures (ffmpeg.ts:210 `const { sampleRate,
// channels, frames, data } = entry`). RED-before at 6561c1d: the probe
// (ffmpeg.ts:260-271) carries neither, so `buildAsset` can never propagate
// them and a real fallback-decoded file showed a bare em-dash on the card.
//
// The `@ffmpeg/ffmpeg` runtime is injected through the adapter's declared test
// seam (createFfmpeg/fetchCore) — the WAV parser, the probe shape and the
// transcode contract are the REAL production code. Mirrors the frozen
// ffmpeg.test.ts fake; `vi.resetModules()` clears the module-level conversion
// cache so each leg opens against a clean runtime. The new fields are OPTIONAL
// on DecodeProbe (FR-119.4), so this suite reads them through a wider
// structural type and COMPILES at 6561c1d while failing at runtime.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import type { DecodeProbe } from '../decode'
import type { FfmpegLike, OpenFfmpegOptions } from './ffmpeg'

/** A pcm_f32le RIFF/WAVE buffer — the exact shape the pinned core's transcode
 *  produces and `parseF32Wav` accepts (frozen ffmpeg.test.ts recipe). */
function wavBytes(channels: number, sampleRate: number, frames: number): Uint8Array {
  const bytes = new Uint8Array(44 + frames * channels * 4)
  const view = new DataView(bytes.buffer)
  const ascii = (at: number, text: string): void => {
    for (let index = 0; index < text.length; index++) bytes[at + index] = text.charCodeAt(index)
  }
  ascii(0, 'RIFF')
  view.setUint32(4, 36 + frames * channels * 4, true)
  ascii(8, 'WAVE')
  ascii(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 3, true) // IEEE float
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, (sampleRate * channels * 32) / 8, true)
  view.setUint16(32, (channels * 32) / 8, true)
  view.setUint16(34, 32, true)
  ascii(36, 'data')
  view.setUint32(40, frames * channels * 4, true)
  return bytes
}

function fakeFfmpeg(wav: Uint8Array): FfmpegLike {
  return {
    load: () => Promise.resolve(true),
    writeFile: () => Promise.resolve(true),
    exec: () => Promise.resolve(0),
    readFile: () => Promise.resolve(wav),
    deleteFile: () => Promise.resolve(true),
    terminate() {},
  }
}

function stubbedOptions(fake: FfmpegLike): OpenFfmpegOptions {
  return {
    createFfmpeg: () => Promise.resolve(fake),
    fetchCore: () => Promise.resolve({ ok: true, status: 200 }),
  }
}

const file = (bytes: Uint8Array): File => new File([new Uint8Array(bytes)], 'fixture', { type: 'application/octet-stream' })

async function freshAdapter(): Promise<typeof import('./ffmpeg')> {
  vi.resetModules()
  return import('./ffmpeg')
}

describe('CC-119.5: the ffmpeg adapter sets the optional probe metadata fields', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  test('CC-119.5: openFfmpeg carries the transcode sampleRate/channels into the probe (44 100 / 2)', async () => {
    const { openFfmpeg } = await freshAdapter()
    const fake = fakeFfmpeg(wavBytes(2, 44_100, 4096))
    const opened = await openFfmpeg(file(new Uint8Array([1, 2, 3])), { container: 'asf', codec: 'wmav2' }, stubbedOptions(fake))
    const probe = opened.probe as DecodeProbe & { sampleRate?: number; channels?: number }
    expect(probe.sampleRate, 'the adapter sets the optional probe sampleRate from the conversion entry').toBe(44_100)
    expect(probe.channels, 'the adapter sets the optional probe channels from the conversion entry').toBe(2)
    // The track already carried them at 6561c1d — the regression guard that the
    // builder's probe addition does not disturb the track contract.
    const track = opened.source.audioTracks()[0]
    expect(track?.sampleRate, 'the track sampleRate contract is unchanged').toBe(44_100)
    expect(track?.numberOfChannels, 'the track channels contract is unchanged').toBe(2)
  })
})
