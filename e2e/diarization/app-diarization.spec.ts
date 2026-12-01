// unit-09 (CC-09.2/.3/.4/.5/.7) L5 — speaker diarization through the APP,
// against the REAL diarize worker (the #69 remediation contract):
// (unit-10 CC-10.1: the CC-09.2 split leg now pins the permutation-safe
// per-word accuracy — the block-plurality pin flaked on turn-straddling
// blocks; see docs/spikes/2026-12-01-frozen-e2e-flake-determinism.md)
//
//   `fixtures/speech-2spk-2min.mp4` (two speakers) + the REAL Transcribe
//   popover with **Diarize speakers (beta)** ticked → Start → the run either
//   carries ≥ 2 distinct block speakers (two-cluster split vs the ground
//   truth, speaker chip + Beta badge reachable, per-word accuracy ≥ 85 %
//   mirroring the frozen `accuracy-2spk` harness bar), or fails HONESTLY with
//   human copy + a coded secondary line — never a silent all-`Speaker 1`
//   "success" (FR-09.4 work-or-be-unavailable).
//
// NOT the mocked diarize leg of e2e/intent/caption-studio-ui.spec.ts: the
// lane here is the REAL one — the sanctioned unit-204 real-lane arm
// (seedMediaHandle + relinkMedia → markLocalMediaLinked keeps
// nullAsrDiarizeWorkers false), so the decode tee delivers REAL PCM to the
// REAL diarize.worker.ts, exactly the pipeline e2e/diarization/accuracy-2spk
// pins at L4. Test-side observability is a non-invasive `addEventListener`
// tee (align-to-audio-real-worker precedent): NOTHING under test is stubbed.
// Model bytes come ONLY from the local `pnpm models:fetch` cache via
// routeUnit09Network (tests never touch the network); presence is gated on
// the REAL artifacts (tests/helpers/diar-artifacts.ts — the frozen any-`.json`
// gate is NOT trusted for this spec).
//
// SECURITY-03: diar:frames is content-free by construction (worker-core
// freezes `value`); assertions read speaker ids/counts/timecodes/codes only.
// Ground truth stays on the node side and only {start,end,speaker} numbers
// cross into scoring — no transcript/caption text in assertions, messages or
// attachments. Canary-clean via attachSecurityGuards.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { REPO_ROOT } from '../../tests/helpers/repo'
import { assertRealDiarArtifactsPresent, diarArtifactsPresent } from '../../tests/helpers/diar-artifacts'
import { wordSpeakerAccuracy, type GtWord, type ScoreFrame } from '../../tests/unit/diarization/helpers/metrics'
import { attachSecurityGuards, openAppWithBridges, openProjectWithLocalMedia, CHILD, CHILD_REASON, PREVIEW_BASE, type PwaSecurityAudit } from '../pwa/helpers/pwa-harness'
import { routeUnit09Network, type Unit09Counters } from './helpers/unit09-network'

const CLIP_2SPK = 'fixtures/speech-2spk-2min.mp4'
const GT_2SPK = 'fixtures/harness/ground-truth/speech-2spk-2min.json'
const CLIP_1SPK = 'fixtures/senate-veterans-2min.mp4'
const ACCURACY_BAR = 0.85
const CODE_SHAPE = /^[A-Z0-9_]+( · [A-Z0-9_]+)*$/
const CODE_TOKEN = /[A-Z][A-Z0-9_]{6,}/
const RUN_TIMEOUT_MS = 25 * 60_000
const SHORT_TIMEOUT_MS = 12 * 60_000

const MEDIA_2SPK_PATH = join(REPO_ROOT, CLIP_2SPK)
const MEDIA_2SPK_BYTES = existsSync(MEDIA_2SPK_PATH) ? readFileSync(MEDIA_2SPK_PATH) : null
const MEDIA_2SPK_B64 = MEDIA_2SPK_BYTES === null ? '' : MEDIA_2SPK_BYTES.toString('base64')
const FP_2SPK = { name: 'speech-2spk-2min.mp4', size: existsSync(MEDIA_2SPK_PATH) ? statSync(MEDIA_2SPK_PATH).size : 0, durationMs: 116_000, sampleHashes: ['u09a', 'u09b', 'u09c'] }
const ASSET_2SPK = {
  id: 'ASSET_U09_2SPK',
  name: 'speech-2spk-2min.mp4',
  kind: 'video',
  container: 'mp4',
  audioCodec: 'aac',
  videoCodec: 'h264',
  duration: 116,
  width: 854,
  height: 480,
  fps: 29.97,
  sampleRate: 48000,
  channels: 1,
  fingerprint: FP_2SPK,
}
const MEDIA_1SPK_PATH = join(REPO_ROOT, CLIP_1SPK)
const MEDIA_1SPK_BYTES = existsSync(MEDIA_1SPK_PATH) ? readFileSync(MEDIA_1SPK_PATH) : null
const MEDIA_1SPK_B64 = MEDIA_1SPK_BYTES === null ? '' : MEDIA_1SPK_BYTES.toString('base64')
const FP_1SPK = { name: 'senate-veterans-2min.mp4', size: existsSync(MEDIA_1SPK_PATH) ? statSync(MEDIA_1SPK_PATH).size : 0, durationMs: 123_244, sampleHashes: ['u09d', 'u09e', 'u09f'] }
const ASSET_1SPK = {
  id: 'ASSET_U09_1SPK',
  name: 'senate-veterans-2min.mp4',
  kind: 'video',
  container: 'mp4',
  audioCodec: 'aac',
  videoCodec: 'h264',
  duration: 123.244,
  width: 854,
  height: 480,
  fps: 29.97,
  sampleRate: 48000,
  channels: 1,
  fingerprint: FP_1SPK,
}

