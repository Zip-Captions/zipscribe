// unit-119 (issue #65 residual 3 / FR-119.4) — L1 source-adjacent: `buildAsset`
// must PROPAGATE the probe's audio metadata into the EXISTING optional
// `MediaAsset.sampleRate?/channels?` (model.ts:60-61 — no contract change).
// The adapters (mediabunny/ffmpeg) set the optional `DecodeProbe` fields; this
// leg proves the decode pipeline carries them through to the asset, and that a
// probe genuinely lacking them leaves the fields undefined (the card's honest
// "Not reported by container" fallback path, CC-119.6).
//
// RED-before at 6561c1d: `buildAsset` (decode.ts:161-176) never reads
// sampleRate/channels, so a probe carrying 48 000/2 still yields an asset with
// both fields undefined — the m4a card showed a bare em-dash for a real file.
// The new fields are OPTIONAL on DecodeProbe (FR-119.4: seven frozen
// full-literal sites must keep compiling), so this suite reads them through a
// wider structural type and COMPILES at 6561c1d while failing at runtime.
// Harness mirrors the frozen decode-internals.test.ts (createMessageChannel
// node ports, scripted source, `await job.probed`). No SECURITY-03 surface —
// codes/numbers only.
import { describe, expect, test } from 'vitest'
import { decodeAudio, type AudioSampleLike, type AudioTrackLike, type DecodeProbe, type MediaSourceLike, type MediaWorkerEvent } from './decode'
import { createMessageChannel, type CreateMessageChannel } from './worker-core@ref'

const channels: CreateMessageChannel[] = []

function channel(): CreateMessageChannel {
  const created = createMessageChannel()
  channels.push(created)
  return created
}

/** DecodeProbe PLUS the optional metadata fields FR-119.4 adds — the wider
 *  structural type lets this suite compile before the builder lands the fields. */
type ProbeWithMeta = DecodeProbe & { sampleRate?: number; channels?: number }

function baseProbe(): ProbeWithMeta {
  return { container: 'mp4', duration: 1, audioCodec: 'aac', videoCodec: null, width: 0, height: 0, fps: 0, trackCount: 1, audioTrackCount: 1, canDecodeAudio: true }
}

/** A trackless-ish source with the given geometry but NO samples: the decode
 *  completes immediately and `job.probed` has already resolved with the asset. */
function scriptedSource(sampleRate: number, chanCount: number): MediaSourceLike {
  const track: AudioTrackLike = { number: 0, codec: 'aac', sampleRate, numberOfChannels: chanCount, canDecode: () => true }
  return {
    getDuration: () => 1,
    audioTracks: () => [track],
    samples: async function* (): AsyncGenerator<AudioSampleLike> {
      // no samples — only the probe/asset path is under test
    },
  }
}

function clip(): File {
  return new File([new Uint8Array(2048)], 'clip.m4a', { type: 'audio/mp4' })
}

function decodeWithProbe(probe: ProbeWithMeta, sampleRate: number, chanCount: number, jobId: string, events: MediaWorkerEvent[]) {
  return decodeAudio(
    { jobId, file: clip(), ports: [channel().port2] },
    { open: () => Promise.resolve({ source: scriptedSource(sampleRate, chanCount), path: 'webcodecs', probe }), emit: (event) => events.push(event) },
  )
}

describe('CC-119.5: buildAsset propagates the probe audio metadata into the asset', () => {
  test('CC-119.5: a probe carrying sampleRate/channels yields an asset with them — never silently dropped', async () => {
    const events: MediaWorkerEvent[] = []
    const probe: ProbeWithMeta = { ...baseProbe(), sampleRate: 48_000, channels: 2 }
    const job = decodeWithProbe(probe, 48_000, 2, 'meta-1', events)
    const asset = await job.probed
    expect(asset.sampleRate, 'the probe sample rate reaches the asset').toBe(48_000)
    expect(asset.channels, 'the probe channel count reaches the asset').toBe(2)
    await job.done
  })

  test('CC-119.5: a probe WITHOUT the metadata leaves the asset fields undefined (the card fallback path)', async () => {
    const events: MediaWorkerEvent[] = []
    const job = decodeWithProbe(baseProbe(), 16_000, 1, 'meta-2', events)
    const asset = await job.probed
    expect(asset.sampleRate, 'genuinely-absent metadata stays undefined — the card renders its honest fallback').toBeUndefined()
    expect(asset.channels, 'genuinely-absent metadata stays undefined').toBeUndefined()
    await job.done
  })
})