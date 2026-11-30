// unit-08 (CC-08.1/.2/.3/.5/.6) L5, chromium, real asr.worker via the APP
// path — the #68 remediation contract:
//
//   `fixtures/senate-veterans-2min.mp4` loaded +
//   `fixtures/captions/senate-veterans-2min-blocked.vtt` imported as the
//   source track (words `data-timing="estimated"`) → press the REAL toolbar
//   **Align to audio** button → the run goes through the REAL asr.worker
//   (`createAsrWorkerHost` lane), matched words flip to
//   `data-timing="aligned"`, text + cue count are unchanged, exactly ONE undo
//   step, or the app fails honestly with human copy + a secondary coded
//   detail — never a silent no-op, never a raw internal engine code in the
//   status bar (FR-08.3).
//
// Corpus (orchestrator ruling, #68): the ASR-intelligible Senate-of-Canada
// corpus the FROZEN `e2e/captions/align-mae.spec.ts` (CC-07.3/CC-I1.10)
// already proves reaches alignedRatio > 0 and the MAE envelope — blocked-VTT
// caption granularity (≈60-word blocks), ground truth
// `fixtures/harness/ground-truth/senate-veterans-2min.json`, baseline row
// A-tiny-wasm-senate-veterans in docs/spikes/model-eval-report.json. The
// sine-formant `speech-2min.mp4` remains the unit-05 determinism fixture only
// — whisper hears it as non-speech (LCS(ASR,SRT)=0), so alignedRatio > 0 and
// any MAE envelope are structurally unreachable there.
//
// NOT the scripted align specs' nulled worker: the lane here is the real one,
// armed the sanctioned unit-204 way (`seedMediaHandle`+`relinkMedia` →
// real-asr-lane.ts, CC-206.2 precedent) so the decode tee delivers REAL PCM
// to the REAL worker — the same pipeline `e2e/captions/align-mae.spec.ts`
// pins at L4. Model bytes come ONLY from the local `pnpm models:fetch` cache
// (routeAsrNetwork; tests never touch the network). `navigator.gpu` is removed
// so the production probe self-selects the wasm tier (CC-I1.5 precedent), and
// the remembered transcribe pref is pinned (via the production settings
// hydration seam) to the exact worker-loadable whisper-tiny row align-mae
// pins — the MAE comparison stays apples-to-apples with
// A-tiny-wasm-senate-veterans (whisper-tiny, T2, wasm).
//
// SECURITY-03: no caption/transcript text in assertions, messages or logs —
// only codes, counts and timecodes. Caption/GT token streams are used purely
// as in-process data (LCS pairing, mirrors the frozen align-mae doctrine) and
// are never printed; text-equality is evaluated IN-PAGE and crosses back as
// booleans/counts only. The canary scan rides attachSecurityGuards.
import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../tests/helpers/repo'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import { attachSecurityGuards, openAppWithBridges, openProjectWithLocalMedia, CHILD, CHILD_REASON, PREVIEW_BASE, type PwaSecurityAudit } from '../pwa/helpers/pwa-harness'

const CLIP = 'fixtures/senate-veterans-2min.mp4'
const REF_CAPTIONS = 'fixtures/captions/senate-veterans-2min-blocked.vtt'
const CORPUS_CLIP = 'senate-veterans-2min'
/** align-mae's pinned A-tiny-wasm-senate-veterans row (whisper-tiny T2 wasm,
 *  registry id — the settings-hydration-validated `ModelId`): seeded as the
 *  remembered transcribe pref so `resolveAlignModel`'s preferred branch
 *  resolves EXACTLY this row through the app path. */
const ALIGN_MODEL_ID = 'whisper-tiny_timestamped@51724429'
const CODE_SHAPE = /^[A-Z0-9_]+( · [A-Z0-9_]+)*$/
// Unanchored uppercase-run check: the frozen status-bar copy is lowercase
// except tier tokens (`T2` — 2 chars, below the run length), and the #68
// defect concatenates the code after the cache copy (`…first
// useENGINE_INTERNAL`), where word boundaries would miss it.
const RAW_CODE_TOKEN = /[A-Z][A-Z0-9_]{3,}/
// Legit uppercase user copy in the status bar (tier labels from the frozen
// copy); anything else in uppercase runs is an internal code leaking as copy.
const USER_COPY_ALLOW = new Set(['CPU', 'GPU'])
const rawCodeLeaks = (text: string): string[] => (text.match(RAW_CODE_TOKEN) ?? []).filter((token) => !USER_COPY_ALLOW.has(token))
const RUN_TIMEOUT_MS = 22 * 60_000

const MEDIA_PATH = join(REPO_ROOT, CLIP)
const MEDIA_BYTES = existsSync(MEDIA_PATH) ? readFileSync(MEDIA_PATH) : null
const MEDIA_B64 = MEDIA_BYTES === null ? '' : MEDIA_BYTES.toString('base64')
const MEDIA_FINGERPRINT = { name: 'senate-veterans-2min.mp4', size: existsSync(MEDIA_PATH) ? statSync(MEDIA_PATH).size : 0, durationMs: 123_244, sampleHashes: ['u08a', 'u08b', 'u08c'] }
const MEDIA_ASSET = {
  id: 'ASSET_U08_SENATE',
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
  fingerprint: MEDIA_FINGERPRINT,
}