/** Ground truth on the NODE side only — {start,end,speaker}; text never leaves
 *  this module (SECURITY-03; the file's `transcript` field is never read). */
function gtWords(): GtWord[] {
  const parsed = JSON.parse(readFileSync(join(REPO_ROOT, GT_2SPK), 'utf8')) as { words: { start: number; end: number; speaker: string }[] }
  return parsed.words.map((w) => ({ start: w.start, end: w.end, speaker: w.speaker }))
}
const GT = gtWords()
const GT_LABELS = [...new Set(GT.map((w) => w.speaker))]
const GT_SWITCH_SEC = (() => {
  for (let i = 1; i < GT.length; i++) if (GT[i]!.speaker !== GT[i - 1]!.speaker) return GT[i]!.start
  return -1
})()

interface TeeEvent {
  kind: string
  t: string
  jobId?: string
  code?: string
  model?: string
  speakers?: number
  framesLen?: number
}

interface TranscriptBridgeState {
  totalRows: number
  runningJobKind: 'transcribe' | 'align' | null
  runningJobId: string | null
}

interface BlockView {
  id: string
  label: string | null
  start: number
  end: number
}

const TINY_SELECTOR = '[data-testid=transcribe-model-option][data-model-id*="whisper-tiny"]'

/** The harness must never download: diar rows + whisper rows from
 *  `pnpm models:fetch`, fixtures from `fixtures/` (setup steps; absent ⇒
 *  skip-with-reason, NEVER a mid-test fetch). */
function realPipelineReady(): boolean {
  if (MEDIA_2SPK_BYTES === null || MEDIA_1SPK_BYTES === null) return false
  if (!existsSync(join(REPO_ROOT, GT_2SPK))) return false
  return diarArtifactsPresent().ok
}

/** Non-invasive tee: tag every constructed Worker with its URL and mirror
 *  protocol message events (t/codes/numbers only, SECURITY-03) plus the
 *  worker construction list. `addEventListener` wrapping is the proven
 *  align-to-audio-real-worker pattern; nothing under test is stubbed. */
async function installInits(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = globalThis as unknown as {
      __u09Tee: TeeEvent[]
      __u09WorkerUrls: string[]
      __u09ByWorker: WeakMap<object, string>
      __u09Frames: { start: number; end: number; speaker: number; prob: number }[][]
    }
    w.__u09Tee = []
    w.__u09WorkerUrls = []
    w.__u09Frames = []
    const byWorker = new WeakMap<object, string>()
    w.__u09ByWorker = byWorker
    const laneOf = (url: string): string => (/diarize\.worker/.test(url) ? 'diarize' : /asr\.worker/.test(url) ? 'asr' : /media\.worker/.test(url) ? 'media' : 'other')
    class TaggedWorker extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options)
        const text = String(url)
        byWorker.set(this, laneOf(text))
        w.__u09WorkerUrls.push(text)
      }
    }
    globalThis.Worker = TaggedWorker as unknown as typeof Worker
    const original = EventTarget.prototype.addEventListener
    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: AddEventListenerOptions | boolean,
    ): void {
      if (type === 'message' && typeof listener === 'function' && byWorker.has(this)) {
        const lane = byWorker.get(this) ?? 'other'
        const inner = listener as EventListener
        const wrapped: EventListener = (event) => {
          try {
            const data = (event as MessageEvent).data as { t?: unknown; jobId?: unknown; error?: { code?: unknown }; model?: unknown; frames?: { speakers?: unknown; frames?: unknown[] } }
            if (data !== null && typeof data === 'object' && typeof data.t === 'string') {
              const record: TeeEvent = { kind: lane, t: data.t }
              if (typeof data.jobId === 'string') record.jobId = data.jobId
              if (typeof data.error?.code === 'string') record.code = data.error.code
              if (typeof data.model === 'string') record.model = data.model
              if (data.frames !== null && typeof data.frames === 'object') {
                if (typeof data.frames.speakers === 'number') record.speakers = data.frames.speakers
                if (Array.isArray(data.frames.frames)) record.framesLen = data.frames.frames.length
                // Full frame NUMBERS for the CC-09.5 scorer (diar:frames is
                // content-free by construction — worker-core freezes `value`;
                // frames are {start,end,speaker,prob} numbers, SECURITY-03).
                if (data.t === 'diar:frames' && Array.isArray(data.frames.frames)) {
                  const clean: { start: number; end: number; speaker: number; prob: number }[] = []
                  for (const f of data.frames.frames.slice(0, 200_000)) {
                    const frame = f as { start?: unknown; end?: unknown; speaker?: unknown; prob?: unknown }
                    if (typeof frame.start === 'number' && typeof frame.end === 'number' && typeof frame.speaker === 'number' && typeof frame.prob === 'number') {
                      clean.push({ start: frame.start, end: frame.end, speaker: frame.speaker, prob: frame.prob })
                    }
                  }
                  w.__u09Frames.push(clean)
                  if (w.__u09Frames.length > 32) w.__u09Frames.shift()
                }
              }
              w.__u09Tee.push(record)
              if (w.__u09Tee.length > 8000) w.__u09Tee.shift()
            }
          } catch {
            // diagnostics only — never disturb the real handler chain
          }
          return inner.call(event.currentTarget as EventTarget, event)
        }
        return original.call(this, type, wrapped, options)
      }
      return original.call(this, type, listener, options)
    } as typeof EventTarget.prototype.addEventListener
  })
}

