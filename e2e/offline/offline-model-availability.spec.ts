// CC-206.1–CC-206.4 (L5, chromium, production build on 4310): the #71 offline
// model-availability legs, on the sanctioned `e2e/pwa/**` harness pattern
// (SW-controlling boot via warmShell, `context.setOffline(true)`, model bytes
// from the LOCAL `.cache/models` via the shared `routeAsrNetwork` spy — tests
// never touch the internet, settings.yml testing.determinism), fresh browser
// profile per leg.
//
// ════════════════════════ MEASURED ROOT CAUSES (authoring repro 2026-11-28,
// ════════════════════════ fresh profiles, this harness; + gh issue #71
// ════════════════════════ evidence docs/ux-review-evidence/2026-11-27/J-08{,b}/)
//
// ROOT CAUSE #1 — the panel download path (CC-206.1). TWO defects, both in
// `src/ui/pwa/OfflineModelsPanel.tsx`:
//   (a) NO progress UI exists to move: the panel's manager `emit` handler
//       (lines 107–109) handles `model:confirm-required` ONLY — the
//       `model:progress` events (`src/engine/model/manager.ts:257,269`) are
//       dropped, and the panel renders no `role=progressbar` and no MB
//       counter anywhere (row states are just button label 'Downloading…' vs
//       'Remove'). J-08b measured exactly this: row `whisper-base …
//       Downloading…` with `bars: []` for the whole window.
//   (b) The #71 5-minute "hang" is the >100 MB confirm gate holding a
//       ZERO-byte sequence behind a label that says "Downloading…":
//       `manager.loadModel` without `confirmed` emits `model:confirm-required`
//       and awaits (manager.ts:245–249) until the panel's
//       `model-download-confirm-button` is clicked — J-08/J-08b never clicked
//       it, so NOTHING fetched (status `cache empty`, storage unchanged,
//       zero failed requests — matches `network-failed.txt` being EMPTY for
//       the panel step). The download itself works when the gate is answered
//       (frozen CC-204.6 `?ziptest=1` leg proves base→Remove) — so these legs
//       boot `/?ziptest=1` (harness auto-confirm, panel line 156) and pin the
//       progress UI as THE red: progressbar absent / never moving.
//
// ROOT CAUSE #2 — cached model fails offline with ENGINE_INTERNAL (CC-206.2).
// The failing request, MEASURED (J-08 `network-failed.txt`, reproduced by
// this leg): BOTH silero-vad (VAD) fetches die offline —
//   net::ERR_INTERNET_DISCONNECTED http://127.0.0.1:<port>/.cache/models/silero-vad/onnx/model.onnx
//   net::ERR_INTERNET_DISCONNECTED https://huggingface.co/onnx-community/silero-vad/resolve/e71cae…/onnx/model.onnx
// Chain: the ASR worker answers offline presence from the verified cache
// (`asr.worker.ts:216 modelSpecPresence` → true for the panel-stored tiny),
// then reads silero bytes ONLY from `zipscribe-models`
// (`asr.worker.ts:117 cachedSileroBytes` → `matchCached(SILERO_HF_URL,'')`).
// The panel/seed download paths put the whisper spec's files + runtimeWasm
// (`cache.ts planEntries`) but NEVER silero — the ONLY writer of the silero
// entry is the ONLINE worker load (`asr.worker.ts:128 cachedOrMirrorSileroBytes`).
// Panel-cached + never-transcribed-offline-first ⇒ miss ⇒
// `createWhisperEngine` succeeds (bytes cached) ⇒ `createSileroScorer`
// falls through to `fetchSileroBytes` (`src/engine/asr/adapters/silero-vad.ts:64`)
// → the two URLs above → offline both die → catch posts
// `model:error ENGINE_INTERNAL 'model_load_failed'` (asr.worker.ts:282) —
// 0 rows, popover open (J-08 `offlineTiny`: ENGINE_INTERNAL at ~1 s).
// Denylist interaction: the SW route table (`pwa.config.ts`) deliberately has
// NO route for `/.cache/models/` (test-server furniture, vite.config.ts
// § servedModelMirror) and BYPASSES model hosts entirely (FR-204.2 /
// cache-policy audit) — so the verified `zipscribe-models` cache is the ONLY
// legal offline source for silero bytes. A model is "Stored" per
// `modelSpecPresence` while the run is NOT offline-usable: the presence query
// and the worker's real offline dependency set DISAGREE (the #60 one-truth
// family). Builder map: make the panel/seeding/ensure path populate silero
// (same canonical key `canonicalModelCacheKey(SILERO_HF_URL)`) — or gate
// `modelSpecPresence`/`isOfflineReady` on the full runtime dependency set —
// and keep FR-204.2 legs green (no SW route to model hosts, no precache of
// model bytes; CC-206.5 pins those surfaces byte-exact).
// HARNESS CAVEAT (measured 2026-11-28): with `?ziptest=1`, a page RELOAD
// resets the in-page `hasLocalMediaLinked` flag (src/app/real-asr-lane.ts:17),
// which nulls the ASR lanes (context.ts:320) — an un-re-armed leg then hangs
// at "transcribing" with no worker, no error, no request (scripted-lane
// artifact; #71's walk had no ziptest and failed in ≈1 s). The leg re-arms
// the real lane offline-safe via the sanctioned seedMediaHandle+relinkMedia
// pair before Start; with the lane armed the repro is exact: both silero
// fetches die `net::ERR_INTERNET_DISCONNECTED` (this leg's attachment matches
// J-08 network-failed.txt) and the run lands ZERO new rows.
//
// CC-206.3 (uncached offline fast-fail): today the failure IS fast and coded
// (`job-error` NETWORK ≤ 5 s — existing CC-204.2 leg stays green) but the
// copy is a bare token (#71 defect 3, #65 family). These legs assert the
// NEW copy STRUCTURE (FR-206.4): a visible `toast-primary`-shape human line
// (existing toast markup, Workbench.tsx:464–468) + the CODE only in the
// secondary line ⇒ RED today (no toast renders for job failures;
// `TOAST_PRIMARY_COPY` has no NETWORK entry).
//
// CC-206.4 (one cache truth): the panel row, the ports.ts presence query
// (surfaced via the jobs-slice `offline-badge` in the Transcribe popover —
// the ONLY UI consumer of `createProductionModelCache().listCached`) and the
// panel storage estimate must agree for the same model in the same boot —
// STATUS-BAR TEXT IS NOT ASSERTED (unit-114 is rewriting the status bar in
// parallel; orchestrator-agreed carve-out).
//
// NON-VACUITY: panel downloads are started from ZERO — the preview server's
// CI seed-set (`/.cache/ci-registry.json`, OfflineModelsPanel.tsx:71–91) is
// 404-routed in the legs that must cache via the PANEL (rows provably start
// "Make available offline"); `whisper-base` is `seeding: false` in
// models/ci-registry.json (J-08 measured) so its download leg starts honest
// regardless; every completion asserts bytes actually moved (model-host
// counter > 0 / storage-estimate delta floors). SECURITY-03: rows/toasts are
// asserted as codes/structures; the canary scan rides attachSecurityGuards.
import { expect, test, type Page } from '@playwright/test'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import {
  attachSecurityGuards,
  CANARY_BLOCKS,
  CHILD,
  CHILD_REASON,
  editorBlockCount,
  ensurePrecache,
  openAppWithBridges,
  openProjectWithLocalMedia,
  PREVIEW_BASE,
  startTranscription,
  TAXI_ASSET,
  TAXI_FINGERPRINT,
  taxiBytesBase64,
  warmShell,
} from '../pwa/helpers/pwa-harness'

