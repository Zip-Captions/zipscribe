// unit-119 (issue #65 residual 3 / FR-119.4) — L1 adapter guard: the
// mediabunny adapter must set the OPTIONAL probe metadata fields from the
// values it ALREADY awaits for the track (mediabunny.ts:136-137
// `getSampleRate()`/`getNumberOfChannels()`). RED-before at 6561c1d: the probe
// (mediabunny.ts:121-132) carries neither, so `buildAsset` can never propagate
// them and the m4a card fell back to a bare em-dash for a real AAC file.
//
// The `mediabunny` SDK boundary is the stubbed seam (AGENTS.md: SDK imports
// live only in adapters — the SDK is the mocked boundary); the REAL adapter is
// production code here. Mirrors the frozen mediabunny.test.ts fake shape. The
// new fields are OPTIONAL on DecodeProbe (FR-119.4), so this suite reads them
// through a wider structural type and COMPILES at 6561c1d while failing at
// runtime. Codes/numbers only — no SECURITY-03 surface.
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { openMediabunny } from './mediabunny'
import type { DecodeProbe } from '../decode'

interface SdkState {
  audio: { canDecode: boolean; codec: string; sampleRate: number; channels: number; metadataDuration?: number | null }
  disposed: number
}

const sdk = vi.hoisted((): SdkState => ({
  audio: { canDecode: true, codec: 'mp4a.40.2', sampleRate: 48_000, channels: 2 },
  disposed: 0,
}))

vi.mock('mediabunny', () => {
  class FakeAudioTrack {
    canDecode(): boolean {
      return sdk.audio.canDecode
    }
    getCodec(): string {
      return sdk.audio.codec
    }
    getSampleRate(): number {
      return sdk.audio.sampleRate
    }
    getNumberOfChannels(): number {
      return sdk.audio.channels
    }
    getDurationFromMetadata(): number | null {
      return sdk.audio.metadataDuration ?? null
    }
  }
  class Input {
    getPrimaryAudioTrack(): FakeAudioTrack {
      return new FakeAudioTrack()
    }
    getPrimaryVideoTrack(): null {
      return null
    }
    getMimeType(): string {
      return 'audio/mp4'
    }
    computeDuration(): number {
      return 30
    }
    getTracks(): { index: number }[] {
      return [{ index: 0 }]
    }
    getAudioTracks(): { index: number }[] {
      return [{ index: 0 }]
    }
    dispose(): void {
      sdk.disposed += 1
    }
  }
  return {
    ALL_FORMATS: { fake: true },
    BlobSource: class {
      readonly blob: unknown
      constructor(blob: unknown) {
        this.blob = blob
      }
    },
    AudioSampleSink: class {},
    Input,
  }
})

beforeEach(() => {
  sdk.audio = { canDecode: true, codec: 'mp4a.40.2', sampleRate: 48_000, channels: 2 }
  sdk.disposed = 0
})

describe('CC-119.5: the mediabunny adapter sets the optional probe metadata fields', () => {
  test('CC-119.5: openMediabunny carries the awaited track sampleRate/channels into the probe (48 000 / 2)', async () => {
    const opened = await openMediabunny(new Blob([new Uint8Array(64)]))
    const probe = opened.probe as DecodeProbe & { sampleRate?: number; channels?: number }
    expect(probe.sampleRate, 'the adapter sets the optional probe sampleRate from the awaited track value').toBe(48_000)
    expect(probe.channels, 'the adapter sets the optional probe channels from the awaited track value').toBe(2)
    // The track already carried them at 6561c1d — the regression guard that the
    // builder's probe addition does not disturb the track contract.
    const track = opened.source.audioTracks()[0]
    expect(track?.sampleRate, 'the track sampleRate contract is unchanged').toBe(48_000)
    expect(track?.numberOfChannels, 'the track channels contract is unchanged').toBe(2)
  })
})