interface Setup {
  counters: Unit09Counters
  audit: PwaSecurityAudit
}

async function setupProject(page: Page, context: BrowserContext, clip: '2spk' | '1spk', options: { blockDiarBytes?: boolean } = {}): Promise<Setup> {
  const audit = attachSecurityGuards(context, page)
  const counters: Unit09Counters = { modelHost: 0, modelPaths: [], blocked: [], diarBlocked: [] }
  await installInits(page)
  await routeUnit09Network(page, PREVIEW_BASE, counters, options)
  await openAppWithBridges(page)
  const twoSpeaker = clip === '2spk'
  await openProjectWithLocalMedia(page, {
    asset: twoSpeaker ? ASSET_2SPK : ASSET_1SPK,
    src: `/${twoSpeaker ? CLIP_2SPK : CLIP_1SPK}`,
    blocks: [],
    name: `u09-${clip}-${Date.now()}`,
    fingerprint: twoSpeaker ? FP_2SPK : FP_1SPK,
    fileBytesBase64: twoSpeaker ? MEDIA_2SPK_B64 : MEDIA_1SPK_B64,
    fileType: 'video/mp4',
  })
  await page.click('[data-testid=tab-subtitles]')
  await page.waitForFunction(() => (window as unknown as { __zipTranscriptBridge?: unknown }).__zipTranscriptBridge !== undefined, undefined, { timeout: 20_000 })
  return { counters, audit }
}

/** Open the Transcribe popover, tick (or leave unticked) the Diarize
 *  checkbox, pin the CI whisper-tiny row and Start via Replace; accept the
 *  unit-03 > 100 MB download confirmations as they appear. */
async function startRun(page: Page, diarize: boolean): Promise<void> {
  await page.getByTestId('transcribe-button').click()
  await expect(page.getByTestId('transcribe-popover'), 'the Transcribe popover opens').toBeVisible({ timeout: 10_000 })
  const toggle = page.getByTestId('diarize-toggle')
  if ((await toggle.isChecked()) !== diarize) await toggle.click()
  await expect(toggle, `the Diarize speakers (beta) checkbox reflects tick=${String(diarize)}`).toBeChecked({ checked: diarize })
  await page.locator(TINY_SELECTOR).first().click()
  await page.getByTestId('replace-captions-button').click()
  await acceptConfirms(page)
}

async function acceptConfirms(page: Page): Promise<void> {
  for (let attempt = 0; attempt < 12; attempt++) {
    const button = page.getByTestId('model-download-confirm-button')
    if (await button.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await button.click()
      continue
    }
    const terminal = await page.evaluate(() => (globalThis as unknown as { __u09Tee?: { t: string; kind: string }[] }).__u09Tee?.some((e) => e.kind === 'asr' && (e.t === 'job:done' || e.t === 'job:error')) ?? false)
    if (terminal) return
    const moved = await page.evaluate(() => (globalThis as unknown as { __u09Tee?: { t: string; kind: string }[] }).__u09Tee?.some((e) => e.kind === 'asr' && (e.t === 'job:progress' || e.t === 'model:progress')) ?? false)
    if (moved) return
    await page.waitForTimeout(500)
  }
}

/** Poll until the transcribe job terminates (tee witness) and the store is
 *  idle. Returns the tee; on timeout throws with a codes-only diagnostic. */