const TINY_ID = 'whisper-tiny_timestamped@51724429'
const BASE_ID = 'whisper-base_timestamped@608c49e6'

const MB = 1_000_000

function modelRow(page: Page, id: string) {
  return page.getByTestId(`offline-model-row-${id}`)
}

async function openPanel(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'More' }).click()
  await page.getByRole('menuitem', { name: /offline models/iu }).click()
  await expect(page.getByTestId('offline-cache-panel')).toBeVisible({ timeout: 10_000 })
  await expect(page.getByTestId('offline-cache-panel').getByText('Checking cached models…')).toHaveCount(0, { timeout: 15_000 })
}

async function closePanel(page: Page): Promise<void> {
  await page.getByTestId('offline-models-close').click()
  await expect(page.getByTestId('offline-cache-panel')).toHaveCount(0)
}

/** The panel's raw `persistenceDeps.estimateStorage()` line (navigator.storage
 *  estimate in production) — the storage-estimate half of the truth triangle. */
async function panelEstimateBytes(page: Page): Promise<number> {
  const text = await page.locator('.ws-offline-panel-copy', { hasText: 'Estimated device storage' }).innerText({ timeout: 10_000 })
  const match = /Estimated device storage: ([\d.]+) (B|KB|MB|GB)/u.exec(text)
  if (match?.[1] === undefined || match[2] === undefined) throw new Error(`unparsable storage estimate: «${text}»`)
  const scale = { B: 1, KB: 1_000, MB: 1_000_000, GB: 1_000_000_000 }[match[2]] ?? 1
  return Number.parseFloat(match[1]) * scale
}