interface TranscriptBridge {
  getTranscriptState(): { runningJobKind: 'transcribe' | 'align' | null; runningJobId: string | null; totalRows: number }
  getHistory(): { undoCount: number; redoCount: number }
  getWordTimings(blockId: string): Array<{ timing: string; start: number; end: number }> | null
}

interface TeeEvent {
  t: string
  jobId?: string
  segments?: Array<{ start: number; end: number; words: Array<{ text: string; start: number; end: number }> }>
  error?: { code: string }
  at?: number
}

/** The harness must never download: whisper rows from `pnpm models:fetch`,
 *  fixtures from `fixtures/` (setup steps; absent ⇒ skip-with-reason). */
function realPipelineReady(): boolean {
  try {
    assertModelCachePresent()
  } catch {
    return false
  }
  return (
    MEDIA_BYTES !== null &&
    existsSync(join(REPO_ROOT, REF_CAPTIONS)) &&
    existsSync(join(REPO_ROOT, `fixtures/harness/ground-truth/${CORPUS_CLIP}.json`)) &&
    existsSync(join(REPO_ROOT, 'docs/spikes/model-eval-report.json'))
  )
}

const normalizeToken = (text: string): string => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, '').trim()

/** Raw whitespace tokens of the committed VTT cue texts — the frozen
 *  align-mae helper mirrored verbatim (identifier-less cues, one text line
 *  each; CART text is plain). The previous SRT variant's unanchored skip
 *  regex `/[A-Za-z]{3}(-[A-Za-z]{3})?$/` matched every line ending in a
 *  three-letter word and returned 0 tokens — the token invariant was
 *  vacuous. VTT has no such lines; this is the real token stream. */
function vttCueTokens(file: string): string[] {
  const tokens: string[] = []
  for (const line of readFileSync(join(REPO_ROOT, file), 'utf8').replace(/\r\n?/g, '\n').split('\n')) {
    const trimmed = line.trim()
    if (trimmed === '' || /^WEBVTT(\b|[ \t])/.test(trimmed) || trimmed.includes('-->')) continue
    tokens.push(...trimmed.split(/\s+/))
  }
  return tokens
}

function countVttCues(file: string): number {
  return readFileSync(join(REPO_ROOT, file), 'utf8').split('\n').filter((line) => line.includes('-->')).length
}

/** Monotone (LCS) token→GT correspondence (frozen align-mae backtrack). */
function monotoneGtIndices(captionNorm: string[], gtNorm: string[]): number[] {
  const n = captionNorm.length
  const m = gtNorm.length
  const dp: number[] = new Array((n + 1) * (m + 1)).fill(0)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      const a = captionNorm[i]!
      const b = gtNorm[j]!
      const take = a !== '' && a === b ? dp[(i + 1) * (m + 1) + j + 1]! + 1 : 0
      dp[i * (m + 1) + j] = Math.max(dp[(i + 1) * (m + 1) + j]!, dp[i * (m + 1) + j + 1]!, take)
    }
  }
  const indices: number[] = new Array(n).fill(-1)
  let i = 0
  let j = 0
  while (i < n && j < m) {
    const a = captionNorm[i]!
    const b = gtNorm[j]!
    const take = a !== '' && a === b ? dp[(i + 1) * (m + 1) + j + 1]! + 1 : 0
    if (take > 0 && take >= dp[(i + 1) * (m + 1) + j]! && take >= dp[i * (m + 1) + j + 1]!) {
      indices[i] = j
      i += 1
      j += 1
      continue
    }
    if (dp[(i + 1) * (m + 1) + j]! >= dp[i * (m + 1) + j + 1]!) i += 1
    else j += 1
  }
  return indices
}

/** The direct-transcription word-timing baseline on the SAME clip + GT — the
 *  frozen align-mae row selection (whisper-tiny T2 wasm, corpusClip-pinned,
 *  ok:true), read from the spike artifact, never invented (unit-02 doctrine). */
function spikeCorpusMaeBaseline(): { value: number; source: string } {
  const report = JSON.parse(readFileSync(join(REPO_ROOT, 'docs/spikes/model-eval-report.json'), 'utf8')) as {
    rows: { engine: string; model: string; tier: string; ok?: boolean; corpusClip?: string; wordTimingMAEms?: number }[]
  }
  const row = report.rows.find((r) => r.model === 'onnx-community/whisper-tiny_timestamped' && r.tier === 'T2' && r.engine === 'transformers.js' && r.corpusClip === CORPUS_CLIP && r.ok === true)
  if (!row || row.wordTimingMAEms === undefined) throw new Error(`docs/spikes/model-eval-report.json has no ok:true whisper-tiny T2 wordTimingMAEms row for corpusClip=${CORPUS_CLIP} (re-run: node tools/eval/harness.mjs --mode=rows --plan=A-tiny-wasm-senate-veterans)`)
  return { value: row.wordTimingMAEms, source: `docs/spikes/model-eval-report.json rows[whisper-tiny_timestamped,T2,${CORPUS_CLIP}].wordTimingMAEms` }
}