async function waitForRunEnd(page: Page, timeoutMs: number): Promise<TeeEvent[]> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const snapshot = await page.evaluate(() => ({
      tee: (globalThis as unknown as { __u09Tee?: TeeEvent[] }).__u09Tee ?? [],
      state: (window as unknown as { __zipTranscriptBridge?: { getTranscriptState(): TranscriptBridgeState } }).__zipTranscriptBridge?.getTranscriptState(),
    }))
    const asrTerminal = snapshot.tee.some((e) => e.kind === 'asr' && (e.t === 'job:done' || e.t === 'job:error'))
    if (asrTerminal && (snapshot.state?.runningJobId ?? null) === null) return snapshot.tee
    if (Date.now() > deadline) {
      await test.info().attach('u09-run-timeout-diagnostics', {
        body: JSON.stringify({ events: snapshot.tee.map((e) => ({ kind: e.kind, t: e.t, code: e.code ?? null, speakers: e.speakers ?? null, framesLen: e.framesLen ?? null })), state: snapshot.state }),
      })
      throw new Error(`the transcribe run never terminated within ${timeoutMs} ms (see u09-run-timeout-diagnostics — codes/counts only)`)
    }
    await page.waitForTimeout(500)
  }
}

/** Scroll-sweep the virtualized transcript and return every committed block
 *  with its chip label (null = no chip mounted) and bridge-read times.
 *  Only ids/labels/timecodes cross the boundary (SECURITY-03). */
async function collectBlockViews(page: Page): Promise<BlockView[]> {
  const collected = await page.evaluate(async () => {
    const total = (window as unknown as { __zipTranscriptBridge?: { getTranscriptState(): TranscriptBridgeState } }).__zipTranscriptBridge?.getTranscriptState().totalRows ?? 0
    const seen = new Map<string, string | null>()
    const root = document.querySelector('[data-testid=transcript-root]') as HTMLElement | null
    const scan = (): void => {
      for (const row of document.querySelectorAll('[data-testid=transcript-row]')) {
        const id = row.getAttribute('data-block-id') ?? ''
        if (id === '') continue
        const chip = row.querySelector('[data-testid=transcript-row-chip]')
        const label = chip === null ? null : (chip.textContent ?? '').trim()
        if (!seen.has(id) || (seen.get(id) === null && label !== null)) seen.set(id, label)
      }
    }
    scan()
    if (root !== null) {
      for (let guard = 0; guard < 120 && seen.size < total; guard++) {
        const before = seen.size
        root.scrollTop = root.scrollTop + Math.max(140, root.clientHeight * 0.8)
        await new Promise((resolve) => setTimeout(resolve, 60))
        scan()
        if (root.scrollTop + root.clientHeight >= root.scrollHeight - 2) {
          root.scrollTop = 0
          await new Promise((resolve) => setTimeout(resolve, 60))
          scan()
          if (seen.size === before) {
            // a full extra lap at the end changed nothing — every row mounted
            const extra = seen.size
            root.scrollTop = root.scrollHeight
            await new Promise((resolve) => setTimeout(resolve, 60))
            scan()
            if (seen.size === extra) break
          }
        }
      }
    }
    const ids = [...seen.keys()]
    const bridge = (window as unknown as { __zipTranscriptBridge?: { getBlockTimes(blockId: string): { start: number; end: number } | null } }).__zipTranscriptBridge
    return ids.map((id) => ({ id, label: seen.get(id) ?? null, ...(bridge?.getBlockTimes(id) ?? { start: 0, end: 0 }) }))
  })
  return collected
}

/** Honest-surfacing scan: human copy about the diarization + a visible coded
 *  secondary line, across the status bar / status / alert regions and the
 *  transcript panel (element-level code-shape match, unit-08 doctrine).
 *  Returns booleans + short region texts (never transcript content). */
async function failureSurface(page: Page): Promise<{ humanCopy: boolean; codedLine: boolean; sample: string[] }> {
  return page.evaluate(
    ([shapeSource, tokenSource]) => {
      const CODE_SHAPE = new RegExp(shapeSource)
      const CODE_TOKEN = new RegExp(tokenSource)
      // SECURITY-03: transcript-row subtrees are NEVER read or sampled — row
      // containers carry block text; a surfacing contract is owned by the
      // status/alert regions and code-shape-validated detail leaves only.
      const statusTexts: string[] = []
      for (const el of document.querySelectorAll('[data-testid=status-bar],[role=status],[role=alert],[data-testid*=diar]')) {
        if (el.closest('[data-testid=transcript-row]') !== null) continue
        const t = (el.textContent ?? '').trim()
        if (t !== '') statusTexts.push(t)
      }
      const detailTexts: string[] = []
      for (const el of document.querySelectorAll('[data-testid=transcript-panel] span,[data-testid=transcript-panel] small,[data-testid=transcript-panel] p')) {
        if (el.closest('[data-testid=transcript-row]') !== null) continue
        const t = (el.textContent ?? '').trim()
        if (t !== '') detailTexts.push(t)
      }
      const isChipLabel = (t: string): boolean => /^Speaker \d+$/.test(t)
      const isChromeCopy = (t: string): boolean => /diarize speakers \(beta\)/i.test(t) || /^Beta$/.test(t) || /speaker options/i.test(t) || /^Hide speaker$/i.test(t) || /^Rename speaker$/i.test(t) || /^Speaker$/i.test(t) || /^Merge speaker$/i.test(t) || /^Show speaker/i.test(t)
      const humanCopy = statusTexts.some((t) => /(diar|speaker)/i.test(t) && /[a-z]/.test(t) && !isChipLabel(t) && !isChromeCopy(t))
      const codedCandidates = [...statusTexts, ...detailTexts].filter((t) => CODE_SHAPE.test(t) && CODE_TOKEN.test(t))
      const codedLine = codedCandidates.length > 0
      return { humanCopy, codedLine, sample: [...statusTexts.filter((t) => t.length < 100).slice(0, 15), ...codedCandidates.slice(0, 5)] }
    },
    [CODE_SHAPE.source, CODE_TOKEN.source] as const,
  )
}