/** The row's size figure (entry.bytes when stored, registry bytes otherwise). */
async function rowSizeBytes(page: Page, id: string): Promise<number> {
  const text = await modelRow(page, id).innerText()
  const match = /([\d.]+) (B|KB|MB|GB)/u.exec(text)
  if (match?.[1] === undefined || match[2] === undefined) throw new Error(`unparsable row size in «${text}»`)
  const scale = { B: 1, KB: 1_000, MB: 1_000_000, GB: 1_000_000_000 }[match[2]] ?? 1
  return Number.parseFloat(match[1]) * scale
}

/** Install a MutationObserver on the panel BEFORE the click: every transient
 *  progress render is captured (a fast local fetch renders few frames — the
 *  observer is why "MOVES or monotonic-to-100" is honestly assertable). */
async function installProgressObserver(page: Page): Promise<void> {
  await page.getByTestId('offline-cache-panel').evaluate((el) => {
    const w = window as unknown as { __zip206: { bars: number[]; mb: string[]; barWhileDownloading: boolean; mbWhileDownloading: boolean } }
    w.__zip206 = { bars: [], mb: [], barWhileDownloading: false, mbWhileDownloading: false }
    const scan = (): void => {
      const downloading = [...el.querySelectorAll('button')].some((button) => (button.textContent ?? '').includes('Downloading…'))
      for (const bar of el.querySelectorAll('[role=progressbar]')) {
        const raw = Number(bar.getAttribute('aria-valuenow'))
        w.__zip206.bars.push(Number.isFinite(raw) ? raw : Number.NaN)
      }
      const mb = el.textContent?.match(/\d+(?:\.\d+)? MB (?:of|\/) \d+(?:\.\d+)? MB/gu) ?? []
      if (mb.length > 0) {
        w.__zip206.mb.push(...mb)
        if (downloading) w.__zip206.mbWhileDownloading = true
      }
      if (downloading && el.querySelector('[role=progressbar]') !== null) w.__zip206.barWhileDownloading = true
    }
    new MutationObserver(scan).observe(el, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-valuenow', 'disabled'] })
    scan()
  })
}

function modelCacheReady(): boolean {
  try {
    assertModelCachePresent()
    return true
  } catch {
    return false
  }
}

test.describe('CC-206.1: "Make available offline" shows moving progress and lands Stored (chromium)', () => {
  test.skip(CHILD, CHILD_REASON)
  test.use({ serviceWorkers: 'allow' })

  test('CC-206.1: panel download → role=progressbar MOVES + MB counter → Stored + storage delta; Remove reverses', async ({ page, context }, testInfo) => {
    test.skip(!modelCacheReady(), 'model cache missing — run `pnpm models:fetch` (setup step)')
    test.setTimeout(300_000)
    const audit = attachSecurityGuards(context, page)
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    await routeAsrNetwork(page, PREVIEW_BASE, counters)
    await warmShell(page, PREVIEW_BASE, '/?ziptest=1')
    await ensurePrecache(page)
    await openAppWithBridges(page)

    await openPanel(page)
    const baseRow = modelRow(page, BASE_ID)
    // Non-vacuity: whisper-base is `seeding: false` in models/ci-registry.json
    // (J-08 measured "Make available offline") — this download starts from ZERO
    // through the PANEL path, not from a seeded preview-server state.
    await expect(baseRow.getByRole('button', { name: /make available offline/iu }), 'the row starts uncached (the download must be the panel\'s own)').toBeVisible({ timeout: 15_000 })
    const baselineEstimate = await panelEstimateBytes(page)

    await installProgressObserver(page)
    const t0 = Date.now()
    await baseRow.getByRole('button', { name: /make available offline/iu }).click()

    // Completion (generous but finite — spec US-206.1 "generous but finite
    // window"; 210 MB over the local mirror + route is seconds, #71's 5 min
    // with ZERO bytes is the defect).
    await expect(baseRow.getByRole('button', { name: /remove/iu }), 'the panel download COMPLETES to Stored (Remove offered)').toBeVisible({ timeout: 180_000 })
    const wallMs = Date.now() - t0
    // spec US-206.1: "record measured wall time either way" (annotation rides
    // the junit report; number only — SECURITY-03 safe).
    testInfo.annotations.push({ type: 'cc206.1-panel-download-wall-ms', description: String(wallMs) })

    const observed = await page.evaluate(() => (window as unknown as { __zip206: { bars: number[]; mb: string[]; barWhileDownloading: boolean; mbWhileDownloading: boolean } }).__zip206)
    // THE red (root cause #1a): today the panel renders NO progressbar at all.
    expect(observed.bars.length, 'role=progressbar rendered during the download (FR-206.2 — #71 measured bars: [])').toBeGreaterThan(0)
    expect(observed.barWhileDownloading, 'the progressbar was visible WHILE the row said "Downloading…" (not a completion flash)').toBe(true)
    expect(observed.mbWhileDownloading, 'the MB counter rendered while downloading (FR-206.2)').toBe(true)
    const bars = observed.bars.filter((value: number) => Number.isFinite(value))
    expect(bars.every((value: number) => value >= 0 && value <= 100), `progress bounded 0..100: ${bars.join(',')}`).toBe(true)
    expect(bars.every((value: number, index: number) => index === 0 || value >= (bars[index - 1] ?? 0)), `progress monotonic non-decreasing (no faked easing): ${bars.join(',')}`).toBe(true)
    const distinct = new Set(bars).size
    expect(distinct >= 2 || bars.at(-1) === 100, `progress MOVES: >= 2 distinct values or monotonic to 100 (spec § Risks); saw «${bars.join(',')}»`).toBe(true)
    expect(observed.mb.length, 'the MB counter text rendered at least once («X MB of Y MB»)').toBeGreaterThan(0)

    // Stored truth + storage-estimate delta floor (whisper-base ≈ 210 MB).
    await closePanel(page)
    await openPanel(page)
    await expect.poll(() => panelEstimateBytes(page), { message: 'the storage estimate grew when the model landed in the cache', timeout: 45_000, intervals: [1_000] }).toBeGreaterThanOrEqual(baselineEstimate + 40 * MB)
    await expect(baseRow.getByRole('button', { name: /remove/iu })).toBeVisible()

    // Remove reverses honestly.
    await baseRow.getByRole('button', { name: /remove/iu }).click()
    await expect(baseRow.getByRole('button', { name: /make available offline/iu }), 'Remove returns the row to the honest download state').toBeVisible({ timeout: 30_000 })
    await closePanel(page)
    await openPanel(page)
    await expect
      .poll(() => panelEstimateBytes(page), { message: 'the storage estimate fell back after Remove (CacheStorage bytes released)', timeout: 60_000, intervals: [1_000] })
      .toBeLessThan(baselineEstimate + 40 * MB)
    await expect(baseRow, 'the row size renders the registry figure again once uncached').toContainText(/210\.6 MB/u)

    expect(counters.modelHost, 'bytes really moved: the base JSONs came through the (cache-served) model-host route').toBeGreaterThan(0)
    expect(counters.blocked, 'no blocked origins').toEqual([])
    expect(audit.external, 'the panel touched no non-allowlisted host').toEqual([])
  })
})

test.describe('CC-206.2: a panel-cached model transcribes OFFLINE to completion (chromium)', () => {
  test.skip(CHILD, CHILD_REASON)
  test.use({ serviceWorkers: 'allow' })

  test('CC-206.2: panel-cached whisper-tiny → setOffline → reload → Start COMPLETES with rows, no ENGINE_INTERNAL', async ({ page, context }) => {
    test.skip(!modelCacheReady(), 'model cache missing — run `pnpm models:fetch` (setup step)')
    test.setTimeout(420_000)
    const audit = attachSecurityGuards(context, page)
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    await routeAsrNetwork(page, PREVIEW_BASE, counters)
    // Defeat the preview CI seed-set (spec § Risks: "legs must cache via the
    // PANEL path … never trust seeded state"). Registered AFTER routeAsrNetwork
    // so it wins (last-added route checked first).
    await page.route('**/.cache/ci-registry.json', (route) => route.fulfill({ status: 404, body: 'seeding defeated (CC-206.2 non-vacuity)' }))
    await warmShell(page, PREVIEW_BASE, '/?ziptest=1')
    await ensurePrecache(page)
    await openAppWithBridges(page)

    await openPanel(page)
    const tinyRow = modelRow(page, TINY_ID)
    await expect(tinyRow.getByRole('button', { name: /make available offline/iu }), 'tiny starts UNCACHED here (seed-set defeated — the cache below is 100% the panel\'s doing)').toBeVisible({ timeout: 15_000 })
    await tinyRow.getByRole('button', { name: /make available offline/iu }).click()
    await expect(tinyRow.getByRole('button', { name: /remove/iu }), 'the PANEL cached whisper-tiny').toBeVisible({ timeout: 180_000 })
    expect(counters.modelHost, 'the panel download moved bytes (model-host route served the pinned JSONs)').toBeGreaterThan(0)
    await closePanel(page)

    const projectId = await openProjectWithLocalMedia(page, {
      asset: TAXI_ASSET,
      src: '/fixtures/taxi-en-accented-1.mp4',
      blocks: CANARY_BLOCKS,
      name: 'cc206-offline-tiny',
      fingerprint: TAXI_FINGERPRINT,
      fileBytesBase64: taxiBytesBase64(),
      fileType: 'video/mp4',
    })

    // Offline repro capture (the root-cause evidence this unit must document):
    const failedRequests: string[] = []
    const offlineConsole: string[] = []
    context.on('requestfailed', (request) => {
      const url = request.url()
      if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('about:')) return
      failedRequests.push(`${request.failure()?.errorText ?? 'failed'} ${url.slice(0, 160)}`)
    })
    page.on('console', (message) => offlineConsole.push(`${message.type()}: ${message.text().slice(0, 200)}`))

    audit.reset()
    // Drop the route spy BEFORE going offline: `route.continue()` on an
    // offline request PENDINGs (measured 2026-11-28: routed offline legs hang
    // instead of failing), which would mask #71's ENGINE_INTERNAL as a hang.
    // Unrouted, the worker's silero fetch hits the real offline network →
    // requestfailed → the coded failure — the actual user experience (SW-served
    // shell/boot is unaffected: controlled requests never reach the route).
    await page.unroute('**/*')
    await context.setOffline(true)
    try {
      // Prerequisites (the #71 "what works" section must reproduce here, else
      // the leg fails for the WRONG reason): SW-controlling offline boot.
      await openAppWithBridges(page)
      await expect(page.getByTestId('workbench-shell'), 'the shell boots offline from the SW (root cause NOT in the shell)').toBeVisible({ timeout: 20_000 })
      await expect(page.getByTestId('offline-chip'), 'the Offline chip renders (offline engaged)').toBeVisible({ timeout: 10_000 })
      // The persisted project opens offline (local File handle — proven
      // offline-safe by the frozen CC-204.2 editing/burn-in legs), carrying
      // its 1 seeded canary block (the rows floor below is > that).
      await page.getByTestId(`project-open-${projectId}`).click()
      await expect.poll(() => editorBlockCount(page), { message: 'the stored project opens offline with its seeded block', timeout: 30_000 }).toBeGreaterThan(0)
      // Re-arm the REAL ASR lane after the offline reload (measured authoring
      // repro 2026-11-28): `hasLocalMediaLinked` is an in-PAGE flag
      // (src/app/real-asr-lane.ts:17) set by the persistence bridge's relink —
      // a reload resets it, and under `?ziptest=1` a false flag NULLS the
      // ASR/diarize lanes (context.ts:320 `nullAsrDiarizeWorkers`), so
      // `postAsr` is swallowed and the job hangs at "transcribing" with no
      // worker, no error and no request — a scripted-lane artifact, NOT the
      // production behavior #71 measured (their walk had no ziptest). The
      // sanctioned seedMediaHandle+relinkMedia pair re-arms it offline-safe
      // (in-page fake handle, bytes already in the test process — no network;
      // the real-user equivalent is the IDB-persisted FileSystemHandle).
      const relinkKind = await page.evaluate(
        async ([pid, fp, b64, type]) => {
          const p = (window as unknown as {
            __zipPersistenceBridge?: {
              seedMediaHandle(projectId: string, handleLike: { queryPermission(d?: { mode?: string }): Promise<string>; getFile(): Promise<File> }, fingerprint: unknown): Promise<void>
              setProbeResult(fingerprint: unknown): void
              relinkMedia(projectId: string): Promise<{ kind: string }>
            }
          }).__zipPersistenceBridge
          if (p === undefined) throw new Error('persistence bridge missing (ziptest=1)')
          const bin = atob(b64)
          const bytes = new Uint8Array(bin.length)
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
          p.setProbeResult(fp)
          await p.seedMediaHandle(pid, { queryPermission: async () => 'granted', getFile: async () => new File([bytes], (fp as { name: string }).name, { type }) }, fp)
          return (await p.relinkMedia(pid)).kind
        },
        [projectId, TAXI_FINGERPRINT, taxiBytesBase64(), 'video/mp4'] as const,
      )
      expect(relinkKind, 'offline relink restores silently → real ASR lane armed (real-asr-lane.ts)').toBe('silent')

      await startTranscription(page)

      // Guard: the cached-model run must not surface a spurious coded error.
      // (Measured 2026-11-28: the worker's `model:error ENGINE_INTERNAL` does
      // NOT surface as a `job-error` element here — the #71 red rides the
      // rows floor + the model-host audit + the two silero `requestfailed`
      // lines captured below; this guard just pins "no false error".)
      await expect(page.getByTestId('job-error'), 'NO coded job-error for a panel-cached model').toHaveCount(0, { timeout: 15_000 })
      await expect(page.getByTestId('status-bar'), 'the offline job runs').toContainText('transcribing', { timeout: 60_000 })
      await expect(page.getByTestId('status-bar'), 'the offline job COMPLETES (job:done) with zero network').toContainText(/no model/u, { timeout: 300_000 })
      // Rows floor: the seeded project carries exactly 1 canary block; a
      // completed replace-job on the 30 s taxi clip must land MORE rows.
      await expect.poll(() => editorBlockCount(page), { message: 'cached-model offline transcription produced rows > the 1 seeded block', timeout: 30_000 }).toBeGreaterThanOrEqual(2)
      expect(audit.modelHost, 'the cached-model offline run made ZERO model-host requests (silero included — its bytes must ride zipscribe-models)').toEqual([])
      expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
    } finally {
      await context.setOffline(false)
      await test.info().attach('cc206.2-offline-failed-requests', { body: failedRequests.join('\n') || '(none failed)' })
      await test.info().attach('cc206.2-offline-console', { body: offlineConsole.slice(-60).join('\n') || '(silent)' })
    }
  })
})