/** Deterministic wasm tier (CC-I1.5 precedent) + the diagnostics tee for the
 *  worker lane (main-thread `addEventListener('message')` on the ASR Worker —
 *  test-side observability only; nothing is injected). */
async function installInits(page: Page): Promise<void> {
  await page.addInitScript((modelId) => {
    Object.defineProperty(navigator, 'gpu', { value: undefined, configurable: true })
    // Pin the align run's model through the PRODUCTION settings hydration
    // seam (localStorage key `zipscribe.settings.workbench`):
    // `Transcript.startAlign` reads `settings.transcribe.{modelId,language}`,
    // so the remembered pref is the sanctioned app-path pin. Same row +
    // language align-mae pins (whisper-tiny T2 wasm, en) → the MAE
    // comparison stays apples-to-apples with A-tiny-wasm-senate-veterans.
    try {
      localStorage.setItem('zipscribe.settings.workbench', JSON.stringify({ transcribe: { language: 'en', modelId, diarize: false } }))
    } catch {
      // private mode behaves like a first run; the legs below stay honest either way
    }
    const w = globalThis as unknown as { __asrTee: unknown[]; __asrChipAt?: number }
    w.__asrTee = []
    const observer = new MutationObserver(() => {
      if (w.__asrChipAt === undefined && document.querySelector('[data-testid=transcript-align-error]') !== null) w.__asrChipAt = Date.now()
    })
    observer.observe(document, { childList: true, subtree: true })
    const original = EventTarget.prototype.addEventListener
    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      type: string,
      listener: EventListenerOrEventListenerObject | null,
      options?: AddEventListenerOptions | boolean,
    ): void {
      if (type === 'message' && typeof Worker !== 'undefined' && this instanceof Worker && typeof listener === 'function') {
        const inner = listener as EventListener
        const wrapped: EventListener = (event) => {
          try {
            const data = (event as MessageEvent).data as { t?: unknown }
            if (data !== null && typeof data === 'object' && typeof data.t === 'string' && (data.t === 'job:segments' || data.t === 'job:error' || data.t === 'model:error')) {
              const record = JSON.parse(JSON.stringify(data)) as { at?: number }
              record.at = Date.now()
              w.__asrTee.push(record)
              if (w.__asrTee.length > 4000) w.__asrTee.shift()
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
  }, ALIGN_MODEL_ID)
}

interface SetupResult {
  counters: NetworkCounters
  audit: PwaSecurityAudit
  undoBase: number
}

/** Production app + real lane: bridges open, local-media project (real-lane
 *  arm), real caption import of the reference blocked VTT, subtitles tab focused.
 *  `blockModelBytes` forces the model-load-failure leg (CC-08.3/CC-08.6). */
async function setupAlignProject(page: Page, context: BrowserContext, options: { blockModelBytes?: boolean } = {}): Promise<SetupResult> {
  const audit = attachSecurityGuards(context, page)
  const counters: NetworkCounters = { modelHost: 0, blocked: [] }
  await installInits(page)
  await routeAsrNetwork(page, PREVIEW_BASE, counters)
  if (options.blockModelBytes === true) {
    // Registered LAST → checked FIRST: every legal model-bytes source dies, so
    // no resolution can load (the honest load-failure leg).
    await page.route('**/.cache/models/**', (route) => route.abort('failed'))
    await page.route('**huggingface.co/**', (route) => route.abort('failed'))
    await page.route('**hf.co/**', (route) => route.abort('failed'))
  }
  await openAppWithBridges(page)
  await openProjectWithLocalMedia(page, {
    asset: MEDIA_ASSET,
    src: `/${CLIP}`,
    blocks: [],
    name: `u08-${Date.now()}`,
    fingerprint: MEDIA_FINGERPRINT,
    fileBytesBase64: MEDIA_B64,
    fileType: 'video/mp4',
  })
  await page.click('[data-testid=tab-subtitles]')
  await page.waitForFunction(() => (window as unknown as { __zipTranscriptBridge?: TranscriptBridge }).__zipTranscriptBridge !== undefined, undefined, { timeout: 20_000 })

  // Real caption intake: drop the blocked-VTT reference captions on the open
  // project, confirm (replaces the GT-seeded blocks) — the same production
  // path import-qc drives.
  const captionBytesBase64 = readFileSync(join(REPO_ROOT, REF_CAPTIONS)).toString('base64')
  await page.evaluate(
    ([b64]) => {
      const bin = atob(b64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const file = new File([bytes], 'senate-veterans-2min-blocked.vtt', { type: 'text/vtt' })
      const dt = new DataTransfer()
      dt.items.add(file)
      const shell = document.querySelector('[data-testid=workbench-shell]')
      if (shell === null) throw new Error('workbench shell missing')
      shell.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }))
      shell.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }))
    },
    [captionBytesBase64] as const,
  )
  await expect(page.getByTestId('caption-import-dialog'), 'the reference captions open the real import report').toBeVisible({ timeout: 15_000 })
  await page.getByTestId('caption-import-confirm').click()
  await expect(page.locator('[data-testid=transcript-row]').first(), 'the imported track rendered').toBeVisible({ timeout: 15_000 })

  const undoBase = await page.evaluate(() => (window as unknown as { __zipTranscriptBridge?: TranscriptBridge }).__zipTranscriptBridge?.getHistory().undoCount ?? -1)
  expect(undoBase, 'transcript bridge history readable').toBeGreaterThanOrEqual(0)

  // Precondition (US-08.1 Given): the imported track is all-`estimated`.
  const estimated = await page.locator('[data-testid=transcript-word][data-timing=estimated]').count()
  const alignedPre = await page.locator('[data-testid=transcript-word][data-timing=aligned]').count()
  expect(estimated, 'imported words carry data-timing="estimated"').toBeGreaterThan(0)
  expect(alignedPre, 'nothing is aligned before the run').toBe(0)
  return { counters, audit, undoBase }
}

