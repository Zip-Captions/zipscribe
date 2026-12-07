// ADVERSARY unit-119 — `buildAsset` probe-metadata propagation, mutation side.
//
// The builder's decode-probe-metadata.test.ts pins the happy path (both fields
// present → both propagate; both absent → both undefined). These legs attack
// the propagation from the edges it does not cover:
//   - PARTIAL probes: only one field carried (sampleRate without channels and
//     the mirror) — propagation must be field-independent, and must read the
//     PROBE, never the source TRACK geometry (the track is scripted with
//     different values here on purpose),
//   - the falsy-but-defined 0 edge: a `probe.sampleRate || undefined`
//     coalescing mutant turns a reported 0 into undefined — this leg reddens
//     it (the card renders a reported 0 honestly; see the media-card
//     adversarial suite),
//   - collateral: carrying metadata must not disturb ANY other asset field
//     (container/codecs/duration/kind/geometry).
// Harness mirrors the frozen decode-probe-metadata.test.ts (createMessageChannel
// node ports, scripted source, `await job.probed`). Node environment. No
// SECURITY-03 surface — codes/numbers only.
import { describe, expect, test } from 'vitest'
import { decodeAudio, type AudioSampleLike, type AudioTrackLike, type DecodeProbe, type MediaSourceLike, type MediaWorkerEvent } from './decode'
import { createMessageChannel, type CreateMessageChannel } from './worker-core@ref'

const channels: CreateMessageChannel[] = []

function channel(): CreateMessageChannel {
  const created = createMessageChannel()
  channels.push(created)
  return created
}

function baseProbe(): DecodeProbe {
  return { container: 'mp4', duration: 1, audioCodec: 'aac', videoCodec: null, width: 0, height: 0, fps: 0, trackCount: 1, audioTrackCount: 1, canDecodeAudio: true }
}

/** Scripted source with track geometry DELIBERATELY different from the probe —
 *  propagation must read the probe, never the track. No samples: the decode
 *  completes immediately and `job.probed` resolves with the asset. */
function scriptedSource(trackSampleRate: number, trackChannels: number): MediaSourceLike {
  const track: AudioTrackLike = { number: 0, codec: 'aac', sampleRate: trackSampleRate, numberOfChannels: trackChannels, canDecode: () => true }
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

function decodeWithProbe(probe: DecodeProbe, trackSampleRate: number, trackChannels: number, jobId: string, events: MediaWorkerEvent[]) {
  return decodeAudio(
    { jobId, file: clip(), ports: [channel().port2] },
    { open: () => Promise.resolve({ source: scriptedSource(trackSampleRate, trackChannels), path: 'webcodecs', probe }), emit: (event) => events.push(event) },
  )
}

describe('ADVERSE 119.13: buildAsset propagation is field-independent and reads the PROBE, never the track', () => {
  test('ADVERSE 119.13: a probe carrying ONLY sampleRate yields an asset with sampleRate set and channels undefined (track geometry ignored)', async () => {
    const events: MediaWorkerEvent[] = []
    // Track says 16 000/1; probe says 48 000 with NO channels — a mutant that
    // copies the track (or coalesces partial probe fields) reddens this.
    const probe: DecodeProbe = { ...baseProbe(), sampleRate: 48_000 }
    const job = decodeWithProbe(probe, 16_000, 1, 'adv-partial-1', events)
    const asset = await job.probed
    expect(asset.sampleRate, 'the probe sampleRate reaches the asset even when channels are absent').toBe(48_000)
    expect(asset.channels, 'the absent probe field stays undefined — never borrowed from the track').toBeUndefined()
    await job.done
  })

  test('ADVERSE 119.13: a probe carrying ONLY channels yields an asset with channels set and sampleRate undefined (mirror)', async () => {
    const events: MediaWorkerEvent[] = []
    const probe: DecodeProbe = { ...baseProbe(), channels: 2 }
    const job = decodeWithProbe(probe, 16_000, 1, 'adv-partial-2', events)
    const asset = await job.probed
    expect(asset.channels, 'the probe channels reach the asset even when sampleRate is absent').toBe(2)
    expect(asset.sampleRate, 'the absent probe field stays undefined — never borrowed from the track').toBeUndefined()
    await job.done
  })
})

describe('ADVERSE 119.14: the falsy-but-defined 0 edge — propagation is faithful, never ||-coalesced', () => {
  test('ADVERSE 119.14: a probe reporting sampleRate 0 / channels 0 yields an asset carrying 0 — NOT undefined (kills `probe.x || undefined` mutants)', async () => {
    // Judgment per the attack brief: real probes never report 0 for decodable
    // audio, so this edge is unreachable in production — but propagation must
    // stay HONEST about what the probe carried: 0 is a value, not an absence.
    // A `||`-coalescing mutant silently rewrites it to undefined (and the card
    // would then claim "Not reported by container" for a reported 0).
    const events: MediaWorkerEvent[] = []
    const probe: DecodeProbe = { ...baseProbe(), sampleRate: 0, channels: 0 }
    const job = decodeWithProbe(probe, 16_000, 1, 'adv-falsy-1', events)
    const asset = await job.probed
    expect(asset.sampleRate, 'a reported 0 propagates as 0 — never coalesced to undefined').toBe(0)
    expect(asset.channels, 'a reported 0 propagates as 0 — never coalesced to undefined').toBe(0)
    await job.done
  })
})

describe('ADVERSE 119.15: carrying metadata causes NO collateral damage to the asset', () => {
  test('ADVERSE 119.15: every non-metadata asset field is identical with and without probe metadata', async () => {
    const eventsA: MediaWorkerEvent[] = []
    const eventsB: MediaWorkerEvent[] = []
    const jobPlain = decodeWithProbe(baseProbe(), 16_000, 1, 'adv-collateral-a', eventsA)
    const jobMeta = decodeWithProbe({ ...baseProbe(), sampleRate: 48_000, channels: 2 }, 16_000, 1, 'adv-collateral-b', eventsB)
    const plain = await jobPlain.probed
    const meta = await jobMeta.probed
    // id + fingerprint carry the file/uuid; sampleRate/channels are the two
    // fields UNDER test — excluded; every OTHER field must be byte-identical.
    const { id: _idA, fingerprint: _fpA, sampleRate: _srA, channels: _chA, ...plainRest } = plain
    const { id: _idB, fingerprint: _fpB, sampleRate: _srB, channels: _chB, ...metaRest } = meta
    expect(metaRest, 'the metadata leg changes NOTHING but the two metadata fields').toEqual(plainRest)
    expect(plain.sampleRate).toBeUndefined()
    expect(plain.channels).toBeUndefined()
    expect(meta.sampleRate).toBe(48_000)
    expect(meta.channels).toBe(2)
    await jobPlain.done
    await jobMeta.done
  })
})