test.describe('CC-206.3: uncached offline fast-fails coded, with human copy + secondary code (chromium)', () => {
  test.skip(CHILD, CHILD_REASON)
  test.use({ serviceWorkers: 'allow' })

  test('CC-206.3: uncached model offline → bounded NETWORK-class failure, toast-primary human + code secondary, never silent/hanging', async ({ page, context }) => {
    test.setTimeout(150_000)
    const audit = attachSecurityGuards(context, page)
    await warmShell(page, PREVIEW_BASE, '/?ziptest=1')
    await ensurePrecache(page)
    await openAppWithBridges(page)
    await openProjectWithLocalMedia(page, {
      asset: { id: 'ASSET_206_UNCACHED', name: 'taxi-en-accented-1.mp4', kind: 'video', container: 'mp4', audioCodec: 'aac', videoCodec: 'h264', duration: 29.888, width: 320, height: 180, fps: 10, sampleRate: 16000, channels: 1, fingerprint: TAXI_FINGERPRINT },
      src: '/fixtures/taxi-en-accented-1.mp4',
      blocks: CANARY_BLOCKS,
      name: 'cc206-uncached',
      fingerprint: TAXI_FINGERPRINT,
      fileBytesBase64: taxiBytesBase64(),
      fileType: 'video/mp4',
    })
    audit.reset()

    await context.setOffline(true)
    try {
      await page.getByTestId('transcribe-button').click()
      await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })
      await page.locator('[data-testid=transcribe-model-option][data-model-id*="whisper-base"]').click()
      await page.getByTestId('replace-captions-button').click()

      // Green guards (the honest half #71 measured: fast, coded, no hang):
      await expect(page.getByTestId('job-error'), 'fast coded NETWORK-class failure — bounded (no hang; #71: 1.3 s)').toHaveText(/NETWORK/u, { timeout: 5_000 })
      await expect(page.getByTestId('streaming-segment-row'), 'no spinner rows ever appear').toHaveCount(0)

      // THE red (root cause: copy is a bare token — FR-206.4 / #65 family):
      // a human-worded PRIMARY line (toast-primary shape, Workbench.tsx:465)
      // and the CODE only in the SECONDARY line.
      await expect(page.getByTestId('toast'), 'the failure is never silent — a role=alert toast surfaces (FR-206.4)').toBeVisible({ timeout: 10_000 })
      const primary = (await page.getByTestId('toast-primary').innerText()).trim()
      expect(primary.length, 'the primary line is human copy, not an empty slot').toBeGreaterThanOrEqual(12)
      expect(primary, `the primary line is a human sentence (multi-word), not a bare code token: «${primary}»`).toMatch(/[A-Za-z]{3,}\s+[A-Za-z]{3,}/u)
      expect(primary, `the CODE never leads the primary line: «${primary}»`).not.toMatch(/^[A-Z][A-Z_]*\s*$/u)
      await expect(page.getByTestId('toast-detail'), 'the frozen CODE rides the secondary line (never content-bearing)').toContainText(/NETWORK/u, { timeout: 5_000 })

      // Never silent, never a dead popover: closed OR offering an honest next
      // action (the existing CC-204.2 suggestion is that action).
      const popover = page.getByTestId('transcribe-popover')
      if (await popover.isVisible().catch(() => false)) {
        await expect(popover.getByText(/make available offline/iu), 'an open popover must offer the honest next action').toBeVisible({ timeout: 5_000 })
      }

      expect(audit.modelHost, 'the missing model short-circuits BEFORE fetch — zero model-host attempts').toEqual([])
      expect(audit.bypassedSw, 'the fast-fail reached no network').toEqual([])
      expect(audit.canaryLeaks(), 'canary text never reaches the console').toEqual([])
    } finally {
      await context.setOffline(false)
    }
  })
})