async function blockIds(page: Page): Promise<string[]> {
  return page.$$eval('[data-testid=transcript-row]', (rows) => rows.map((row) => row.getAttribute('data-block-id') ?? ''))
}

async function alignedWordCount(page: Page): Promise<number> {
  return page.locator('[data-testid=transcript-word][data-timing=aligned]').count()
}

async function totalWordCount(page: Page): Promise<number> {
  return page.locator('[data-testid=transcript-word]').count()
}

async function clickAlign(page: Page): Promise<void> {
  await page.getByTestId('transcript-align-audio').click()
  await page.evaluate(() => ((globalThis as unknown as { __alignClickedAt: number }).__alignClickedAt = Date.now()))
}

/** Tolerate the Transcribe download confirmation wherever the (fixed) app
 *  surfaces it — the align run must not require opening the popover first. */
async function acceptConfirmIfPresent(page: Page): Promise<boolean> {
  const button = page.getByTestId('model-download-confirm-button')
  if (await button.isVisible({ timeout: 3_000 }).catch(() => false)) {
    await button.click()
    return true
  }
  return false
}

/** Watchdog: within 60 s of the click the run must be visibly progressing
 *  (bytes moving / aligning) or honestly failed — distinguishes a harness/lane
 *  problem from the intended red without masking either. */
async function assertRunStarted(page: Page): Promise<void> {
  let lastPollError = 'none'
  try {
    await expect
      .poll(
        async () => {
          try {
            // Single non-auto-waiting in-page probe: locator.getAttribute on an
            // absent progress bar would block the whole poll until timeout.
            return await page.evaluate(() => {
              const bar = document.querySelector('[data-testid=job-progressbar]')?.getAttribute('aria-valuenow') ?? null
              const status = document.querySelector('[data-testid=status-bar]')?.textContent ?? ''
              const chip = document.querySelector('[data-testid=transcript-align-error]') !== null
              const toast = document.querySelector('[data-testid=transcript-align-toast]') !== null
              return (bar !== null && Number(bar) > 0) || chip || toast || /aligning/i.test(status)
            })
          } catch (error) {
            lastPollError = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
            return false
          }
        },
        { timeout: 60_000, message: '60 s after the align click nothing moved: no progress, no aligning phase, no honest failure (real-lane harness check)' },
      )
      .toBe(true)
  } catch (error) {
    const tee = await page.evaluate(() => (globalThis as unknown as { __asrTee?: TeeEvent[] }).__asrTee ?? [])
    const clickedAt = await page.evaluate(() => (globalThis as unknown as { __alignClickedAt?: number }).__alignClickedAt ?? 0)
    const chipAt = await page.evaluate(() => (globalThis as unknown as { __asrChipAt?: number }).__asrChipAt ?? null)
    await test.info().attach('u08-no-start-diagnostics', { body: JSON.stringify({ events: tee.map((e) => ({ t: e.t, code: e.error?.code ?? null, msAfterClick: e.at !== undefined && clickedAt > 0 ? e.at - clickedAt : null })), chipAtMsAfterClick: chipAt !== null && clickedAt > 0 ? chipAt - clickedAt : null, lastPollError, status: await page.getByTestId('status-bar').innerText().catch(() => '') }) })
    throw error
  }
}

async function waitForOutcome(page: Page, timeoutMs: number): Promise<'success' | 'failure' | 'timeout'> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if ((await page.getByTestId('transcript-align-toast').count()) > 0) return 'success'
    if ((await page.getByTestId('transcript-align-error').count()) > 0) return 'failure'
    await page.waitForTimeout(500)
  }
  return 'timeout'
}

/** In-page text/cue-count invariance witness: snapshot BEFORE, compare AFTER;
 *  caption text NEVER crosses back (booleans + counts only). */
async function snapshotTrack(page: Page): Promise<void> {
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-testid=transcript-row]')]
    ;(globalThis as unknown as { __u08Snap: unknown }).__u08Snap = rows.map((row) => ({
      blockId: row.getAttribute('data-block-id') ?? '',
      tokens: [...row.querySelectorAll('[data-testid=transcript-word]')].map((word) => word.textContent ?? ''),
    }))
  })
}

