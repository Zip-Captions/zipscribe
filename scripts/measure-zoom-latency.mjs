#!/usr/bin/env node
// CC-122.1 measurement harness — zoomKey input→state p95 under a sustained
// 6× CDP CPU throttle at 10 000-block density.
//
// DEV TOOL — reportable evidence for CC-122.1 [MANUAL] (the unit report's
// Measurements section). It is NEVER wired into CI and never runs inside a
// test suite: the #93 doctrine (docs/spikes/2026-12-01/02-frozen-e2e-flake-
// determinism*.md) forbids perf assertions in regular suites — the frozen
// gate (e2e/timeline/perf-10k-latency.spec.ts) stays byte-untouched and CI
// runs it as-is; this script is the OUTSIDE-the-frozen-spec measurement the
// unit's [RULING] asks for, run at unit time before/after the fix.
//
// The estimator mirrors the frozen gate's zoomKey category verbatim in
// spirit: 6 discarded warmups, 5 rounds × 30 samples, the measureZoom
// predicate (bridge pxPerSec moved) polled on a 2 ms timer, bounded
// inter-round settle, per-round p95 over non-stalled samples, verdict =
// MEDIAN of the per-round p95 (never min/best-of). Budget 16 ms — the frozen
// P95_BUDGET_MS — is printed as a reference line with a headroom column
// (margin = 16 − median); the verdict is DATA for the report, not a gate:
// the script exits 0 on a successful measurement either way, non-zero only
// on harness failure (boot/bridge/non-vacuity-guard).
//
// Usage (preview build must ALREADY be running — this script never builds
// or serves):
//   screen -dmS zipprev-w5 bash -c 'corepack pnpm run preview -- --port 4181 --strictPort >> .night/preview-w5.log 2>&1'
//   node scripts/measure-zoom-latency.mjs
// Env: UX_PORT (default 4181). Port 4173/4174/9222 are refused (those belong
// to the frozen e2e/audit harnesses — never measure against them).
//
// SECURITY-03: prints numbers, verdicts and codes only — no fixture names,
// no transcript/caption content; the page's console/pageerror channels are
// counted, never echoed. Non-origin hosts are route-blocked (the
// .night/qa-208.mjs routeLocal pattern: same-origin continues, everything
// else aborts and counts).
//
// Optional: if the page exposes `window.__zipZoomProfile` (task-breakdown
// marks the builder may add while profiling), the script prints them — it
// never requires them.
import { chromium } from '@playwright/test'

const PORT = Number(process.env.UX_PORT ?? 4181)
const FORBIDDEN_PORTS = [4173, 4174, 9222]
const ORIGIN = `http://127.0.0.1:${PORT}`
const SRC = '/fixtures/speech-2min.mp4'
const BLOCK_COUNT = 10_000
const BATCH = 500
const THROTTLE_RATE = 6
const P95_BUDGET_MS = 16
const ZOOM_SAMPLES = 30
const ZOOM_ROUNDS = 5
const ZOOM_WARMUPS = 6
const ZOOM_SETTLE_MS = 120
const ZOOM_IDLE_CEILING_MS = 400
const SAMPLE_BUDGET_MS = 500

// MEDIA_ASSET verbatim from tests/unit/workbench/helpers/fake-engine.ts
// (the frozen spec's boot furniture — inlined so this dev tool stays
// self-contained; keep the two in sync if the fixture changes).
const MEDIA_ASSET = {
  id: 'ASSET_test_video_1',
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
}
// SAMPLE_SPEAKERS verbatim from tests/unit/editor/helpers/fixture-project.ts.
const SAMPLE_SPEAKERS = [
  { id: 'SPK_1', label: 'Speaker 1', color: '#4c8dff' },
  { id: 'SPK_2', label: 'Speaker 2', color: '#ff6b6b' },
]

// perfBlocksFrom formula verbatim from tests/unit/timeline/helpers/
// timeline-fixture.ts: block k spans [k·0.012, k·0.012 + 0.01], text ==
// words joined (invariant 2 so `captions-import` accepts), synthetic ids.
function perfBlocksFrom(index, count) {
  const blocks = []
  for (let j = 0; j < count; j++) {
    const k = index + j
    const start = Math.round(k * 0.012 * 1000) / 1000
    const end = Math.round((start + 0.01) * 1000) / 1000
    const mid = Math.round((start + 0.005) * 1000) / 1000
    blocks.push({
      id: `blk_perf_${String(k)}`,
      start,
      end,
      text: `w${String(k)}a w${String(k)}b`,
      words: [
        { text: `w${String(k)}a`, start, end: mid },
        { text: `w${String(k)}b`, start: mid, end },
      ],
      speakerId: 'SPK_1',
    })
  }
  return blocks
}

// The frozen gate's p95 / median definitions (verbatim).
const p95 = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)] ?? Number.POSITIVE_INFINITY
}
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