async function teeSummary(page: Page): Promise<TeeEvent[]> {
  return page.evaluate(() => (globalThis as unknown as { __u09Tee?: TeeEvent[] }).__u09Tee ?? [])
}

function framesFromTee(tee: TeeEvent[]): { speakers: number; count: number } {
  const framesEvents = tee.filter((e) => e.kind === 'diarize' && e.t === 'diar:frames')
  const last = framesEvents[framesEvents.length - 1]
  return { speakers: last?.speakers ?? 0, count: last?.framesLen ?? 0 }
}

async function attachTeeSummary(page: Page, tag: string): Promise<void> {
  const tee = await teeSummary(page)
  await test.info().attach(`${tag}-tee`, { body: JSON.stringify(tee.map((e) => ({ kind: e.kind, t: e.t, code: e.code ?? null, speakers: e.speakers ?? null, framesLen: e.framesLen ?? null }))) })
}

/** Capture the diarize worker's frames through the tee (the app's OWN
 *  inbound frames — numbers only). The page re-reads nothing from node. */
async function capturedFrames(page: Page): Promise<ScoreFrame[]> {
  return page.evaluate(() => {
    const captured = (globalThis as unknown as { __u09Frames?: { start: number; end: number; speaker: number; prob: number }[][] }).__u09Frames ?? []
    return captured[captured.length - 1] ?? []
  })
}

// Each leg is its own CC-leading `test.describe`: the junit reporter joins
// the describe chain into the testcase title and scripts/lib/junit-trust.ts
// `citationsOf` only credits titles that FULLY lead with the CC-ID — no
// prose wrapper (align c1itationsOf rule, [107-ADJ 25]).
test.skip(CHILD, CHILD_REASON)
test.skip(!realPipelineReady(), 'diar models / fixtures not fetched — run `pnpm models:fetch` and `pnpm fixtures` (setup steps, never during a test)')

test.beforeAll(() => {
  // The strict unit-09 gate (NOT the frozen any-`.json` gate): both pinned
  // rows carry their real registry-declared artifacts locally.
  assertRealDiarArtifactsPresent()
})