async function compareTrack(page: Page): Promise<{ identical: boolean; blocks: number; words: number }> {
  return page.evaluate(() => {
    const before = (globalThis as unknown as { __u08Snap?: Array<{ blockId: string; tokens: string[] }> }).__u08Snap ?? []
    const rows = [...document.querySelectorAll('[data-testid=transcript-row]')]
    const after = rows.map((row) => ({
      blockId: row.getAttribute('data-block-id') ?? '',
      tokens: [...row.querySelectorAll('[data-testid=transcript-word]')].map((word) => word.textContent ?? ''),
    }))
    let identical = before.length === after.length
    let words = 0
    for (let i = 0; identical && i < before.length; i++) {
      const a = before[i]!
      const b = after[i]!
      identical = a.blockId === b.blockId && a.tokens.length === b.tokens.length && a.tokens.every((token, index) => token === b.tokens[index])
      words += b.tokens.length
    }
    if (!identical) words = after.reduce((sum, block) => sum + block.tokens.length, 0)
    return { identical, blocks: after.length, words }
  })
}

// Each leg is its own CC-leading `test.describe`: Playwright's junit reporter
// joins the describe chain into the testcase title (`titlePath › title`), and
// scripts/lib/junit-trust.ts citationsOf only credits a title whose FULL text
// LEADS with the CC-ID (after stripping ALL-CAPS tag words). A prose wrapper
// (`unit-08 …`) uncredits every leg (verify:unit MAJOR, #68 review round 1).
// This mirrors the proven `e2e/captions/align-mae.spec.ts` (CC-07.3) structure.
test.skip(CHILD, CHILD_REASON)
test.skip(!realPipelineReady(), 'model cache / fixtures missing — run `pnpm models:fetch` + `pnpm fixtures` (setup steps, never during a test)')