// The frozen gate's measureZoom (FR-11.5): 2 ms-timer polling of the state-
// change predicate, -1 stall semantics, identical budget — zoom-only.
const SAMPLER = `
window.__zipMeasure = (() => {
  const br = () => window.__zipTimelineBridge
  if (!br) throw new Error('bridge missing')
  async function measureZoom(dispatch, changed, budgetMs) {
    const t0 = performance.now()
    await dispatch()
    let waited = 0
    while (!changed() && waited < budgetMs) {
      await new Promise((r) => setTimeout(r, 2))
      waited = performance.now() - t0
    }
    if (!changed()) return -1
    return performance.now() - t0
  }
  return { measureZoom }
})()
`

async function bootAndSeed(page) {
  await page.goto(`${ORIGIN}/?ziptest=1`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => Boolean(window.__zipEditorBridge), undefined, { timeout: 20_000 })
  await page.evaluate(([asset, src]) => window.__zipEditorBridge?.openProjectWithMedia(asset, src), [MEDIA_ASSET, SRC])
  await page.waitForFunction(() => window.__zipEditorBridge?.getEditorState().videoReady === true, undefined, { timeout: 20_000 })
  const batches = Array.from({ length: BLOCK_COUNT / BATCH }, (_, i) => perfBlocksFrom(i * BATCH, BATCH))
  await page.evaluate(
    ([all, speakers]) => {
      const bridge = window.__zipEditorBridge
      if (!bridge) throw new Error('editor bridge gone')
      for (let i = 0; i < all.length; i++) {
        const reject = bridge.command('captions-import', { blocks: all[i], speakers: i === 0 ? speakers : undefined, replace: i === 0 })
        if (reject !== null) throw new Error(`seed batch ${i} rejected: ${reject.code}`)
      }
    },
    [batches, SAMPLE_SPEAKERS],
  )
  await page.waitForFunction(() => window.__zipTimelineBridge?.getTimelineState().blockCount === 10_000, undefined, { timeout: 60_000 })
}

async function measure(page) {
  await page.evaluate(SAMPLER)
  return page.evaluate(
    async ({ samples, warmups, rounds, settleMs, idleCeilingMs, budgetMs }) => {
      const br = () => window.__zipTimelineBridge
      const p95In = (values) => {
        const sorted = [...values].sort((a, b) => a - b)
        return sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)] ?? Number.POSITIVE_INFINITY
      }
      // The frozen gate's bounded inter-round settle (FR-11.5): a pause,
      // then a capped await-idle probe (two consecutive quiet frames).
      const settle = async () => {
        await new Promise((resolve) => requestAnimationFrame(() => resolve()))
        await new Promise((resolve) => requestAnimationFrame(() => resolve()))
        await new Promise((resolve) => setTimeout(resolve, settleMs))
        const deadline = performance.now() + idleCeilingMs
        while (performance.now() < deadline) {
          const a = performance.now()
          await new Promise((resolve) => requestAnimationFrame(() => resolve()))
          const b = performance.now()
          await new Promise((resolve) => requestAnimationFrame(() => resolve()))
          const c = performance.now()
          if (b - a < 50 && c - b < 50) break
        }
      }
      // Discarded warmups (frozen CC-10.2 discipline: net-neutral, the
      // first-interaction JIT/GC spike lands outside the recorded samples).
      for (let i = 0; i < warmups; i++) {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: i % 2 === 0 ? '=' : '-', metaKey: true, bubbles: true, cancelable: true }))
      }
      await settle()
      const roundP95 = []
      const allSamples = []
      for (let round = 0; round < rounds; round++) {
        const roundSamples = []
        for (let i = 0; i < samples; i++) {
          const zoomIn = (round * samples + i) % 2 === 0
          const key = zoomIn ? '=' : '-'
          const before = br().getTimelineState().pxPerSec
          const sample = await window.__zipMeasure.measureZoom(
            () => {
              window.dispatchEvent(new KeyboardEvent('keydown', { key, metaKey: true, bubbles: true, cancelable: true }))
            },
            () => (zoomIn ? br().getTimelineState().pxPerSec > before : br().getTimelineState().pxPerSec < before),
            budgetMs,
          )
          roundSamples.push(sample)
          allSamples.push(sample)
        }
        roundP95.push(p95In(roundSamples.filter((v) => v >= 0)))
        if (round + 1 < rounds) await settle()
      }
      return { roundP95, allSamples, finalBlockCount: br().getTimelineState().blockCount }
    },
    { samples: ZOOM_SAMPLES, warmups: ZOOM_WARMUPS, rounds: ZOOM_ROUNDS, settleMs: ZOOM_SETTLE_MS, idleCeilingMs: ZOOM_IDLE_CEILING_MS, budgetMs: SAMPLE_BUDGET_MS },
  )
}