test.describe('CC-09.2 CC-10.1: Diarize ticked on the app path yields ≥ 2 distinct speakers, not all Speaker 1', () => {
  test('CC-09.2 CC-10.1: speech-2spk-2min + Diarize (beta) → blocks carry a two-cluster split matching the ground-truth turn, chips + Beta badge become available, never all Speaker 1', async ({ page, context }) => {
    test.setTimeout(RUN_TIMEOUT_MS)
    expect(GT_LABELS.length, 'ground truth carries exactly two speaker labels (non-vacuity of the split assertion)').toBe(2)
    expect(GT_SWITCH_SEC, 'ground truth has a single speaker turn').toBeGreaterThan(0)
    const { counters, audit } = await setupProject(page, context, '2spk')
    await startRun(page, true)
    const tee = await waitForRunEnd(page, RUN_TIMEOUT_MS)

    const frames = framesFromTee(tee)
    expect(frames.count, `the app received diar:frames from the REAL diarize worker (tee saw none — events: ${JSON.stringify(tee.filter((e) => e.kind === 'diarize').map((e) => ({ t: e.t, code: e.code ?? null })))})`).toBeGreaterThan(0)
    expect(frames.speakers, 'the real worker clustered ≥ 2 speakers').toBeGreaterThanOrEqual(2)

    const views = await collectBlockViews(page)
    expect(views.length, 'blocks committed').toBeGreaterThan(0)
    const labels = views.map((v) => v.label).filter((l): l is string => l !== null)
    expect(labels.length, 'every block row carries a speaker chip once the project has ≥ 2 speakers').toBe(views.length)
    const distinct = [...new Set(labels)]
    expect(distinct.length, `the project carries ≥ 2 distinct speakers across blocks, saw ${JSON.stringify(distinct)} — all-Speaker 1 is the #69 no-op`).toBeGreaterThanOrEqual(2)
    expect(
      labels.filter((l) => l === 'Speaker 1').length,
      `not every block is Speaker 1 (${labels.length}/${views.length} Speaker-1 labels)`,
    ).toBeLessThan(views.length)

    const early = views.filter((v) => v.end < GT_SWITCH_SEC - 1)
    const late = views.filter((v) => v.start > GT_SWITCH_SEC + 1)
    expect(early.length, 'non-vacuity: blocks live entirely before the ground-truth turn').toBeGreaterThan(0)
    expect(late.length, 'non-vacuity: blocks live entirely after the ground-truth turn').toBeGreaterThan(0)

    // unit-10 (CC-10.1, FR-10.1): the split-follows-the-truth guarantee is the
    // PERMUTATION-SAFE per-word speaker accuracy over the diar:frames the APP
    // received (same tee capture + scorer + bar as CC-09.5). The former
    // block-granularity pin (earlyDominant ≠ lateDominant) tipped when a few
    // turn-straddling blocks flipped a half's plurality while the real
    // per-word split measured 98.5 % — the knife-edge was the block
    // plurality, not the split. Accuracy ≥ 0.85 over every ground-truth word
    // (both labels confusion-matrix-optimal mapped) is the equal-or-stronger
    // non-vacuity-preserving form: an all-`Speaker 1` or boundary-swapped
    // clustering cannot reach it.
    const splitFrames = await capturedFrames(page)
    expect(splitFrames.length, 'non-vacuity: the app consumed diar:frames carrying scored frames').toBeGreaterThan(0)
    const split = wordSpeakerAccuracy(GT, splitFrames)
    expect(split.total, 'every ground-truth word was scored (non-vacuity of the accuracy bar)').toBe(GT.length)
    expect(split.accuracy, `CC-09.2: per-word speaker accuracy ${(split.accuracy * 100).toFixed(2)} % below the ${(ACCURACY_BAR * 100).toFixed(0)} % bar — the two-cluster split must follow the ground-truth turn (permutation-safe, boundary-tolerant)`).toBeGreaterThanOrEqual(ACCURACY_BAR)

    await expect(page.getByTestId('transcript-beta-badge'), 'speakerSource auto-beta ⇒ the Beta badge becomes reachable').toBeVisible()

    expect(counters.blocked, `tests never touch the network: ${[...new Set(counters.blocked)].join(', ')}`).toEqual([])
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-09.3: both pinned diar model rows are fetched through the download flow with their real artifacts', () => {
  test('CC-09.3: a diarize run fetches BOTH DIAR_MODEL_REGISTRY artifacts (pyannote onnx/model.onnx + the eres2net ONNX) through the model-host flow and the diarize lane reports model readiness', async ({ page, context }) => {
    test.setTimeout(RUN_TIMEOUT_MS)
    const { counters, audit } = await setupProject(page, context, '2spk')
    await startRun(page, true)
    const tee = await waitForRunEnd(page, RUN_TIMEOUT_MS)
    await attachTeeSummary(page, 'cc093')

    expect(counters.modelHost, 'the model-host route carried bytes (whisper proves the route is live — guards against a route-level false red)').toBeGreaterThan(0)
    const fetched = counters.modelPaths.join('\n')
    expect(
      counters.modelPaths.some((p) => /pyannote/i.test(p) && p.endsWith('onnx/model.onnx')),
      `CC-09.3: the app fetched the pyannote row's REAL artifact onnx/model.onnx through the download flow; fetched: ${fetched}`,
    ).toBe(true)
    expect(
      counters.modelPaths.some((p) => /eres2net|3dspeaker/i.test(p) && p.endsWith('.onnx')),
      `CC-09.3: the app fetched the eres2net row's REAL ONNX artifact through the download flow; fetched: ${fetched}`,
    ).toBe(true)
    const ready = tee.filter((e) => e.kind === 'diarize' && (e.t === 'model:ready' || e.t === 'model:progress'))
    expect(ready.length, 'the diarize lane reported model download/ready events to the app (the listener half of FR-09.1 carries model:* too)').toBeGreaterThan(0)

    expect(counters.blocked, `tests never touch the network: ${[...new Set(counters.blocked)].join(', ')}`).toEqual([])
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-09.4: forced models-unavailable surfaces human copy + coded detail — never a silent all-Speaker 1 success', () => {
  test('CC-09.4: with the diar model bytes unreachable, the diarize run surfaces human-readable failure copy + a coded secondary line matching ^[A-Z0-9_]+( · [A-Z0-9_]+)*$', async ({ page, context }) => {
    test.setTimeout(SHORT_TIMEOUT_MS)
    const { counters, audit } = await setupProject(page, context, '2spk', { blockDiarBytes: true })
    await startRun(page, true)
    await waitForRunEnd(page, SHORT_TIMEOUT_MS)
    await attachTeeSummary(page, 'cc094-unavailable')

    const surface = await failureSurface(page)
    await test.info().attach('cc094-surface', { body: JSON.stringify(surface) })
    const views = await collectBlockViews(page)
    const distinct = [...new Set(views.map((v) => v.label).filter((l): l is string => l !== null))]
    const silentSuccess = distinct.length < 2
    if (silentSuccess) {
      // The #69 shape: ASR committed everything, diarization died silently.
      // The failure contract MUST hold — passing this leg requires the
      // surfacing to EXIST (falsifiable), not merely the absence of an error.
      expect(surface.humanCopy, `CC-09.4: a diarization failure while blocks stay all-Speaker-1 must surface human-readable copy naming the diarization (regions scanned: ${JSON.stringify(surface.sample)})`).toBe(true)
      expect(surface.codedLine, `CC-09.4: the coded reason must ride a visible secondary detail line matching ^[A-Z0-9_]+( · [A-Z0-9_]+)*$ (e.g. MODEL_UNLOADED); today the job:error is dropped by the unwired diarize lane`).toBe(true)
    } else {
      expect(distinct.length, 'if the run nonetheless succeeded, it succeeded honestly with ≥ 2 speakers').toBeGreaterThanOrEqual(2)
    }
    expect(counters.blocked, `tests never touch the network: ${[...new Set(counters.blocked)].join(', ')}`).toEqual([])
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-09.4: a diarize run that collapses to a single cluster is honestly reported', () => {
  test('CC-09.4: a single-speaker clip with Diarize ticked ends either with ≥ 2 distinct speakers or human copy + coded detail about the degenerate result — never silent all-Speaker 1', async ({ page, context }) => {
    test.setTimeout(RUN_TIMEOUT_MS)
    const { counters, audit } = await setupProject(page, context, '1spk')
    await startRun(page, true)
    const tee = await waitForRunEnd(page, RUN_TIMEOUT_MS)
    await attachTeeSummary(page, 'cc094-degenerate')

    const views = await collectBlockViews(page)
    expect(views.length, 'blocks committed (the run really completed)').toBeGreaterThan(0)
    const distinct = [...new Set(views.map((v) => v.label).filter((l): l is string => l !== null))]
    if (distinct.length < 2) {
      // One-cluster collapse under a TICKED diarize option is the selectable
      // no-op FR-09.4 forbids: it must surface (never silently present the
      // transcript as if diarization ran).
      const surface = await failureSurface(page)
      await test.info().attach('cc094-degenerate-surface', { body: JSON.stringify(surface) })
      expect(surface.humanCopy, `CC-09.4: diarization collapsing to a single cluster while the option is ticked must surface human-readable copy naming the diarization/speaker detection (regions scanned: ${JSON.stringify(surface.sample)}); today: silent`).toBe(true)
      expect(surface.codedLine, 'the coded reason rides a visible secondary detail line matching ^[A-Z0-9_]+( · [A-Z0-9_]+)*$').toBe(true)
    } else {
      expect(distinct.length, 'either the run really found ≥ 2 speakers …').toBeGreaterThanOrEqual(2)
    }
    expect(counters.blocked, `tests never touch the network: ${[...new Set(counters.blocked)].join(', ')}`).toEqual([])
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-09.5: app-path per-word speaker accuracy meets the 85 % harness bar on speech-2spk-2min', () => {
  test('CC-09.5: per-word speaker accuracy ≥ 85 % against the 2-speaker ground truth through the APP path (or an honest CC-09.4 failure)', async ({ page, context }) => {
    test.setTimeout(RUN_TIMEOUT_MS)
    expect(GT_LABELS.length, 'ground truth: exactly two speaker labels (both-speaker-counts non-vacuity)').toBe(2)
    const { counters, audit } = await setupProject(page, context, '2spk')
    await startRun(page, true)
    const tee = await waitForRunEnd(page, RUN_TIMEOUT_MS)
    await attachTeeSummary(page, 'cc095')

    const surface = await failureSurface(page)
    const views = await collectBlockViews(page)
    const distinct = [...new Set(views.map((v) => v.label).filter((l): l is string => l !== null))]
    if (surface.humanCopy && distinct.length < 2) {
      // The sanctioned alternative: an honest failure (CC-09.4 contract) —
      // it must carry BOTH halves of the surfacing contract to count.
      expect(surface.codedLine, 'the honest-failure alternative must carry the coded secondary line (CC-09.4)').toBe(true)
      expect(counters.diarBlocked.length + tee.filter((e) => e.kind === 'diarize' && e.code !== undefined).length, 'the honest failure has a coded witness on the lane').toBeGreaterThan(0)
      return
    }

    const frames = await capturedFrames(page)
    expect(frames.length, 'non-vacuity: the app consumed diar:frames carrying scored frames').toBeGreaterThan(0)
    const summary = framesFromTee(tee)
    expect(summary.speakers, 'non-vacuity: the frames clustered ≥ 2 speakers').toBeGreaterThanOrEqual(2)
    expect(distinct.length, 'the app-level assignment mirrors the frames (≥ 2 distinct block speakers)').toBeGreaterThanOrEqual(2)
    const accuracy = wordSpeakerAccuracy(GT, frames)
    expect(accuracy.total, 'every ground-truth word was scored').toBe(GT.length)
    expect(accuracy.accuracy, `CC-09.5: app-path per-word speaker accuracy ${(accuracy.accuracy * 100).toFixed(2)} % below the ${(ACCURACY_BAR * 100).toFixed(0)} % bar the frozen accuracy-2spk harness guarantees at L4`).toBeGreaterThanOrEqual(ACCURACY_BAR)

    expect(counters.blocked, `tests never touch the network: ${[...new Set(counters.blocked)].join(', ')}`).toEqual([])
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-09.7: non-diarize transcribe stays all-SPK_1 and the SpeakerPopover command wiring is unchanged (regression pins)', () => {
  test('CC-09.7 (regression pin): a transcribe with Diarize UNTICKED commits every block to the single ASR speaker — no diarize worker, no diar frames, no Beta badge', async ({ page, context }) => {
    test.setTimeout(SHORT_TIMEOUT_MS)
    const { counters, audit } = await setupProject(page, context, '2spk')
    await startRun(page, false)
    const tee = await waitForRunEnd(page, SHORT_TIMEOUT_MS)

    const workerUrls = await page.evaluate(() => (globalThis as unknown as { __u09WorkerUrls?: string[] }).__u09WorkerUrls ?? [])
    expect(workerUrls.some((url) => /diarize\.worker/.test(url)), 'the diarize lane is never instantiated without the tick').toBe(false)
    expect(tee.some((e) => e.kind === 'diarize' && e.t === 'diar:frames'), 'no diar:frames without the tick').toBe(false)
    const views = await collectBlockViews(page)
    expect(views.length, 'blocks committed').toBeGreaterThan(0)
    const distinct = [...new Set(views.map((v) => v.label).filter((l): l is string => l !== null))]
    expect(distinct.length, `a non-diarize run never assigns speakers on its own (saw ${JSON.stringify(distinct)})`).toBeLessThanOrEqual(1)
    for (const view of views) if (view.label !== null) expect(view.label, 'the only label in a non-diarize project is the single ASR speaker').toBe('Speaker 1')
    await expect(page.getByTestId('transcript-beta-badge'), 'no auto-beta claim without diarization').toHaveCount(0)

    expect(counters.blocked, `tests never touch the network: ${[...new Set(counters.blocked)].join(', ')}`).toEqual([])
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })

  test('CC-09.7 (regression pin): the SpeakerPopover opens from a row chip and its rename/assign wiring dispatches unchanged', async ({ page, context }) => {
    test.setTimeout(SHORT_TIMEOUT_MS)
    const { audit } = await setupProject(page, context, '2spk')
    // Deterministic two-speaker snapshot through the frozen editor bridge —
    // the popover wiring is exercised independently of any diarize run.
    await page.evaluate(() => {
      const bridge = (window as unknown as { __zipEditorBridge?: { seedBlocks(blocks: readonly unknown[], speakers: readonly unknown[]): void } }).__zipEditorBridge
      if (bridge === undefined) throw new Error('editor bridge missing')
      bridge.seedBlocks(
        [
          { id: 'blk_u09_a', start: 0, end: 10, text: 'one two', words: [{ text: 'one', start: 0, end: 5 }, { text: 'two', start: 5, end: 10 }], speakerId: 'SPK_A' },
          { id: 'blk_u09_b', start: 20, end: 30, text: 'one two', words: [{ text: 'one', start: 20, end: 25 }, { text: 'two', start: 25, end: 30 }], speakerId: 'SPK_B' },
        ],
        [
          { id: 'SPK_A', label: 'Speaker 1', color: '#4c8dff' },
          { id: 'SPK_B', label: 'Speaker 2', color: '#ff8c00' },
        ],
      )
    })
    await expect(page.getByTestId('transcript-row-chip')).toHaveCount(2, { timeout: 15_000 })
    await page.getByTestId('transcript-row-chip').first().click()
    const popover = page.getByTestId('transcript-speaker-popover')
    await expect(popover, 'the chip opens the SpeakerPopover (wiring unchanged by unit-09)').toBeVisible({ timeout: 10_000 })
    await page.getByTestId('transcript-speaker-rename-input').fill('Anchor')
    await page.getByTestId('transcript-speaker-rename-apply').click()
    await expect(page.getByTestId('transcript-row-chip').first(), 'rename dispatches speaker-rename through the same command seam').toHaveText('Anchor', { timeout: 10_000 })
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