test.describe('CC-08.1: toolbar Align to audio (real asr.worker) flips matched words estimated→aligned', () => {
  test('CC-08.1: toolbar Align to audio (real worker) flips matched words estimated→aligned, text + cue count unchanged, exactly one undo step', async ({ page, context }) => {
    test.setTimeout(RUN_TIMEOUT_MS)
    const { counters, audit, undoBase } = await setupAlignProject(page, context)
    await snapshotTrack(page)
    const wordsBefore = await totalWordCount(page)

    await clickAlign(page)
    await assertRunStarted(page)
    await acceptConfirmIfPresent(page)

    const outcome = await waitForOutcome(page, RUN_TIMEOUT_MS)
    if (outcome !== 'success') {
      const tee = await page.evaluate(() => (globalThis as unknown as { __asrTee?: TeeEvent[] }).__asrTee ?? [])
      await test.info().attach('u08-cc081-diagnostics', { body: JSON.stringify({ outcome, events: tee.map((e) => ({ t: e.t, code: e.error?.code ?? null })) }) })
    }
    expect(outcome, 'the real-worker align COMPLETES on the ASR-intelligible corpus (#68: a non-loadable model resolution must not collapse the run to ENGINE_INTERNAL)').toBe('success')

    // Success surface: coded-count toast, measured fraction > 0 (non-vacuity).
    const toastText = await page.getByTestId('transcript-align-toast').innerText()
    const match = /aligned (\d+)\/(\d+) words \((\d+)%\)/u.exec(toastText)
    expect(match, `align toast carries the coded count, saw «${toastText}»`).not.toBeNull()
    expect(Number(match![1]), `alignedRatio > 0 — the status never claims success while words stay all-estimated (toast «${toastText}»)`).toBeGreaterThan(0)
    expect(await page.getByTestId('transcript-align-error').count(), 'no failure chip on the success path').toBe(0)

    // DOM: matched words flipped estimated → aligned; word count invariant.
    expect(await alignedWordCount(page), 'matched words report data-timing="aligned"').toBeGreaterThan(0)
    expect(await totalWordCount(page), 'word count invariant').toBe(wordsBefore)

    // Text + cue count byte-unchanged (in-page witness).
    const after = await compareTrack(page)
    expect(after.identical, 'text is byte-unchanged and the cue/block count is unchanged').toBe(true)
    expect(after.words, 'token count invariant').toBe(wordsBefore)

    // Exactly ONE undo step.
    const undoAfter = await page.evaluate(() => (window as unknown as { __zipTranscriptBridge?: TranscriptBridge }).__zipTranscriptBridge?.getHistory().undoCount ?? -1)
    expect(undoAfter - undoBase, 'align apply = exactly one undo step').toBe(1)

    expect(counters.blocked, `non-allowlisted origins requested: ${[...new Set(counters.blocked)].join(', ')}`).toEqual([])
    expect(counters.modelHost, 'model weights came from the local cache via the model-host route').toBeGreaterThan(0)
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-08.2: clean-cache align runs the Transcribe download confirmation + progress, then completes', () => {
  test('CC-08.2: clean cache → Align triggers the Transcribe download confirmation + progress (no instant silent fail), then completes', async ({ page, context }) => {
    test.setTimeout(RUN_TIMEOUT_MS)
    const { counters, audit, undoBase } = await setupAlignProject(page, context)
    expect(undoBase, 'baseline captured').toBeGreaterThanOrEqual(0)

    await page.evaluate(() => {
      const w = globalThis as unknown as { __cc082: { confirm: boolean; progress: boolean; chip: boolean } }
      w.__cc082 = { confirm: false, progress: false, chip: false }
      setInterval(() => {
        if (document.querySelector('[data-testid=model-download-confirm],[data-testid=model-download-confirm-button]') !== null) w.__cc082.confirm = true
        const bar = document.querySelector('[data-testid=job-progressbar]')
        if (bar !== null && Number(bar.getAttribute('aria-valuenow') ?? '0') > 0) w.__cc082.progress = true
        if (document.querySelector('[data-testid=transcript-align-error]') !== null) w.__cc082.chip = true
      }, 100)
    })

    await clickAlign(page)
    await acceptConfirmIfPresent(page)
    const outcome = await waitForOutcome(page, RUN_TIMEOUT_MS)
    const flags = await page.evaluate(() => (globalThis as unknown as { __cc082?: { confirm: boolean; progress: boolean; chip: boolean } }).__cc082)
    if (outcome !== 'success') {
      const tee = await page.evaluate(() => (globalThis as unknown as { __asrTee?: TeeEvent[] }).__asrTee ?? [])
      await test.info().attach('u08-cc082-diagnostics', { body: JSON.stringify({ outcome, flags, events: tee.map((e) => ({ t: e.t, code: e.error?.code ?? null })) }) })
    }

    expect(flags?.chip ?? true, 'a clean-cache align never collapses into an instant error chip (FR-08.5: download first, like Transcribe)').toBe(false)
    expect(flags !== undefined && (flags.confirm || flags.progress), 'the Transcribe download confirmation + progress affordance appears on align (FR-08.5)').toBe(true)
    expect(outcome, 'after the model is available the run completes (CC-08.1 path)').toBe('success')

    expect(counters.modelHost, 'the model bytes moved through the sanctioned local route').toBeGreaterThan(0)
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-08.3: forced model-load failure surfaces human "Align failed" copy + secondary code line', () => {
  test('CC-08.3 (L5 load-failure leg): a forced align model-load failure surfaces human "Align failed" copy + secondary code line, status bar clean', async ({ page, context }) => {
    test.setTimeout(5 * 60_000)
    const { audit } = await setupAlignProject(page, context, { blockModelBytes: true })
    const captionTokens = vttCueTokens(REF_CAPTIONS)

    await clickAlign(page)
    const outcome = await waitForOutcome(page, 120_000)
    expect(outcome, 'the blocked-bytes align fails honestly (a failure surface appears)').toBe('failure')

    const chip = page.getByTestId('transcript-align-error')
    await expect(chip, 'the align failure chip is visible').toBeVisible()
    await expect(chip, 'the chip is a status region').toHaveAttribute('role', 'status')

    // Primary human line (chip's own text nodes) names the action, no code token.
    const ownText = await chip.evaluate((el) => [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent ?? '').join(' '))
    expect(ownText.toLowerCase(), 'a human-readable primary message names the action').toContain('align failed')
    expect(ownText, `the primary human line carries no raw engine code (secondary detail line only), saw «${ownText}»`).not.toMatch(RAW_CODE_TOKEN)

    // Secondary detail line inside the transcript region, contract shape.
    const detailLines = await page.$$eval('[data-testid=transcript-panel] span, [data-testid=transcript-panel] div, [data-testid=transcript-panel] small, [data-testid=transcript-panel] p', (elements) => elements.map((element) => (element.textContent ?? '').trim()).filter((text) => text !== ''))
    expect(detailLines.some((text) => CODE_SHAPE.test(text)), 'a visible secondary detail line carries the coded reason matching ^[A-Z0-9_]+( · [A-Z0-9_]+)*$').toBe(true)

    // Status bar: failed phase, NO raw internal engine code as user copy.
    const statusText = await page.getByTestId('status-bar').innerText()
    expect(rawCodeLeaks(statusText), `the status bar does not append a raw internal engine code as user copy (today: ENGINE_INTERNAL verbatim), saw «${statusText}»`).toEqual([])
    expect(statusText, 'the failed phase is still announced').toContain('failed')

    // SECURITY-03 canary-clean: failure surfaces never carry caption content.
    const leaked = await page.evaluate(
      ([tokens]) => {
        const texts = ['#transcript-panel [data-testid=transcript-align-error]', '#transcript-panel [data-testid=transcript-align-toast]', '[data-testid=status-bar]']
          .map((selector) => document.querySelector(selector)?.textContent ?? '')
          .join(' ')
          .toLowerCase()
        return (tokens as string[]).filter((token) => token.length >= 6 && /\p{L}{6,}/u.test(token) && texts.includes(token.toLowerCase())).length
      },
      [captionTokens] as const,
    )
    expect(leaked, 'no caption token appears in any failure surface (SECURITY-03)').toBe(0)
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-08.3: work-or-be-unavailable — honest surfacing contract on the unsupported leg', () => {
  test('CC-08.3 (L5 model-unsupported leg): work-or-be-unavailable — either the run works or it fails with the honest surfacing contract', async ({ page, context }) => {
    test.setTimeout(RUN_TIMEOUT_MS)
    const { audit } = await setupAlignProject(page, context)

    await clickAlign(page)
    await assertRunStarted(page)
    await acceptConfirmIfPresent(page)
    const outcome = await waitForOutcome(page, RUN_TIMEOUT_MS)

    if (outcome === 'failure') {
      // The unavailable side of work-or-be-unavailable (e.g. a resolution the
      // whisper-only worker cannot load) → the surfacing contract MUST hold:
      // human primary line, coded secondary detail, clean status bar.
      const chip = page.getByTestId('transcript-align-error')
      await expect(chip).toBeVisible()
      const ownText = await chip.evaluate((el) => [...el.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent ?? '').join(' '))
      expect(ownText.toLowerCase(), 'human-readable primary message names the action').toContain('align failed')
      expect(ownText, `primary human line carries no raw engine code, saw «${ownText}»`).not.toMatch(RAW_CODE_TOKEN)
      const detailLines = await page.$$eval('[data-testid=transcript-panel] span, [data-testid=transcript-panel] div, [data-testid=transcript-panel] small, [data-testid=transcript-panel] p', (elements) => elements.map((element) => (element.textContent ?? '').trim()).filter((text) => text !== ''))
      expect(detailLines.some((text) => CODE_SHAPE.test(text)), 'coded reason rides a visible secondary detail line').toBe(true)
      const statusText = await page.getByTestId('status-bar').innerText()
      expect(rawCodeLeaks(statusText), 'no raw internal engine code as status-bar user copy').toEqual([])
    } else {
      const tee = await page.evaluate(() => (globalThis as unknown as { __asrTee?: TeeEvent[] }).__asrTee ?? [])
      expect(outcome, `align neither completed honestly nor surfaced the failure contract (tee: ${JSON.stringify(tee.map((e) => ({ t: e.t, code: e.error?.code ?? null })))})`).toBe('success')
      expect(await alignedWordCount(page), 'the work side of work-or-be-unavailable: aligned words > 0').toBeGreaterThan(0)
    }
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-08.5: app-path senate-veterans align word-timing MAE within 1.5× the direct-ASR baseline', () => {
  test('CC-08.5: app-path senate-veterans align word-timing MAE stays within 1.5× the direct-ASR baseline', async ({ page, context }, testInfo) => {
    test.setTimeout(RUN_TIMEOUT_MS)
    const { counters, audit } = await setupAlignProject(page, context)

    await clickAlign(page)
    await assertRunStarted(page)
    await acceptConfirmIfPresent(page)
    const outcome = await waitForOutcome(page, RUN_TIMEOUT_MS)
    if (outcome !== 'success') {
      const tee = await page.evaluate(() => (globalThis as unknown as { __asrTee?: TeeEvent[] }).__asrTee ?? [])
      await test.info().attach('u08-cc085-diagnostics', { body: JSON.stringify({ outcome, events: tee.map((e) => ({ t: e.t, code: e.error?.code ?? null })) }) })
    }
    expect(outcome, 'the app-path align completes (precondition for the MAE envelope)').toBe('success')

    // Direct-ASR words: the run's own `job:segments` (tee), and post-align
    // word states through the frozen transcript bridge per imported block.
    const tee = await page.evaluate(() => (globalThis as unknown as { __asrTee?: TeeEvent[] }).__asrTee ?? [])
    const asrWords = tee.filter((event) => event.t === 'job:segments').flatMap((event) => event.segments?.flatMap((segment) => segment.words) ?? [])
    expect(asrWords.length, 'the real run produced word tokens (non-vacuity)').toBeGreaterThan(0)

    const ids = await blockIds(page)
    const words = await page.evaluate((blocks) => (window as unknown as { __zipTranscriptBridge?: TranscriptBridge }).__zipTranscriptBridge === undefined ? null : blocks.flatMap((id) => (window as unknown as { __zipTranscriptBridge?: TranscriptBridge }).__zipTranscriptBridge?.getWordTimings(id) ?? []), ids)
    expect(words, 'post-align word states readable').not.toBeNull()
    if (words === null) return

    const captionTokens = vttCueTokens(REF_CAPTIONS)
    expect(captionTokens.length, 'the committed VTT carries a real token stream (0 would make every token invariant vacuous)').toBeGreaterThan(0)
    expect(words.length, 'token count invariant (vtt tokens == post-align words)').toBe(captionTokens.length)
    expect(countVttCues(REF_CAPTIONS), 'cue count baseline').toBeGreaterThan(0)

    // In-page text witness: DOM word texts equal the reference VTT tokens.
    const captionTextMismatch = await page.evaluate(
      ([tokens]) => {
        const domTokens: string[] = []
        for (const row of document.querySelectorAll('[data-testid=transcript-row]')) for (const word of row.querySelectorAll('[data-testid=transcript-word]')) domTokens.push(word.textContent ?? '')
        if (domTokens.length !== (tokens as string[]).length) return -1
        return (tokens as string[]).filter((token, index) => domTokens[index] !== token).length
      },
      [captionTokens] as const,
    )
    expect(captionTextMismatch, 'post-align word texts are the reference captions verbatim (compare in-page; text never printed)').toBe(0)

    const groundTruth = (JSON.parse(readFileSync(join(REPO_ROOT, `fixtures/harness/ground-truth/${CORPUS_CLIP}.json`), 'utf8')) as { words: Array<{ text: string; start: number; end: number }> }).words
    const gtNorm = groundTruth.map((word) => normalizeToken(word.text))
    const captionNorm = captionTokens.map((token) => normalizeToken(token))
    const gtIndices = monotoneGtIndices(captionNorm, gtNorm)

    const alignedErrors: number[] = []
    let alignedCount = 0
    words.forEach((word, index) => {
      if (word.timing !== 'aligned') return
      alignedCount += 1
      const gtIndex = gtIndices[index]!
      if (gtIndex < 0) return
      const gt = groundTruth[gtIndex]!
      alignedErrors.push((Math.abs(word.start - gt.start) + Math.abs(word.end - gt.end)) / 2)
    })
    expect(alignedCount, 'non-vacuity: matched words are aligned (never all-estimated success)').toBeGreaterThan(0)
    expect(alignedErrors.length, 'aligned, GT-correspondent words feed the MAE').toBeGreaterThan(0)

    // Direct-ASR baseline measured in the SAME run over the same GT (the
    // "direct transcription" comparator): monotone ASR→GT correspondence,
    // same per-word two-sided time error (frozen align-mae definition).
    const asrNorm = asrWords.map((word) => normalizeToken(word.text))
    const asrToGt = monotoneGtIndices(asrNorm, gtNorm)
    const directErrors: number[] = []
    asrWords.forEach((word, index) => {
      const gtIndex = asrToGt[index]!
      if (gtIndex < 0) return
      const gt = groundTruth[gtIndex]!
      directErrors.push((Math.abs(word.start - gt.start) + Math.abs(word.end - gt.end)) / 2)
    })
    expect(directErrors.length, 'direct-ASR words correspond to GT (the baseline set is populated)').toBeGreaterThan(0)

    const meanMs = (errors: number[]): number => (errors.reduce((sum, error) => sum + error, 0) / errors.length) * 1_000
    const alignedMae = meanMs(alignedErrors)
    const directMae = meanMs(directErrors)
    testInfo.annotations.push({ type: 'cc085-mae-ms', description: JSON.stringify({ alignedMae: Math.round(alignedMae), directAsrMae: Math.round(directMae), aligned: alignedCount, direct: directErrors.length }) })
    expect(alignedMae, `app-path align wordTimingMAE ${Math.round(alignedMae)} ms exceeds 1.5× the same-run direct-ASR baseline ${Math.round(directMae)} ms`).toBeLessThanOrEqual(1.5 * directMae)

    // Spike-artifact ceiling on the SAME clip + GT (read, never invented; the
    // frozen align-mae row selection — whisper-tiny T2 wasm, ok:true).
    const spike = spikeCorpusMaeBaseline()
    testInfo.annotations.push({ type: 'cc085-spike-row', description: JSON.stringify({ baselineMs: spike.value, source: spike.source }) })
    expect(alignedMae, `wordTimingMAE ${Math.round(alignedMae)} ms exceeds 1.5× spike baseline ${spike.value} ms (${spike.source})`).toBeLessThanOrEqual(1.5 * spike.value)

    expect(counters.blocked, 'tests never touch the network').toEqual([])
    expect(counters.modelHost, 'model bytes served from the local cache route').toBeGreaterThan(0)
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})

test.describe('CC-08.6: a failed align applies NOTHING — no undo step, zero aligned words, text invariant', () => {
  test('CC-08.6 (regression pin): a failed align applies NOTHING — no undo step, zero aligned words, text + cue count unchanged', async ({ page, context }) => {
    test.setTimeout(5 * 60_000)
    const { audit, undoBase } = await setupAlignProject(page, context, { blockModelBytes: true })
    await snapshotTrack(page)
    const wordsBefore = await totalWordCount(page)

    await clickAlign(page)
    const outcome = await waitForOutcome(page, 120_000)
    expect(outcome, 'the forced failure surfaces (never a silent hang)').toBe('failure')

    expect(await page.getByTestId('transcript-align-toast').count(), 'a failed align never shows the success toast').toBe(0)
    expect(await alignedWordCount(page), 'error applies nothing: no word flipped to aligned').toBe(0)
    expect(await totalWordCount(page), 'word count invariant holds across the failure').toBe(wordsBefore)
    const after = await compareTrack(page)
    expect(after.identical, 'text + cue count byte-unchanged after the failure').toBe(true)
    const undoAfter = await page.evaluate(() => (window as unknown as { __zipTranscriptBridge?: TranscriptBridge }).__zipTranscriptBridge?.getHistory().undoCount ?? -1)
    expect(undoAfter, 'no apply → no history step (frozen CC-108.5 align-never-commits semantics, app path)').toBe(undoBase)

    expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
  })
})