async function main() {
  if (!Number.isFinite(PORT) || PORT <= 0) {
    console.error('UX_PORT must be a positive integer')
    process.exit(2)
  }
  if (FORBIDDEN_PORTS.includes(PORT)) {
    console.error(`refusing port ${String(PORT)} — the frozen e2e/audit harnesses own ${FORBIDDEN_PORTS.join('/')}; measure on a dedicated preview (default 4181)`)
    process.exit(2)
  }
  const browser = await chromium.launch()
  try {
    const context = await browser.newContext()
    const page = await context.newPage()
    // routeLocal pattern (.night/qa-208.mjs): same-origin continues,
    // EVERYTHING else aborts and counts (the preview serves /fixtures and
    // /wasm itself — no disk fallback needed).
    const blocked = []
    await page.route('**/*', async (route) => {
      const url = route.request().url()
      if (url.startsWith(`${ORIGIN}/`)) return route.continue()
      blocked.push(new URL(url).host)
      return route.abort('blockedbyclient')
    })
    // Console hygiene: count the page's console/pageerror channels, never
    // echo their content (SECURITY-03).
    let consoleLines = 0
    page.on('console', () => {
      consoleLines += 1
    })
    let pageErrors = 0
    page.on('pageerror', () => {
      pageErrors += 1
    })
    // Arm the throttle BEFORE boot (the determinism batteries' page-creation
    // arming — .night/throttle-register.mjs precedent).
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE_RATE })
    console.log(`throttled rate=${String(THROTTLE_RATE)} armed before boot`)

    await bootAndSeed(page)
    const results = await measure(page)

    const total = results.allSamples.length
    const stalls = results.allSamples.filter((v) => v === -1).length
    const real = results.allSamples.filter((v) => v >= 0)
    // The frozen gate's non-vacuity floor, as a TOOL guard: below it the
    // measurement is invalid (exit 1) — it is not a budget verdict.
    if (results.finalBlockCount !== BLOCK_COUNT || real.length < total * 0.9 || real.some((v) => v <= 0)) {
      console.error(
        `measurement invalid — finalBlockCount=${String(results.finalBlockCount)} realMoves=${String(real.length)}/${String(total)} stalls=${String(stalls)} (non-vacuity floor: ≥ 90 % real moves, every counted sample > 0)`,
      )
      process.exitCode = 1
      return
    }
    const med = median(results.roundP95)
    const margin = P95_BUDGET_MS - med
    const fmt = (v) => v.toFixed(2)
    console.log('')
    console.log(`origin ${ORIGIN} · throttle ${String(THROTTLE_RATE)}× · ${String(ZOOM_ROUNDS)} rounds × ${String(ZOOM_SAMPLES)} samples · ${String(ZOOM_WARMUPS)} warmups · blockCount ${String(results.finalBlockCount)}`)
    console.log(`round p95 (ms): ${results.roundP95.map(fmt).join(', ')}`)
    console.log(`median-of-rounds p95: ${fmt(med)} ms`)
    console.log(`budget ${fmt(P95_BUDGET_MS)} ms · margin = ${String(P95_BUDGET_MS)} − median = ${fmt(margin)} ms`)
    console.log(`stalls: ${String(stalls)}/${String(total)} · real moves: ${String(real.length)}/${String(total)}`)
    console.log(
      margin > 0
        ? `verdict: UNDER BUDGET — median ${fmt(med)} ms < ${String(P95_BUDGET_MS)} ms (headroom ${fmt(margin)} ms)`
        : `verdict: OVER BUDGET — median ${fmt(med)} ms ≥ ${String(P95_BUDGET_MS)} ms (margin ${fmt(margin)} ms)`,
    )
    // Optional builder profiling marks — printed when the page exposes
    // them, never required (the script works without any marks).
    const profile = await page.evaluate(() => window.__zipZoomProfile ?? null)
    if (profile !== null && profile !== undefined) {
      console.log(`page profile marks (window.__zipZoomProfile): ${JSON.stringify(profile)}`)
    }
    const blockedHosts = [...new Set(blocked)]
    console.log(`console lines: ${String(consoleLines)} · page errors: ${String(pageErrors)} · blocked non-origin hosts: ${String(blockedHosts.length)}${blockedHosts.length > 0 ? ` (${blockedHosts.join(', ')})` : ''}`)
  } catch (error) {
    // Harness failure only — codes/numbers, never page content. Is the
    // preview actually running on UX_PORT?
    console.error(`measurement harness failed: ${String((error && error.message) || error).slice(0, 200)}`)
    console.error(`is a preview build running on ${ORIGIN}? (corepack pnpm run preview -- --port ${String(PORT)} --strictPort)`)
    process.exitCode = 1
  } finally {
    await browser.close()
  }
}

await main()