test.describe('CC-206.4: panel vs presence query vs storage estimate report ONE cache truth (chromium)', () => {
  test.skip(CHILD, CHILD_REASON)
  test.use({ serviceWorkers: 'allow' })

  // STATUS-BAR TEXT IS DELIBERATELY NOT ASSERTED (unit-114 rewrites the
  // status bar in parallel — orchestrator-agreed carve-out). The truth
  // triangle here: OfflineModelsPanel row state ⇄ jobs-slice presence
  // (the popover `offline-badge`, the ONLY UI consumer of ports.ts
  // createProductionModelCache().listCached) ⇄ the panel storage estimate.
  test('CC-206.4: stored ⇔ badge ⇔ estimate agree; after Remove all three flip together (same model, fresh hydrations)', async ({ page, context }) => {
    test.skip(!modelCacheReady(), 'model cache missing — run `pnpm models:fetch` (setup step)')
    test.setTimeout(300_000)
    const audit = attachSecurityGuards(context, page)
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    await routeAsrNetwork(page, PREVIEW_BASE, counters)
    await page.route('**/.cache/ci-registry.json', (route) => route.fulfill({ status: 404, body: 'seeding defeated (CC-206.4 non-vacuity)' }))
    await warmShell(page, PREVIEW_BASE, '/?ziptest=1')
    await ensurePrecache(page)
    await openAppWithBridges(page)

    const tinyRow = modelRow(page, TINY_ID)
    const tinyBadge = page.locator('[data-testid=transcribe-model-option][data-model-id*="whisper-tiny"] [data-testid=offline-badge]')

    // Cache via the PANEL from zero (seed-set defeated).
    await openPanel(page)
    await expect(tinyRow.getByRole('button', { name: /make available offline/iu }), 'starts uncached (panel-cached below — never seeded furniture)').toBeVisible({ timeout: 15_000 })
    await tinyRow.getByRole('button', { name: /make available offline/iu }).click()
    await expect(tinyRow.getByRole('button', { name: /remove/iu })).toBeVisible({ timeout: 180_000 })
    const rowBytes = await rowSizeBytes(page, TINY_ID)
    expect(rowBytes, 'the panel row reports the cached model at a plausible size (≈ registry 125 MB, registry floor 60 MB)').toBeGreaterThanOrEqual(60 * MB)
    expect(rowBytes, '… and below an absurd ceiling').toBeLessThanOrEqual(400 * MB)
    // Re-mount the panel: the estimate renders ONCE per mount (panel
    // useEffect) — a stale mount would read the pre-download value.
    await closePanel(page)
    await openPanel(page)
    await expect
      .poll(() => panelEstimateBytes(page), { message: 'the storage estimate rose with the stored bytes', timeout: 60_000, intervals: [1_000] })
      .toBeGreaterThanOrEqual(40 * MB)
    const storedEstimate = await panelEstimateBytes(page)
    await closePanel(page)

    const projectId = await openProjectWithLocalMedia(page, {
      asset: TAXI_ASSET,
      src: '/fixtures/taxi-en-accented-1.mp4',
      blocks: CANARY_BLOCKS,
      name: 'cc206-truth',
      fingerprint: TAXI_FINGERPRINT,
      fileBytesBase64: taxiBytesBase64(),
      fileType: 'video/mp4',
    })

    const openProjectAndOpenPopover = async (): Promise<void> => {
      await page.getByTestId(`project-open-${projectId}`).click()
      await expect.poll(() => editorBlockCount(page), { message: 'the project opened (popover needs a project)', timeout: 30_000 }).toBeGreaterThan(0)
      await page.getByTestId('transcribe-button').click()
      await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })
    }

    // Same model, FRESH hydration of every surface (reload): the ports.ts
    // presence query and the panel must answer IDENTICALLY — stored.
    await openAppWithBridges(page)
    await openProjectAndOpenPopover()
    await expect(tinyBadge, 'ports.ts presence says ready (badge) when the panel row said Stored').toBeVisible({ timeout: 10_000 })
    // THE measured contradiction (#71 defect 4 / spec "same MB figure within
    // rounding"): J-08 measured the panel row `156.9 MB` (entry.bytes incl.
    // runtimeWasm) beside the popover `125 MB` (registry approxBytes) for the
    // SAME stored model — two cache truths. ONE presence query must answer
    // both surfaces identically.
    const popoverSizeText = await page.locator('[data-testid=transcribe-model-option][data-model-id*="whisper-tiny"] .ws-model-size').innerText()
    const popoverMatch = /([\d.]+) (B|KB|MB|GB)/u.exec(popoverSizeText)
    if (popoverMatch?.[1] === undefined || popoverMatch[2] === undefined) throw new Error(`unparsable popover size «${popoverSizeText}»`)
    const popoverBytes = Number.parseFloat(popoverMatch[1]) * ({ B: 1, KB: 1_000, MB: 1_000_000, GB: 1_000_000_000 }[popoverMatch[2]] ?? 1)
    expect(
      Math.abs(rowBytes - popoverBytes),
      `panel row (${rowBytes} B) and the presence-query surface (${popoverBytes} B) must report the SAME size within rounding for the same stored model (#71 measured 156.9 MB vs 125 MB)`,
    ).toBeLessThanOrEqual(Math.max(popoverBytes * 0.1, 2 * MB))
    await page.getByTestId('transcribe-button').click() // toggles the popover closed (Workbench.tsx:1004)
    await expect(page.getByTestId('transcribe-popover')).toHaveCount(0)
    await openPanel(page)
    await expect(tinyRow.getByRole('button', { name: /remove/iu }), 'the panel row still says Stored in the same boot the badge said ready').toBeVisible()
    await closePanel(page)

    // Remove → all three flip together (fresh hydrations again).
    await openPanel(page)
    await tinyRow.getByRole('button', { name: /remove/iu }).click()
    await expect(tinyRow.getByRole('button', { name: /make available offline/iu }), 'Remove is honest in the panel').toBeVisible({ timeout: 30_000 })
    await closePanel(page)
    await openAppWithBridges(page)
    await openProjectAndOpenPopover()
    await expect(tinyBadge, 'the presence query agrees: NOT ready once removed (ONE truth, no #60 contradiction)').toHaveCount(0)
    await page.getByTestId('transcribe-button').click() // toggle closed
    await expect(page.getByTestId('transcribe-popover')).toHaveCount(0)
    await openPanel(page)
    await expect(tinyRow.getByRole('button', { name: /make available offline/iu })).toBeVisible()
    const removedEstimate = await panelEstimateBytes(page)
    expect(removedEstimate, 'the storage estimate came back down after Remove (same-direction truth)').toBeLessThan(storedEstimate)

    expect(counters.modelHost, 'bytes moved through the sanctioned route only during the panel cache').toBeGreaterThan(0)
    expect(audit.external, 'no non-allowlisted hosts').toEqual([])
  })
})
