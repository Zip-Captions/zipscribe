// CC-114.3 (L5, chromium, production build): the WORKER-IMPORT half of the
// #50 surfacing family — the frozen worker-boot-failure.spec.ts proves the
// broken-shell surfacing (SW-install corruption → coded WORKER_BOOT at
// Start); THIS leg proves the other mechanism named in US-114.2: blocking
// the ASR worker's OWN module import makes `new Worker(...)` fail, and the
// shipped EnginePort.onBootFailure seam (src/state/services/engine-port.ts
// :87-126, bootFailed/notifyBootFailure — the real worker-boot detector
// jobs.ts:666 folds into WORKER_BOOT) is what surfaces it ≤ 2 s from Start.
//
// Harness (sanctioned route block, fresh profile — the mechanisms measured
// probe-first under Playwright 1.64.1): the worker chunk URL is intercepted
// on BOTH paths the bytes can take. (1) The SW precache install fetch
// (resourceType 'fetch', SW context — invisible to page routes) is answered
// 200 text/javascript with a HARNESS-POISON module (`throw new Error(...)`)
// — the install SURVIVES (a 200 is a 200), and the poisoned bytes enter the
// precache cache. (2) The renderer-side worker script request (page-
// attributed — measured: page routes DO see dedicated-worker script
// requests; a pre-activation import takes this path) is registered AFTER
// routeAsrNetwork — Playwright runs the most-recently-added handler first —
// and abort()ed, every other request route.fallback()s to the untouched ASR
// policy. Whichever path `new Worker(...)` takes, the worker's OWN module
// import fails: cache-served poison throws at module evaluation, or the
// aborted request never delivers bytes. The SW stays ACTIVATED (witness
// below), so the synchronous isServiceWorkerInstallBroken() branch
// (jobs.ts:736) is provably inert — the coded status can only come from the
// EnginePort.onBootFailure seam.
//
// The leg MEASURES elapsed from Start to the coded failure; the spec floor
// (2 000 ms, § Risks) is the contract and stays asserted as-is. Coded copy
// follows the frozen patterns: [data-testid=job-error] / toast-detail,
// codes-only (SECURITY-03), canary never.
import { expect, test } from '@playwright/test'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import { attachSecurityGuards, CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { CANARY_MARKER } from '../../src/test-support/redaction'
import { assertFixture, boot, intakeMedia, startTinyJob } from './helpers/truth-harness'

const PREVIEW_BASE = 'http://127.0.0.1:4310'
const SURFACE_TIMEOUT_MS = 30_000 // generous probe — the ASSERTED contract is the 2 s floor below
const SPEC_FLOOR_MS = 2_000

/** Coded, code-only copy (SECURITY-03): uppercase code tokens, the toast
 *  detail's ' · ' join and separators only — no prose, no content. */
const CODE_ONLY = /^[A-Z0-9_]+(?:\s*·\s*[A-Z0-9_]+)*$/u

/** The vite-emitted ASR worker chunk (assets/asr.worker-<hash>.js) — the
 *  dedicated module worker createWorker('asr') constructs on first post. */
const ASR_WORKER_URL = /\/assets\/asr\.worker[^/]*\.js/u

interface ImportBlockHit {
  name: string
  resourceType: string
  /** ms since the route was armed. */
  t: number
}

test.describe('CC-114.3 (L5): ASR worker module import blocked → onBootFailure seam surfaces coded WORKER_BOOT within 2 s of Start', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-114.3: worker script import aborted (real Worker-constructor failure) → WORKER_BOOT-coded status ≤ 2 s from Start via the EnginePort seam', async ({ page, context }) => {
    test.setTimeout(120_000)
    assertFixture()
    assertModelCachePresent()
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    const audit = attachSecurityGuards(context, page)
    await routeAsrNetwork(page, PREVIEW_BASE, counters)

    // (1) Context route: the SW precache install fetch for the worker chunk
    // (SW-context request — page routes never see it; measured). Answered
    // 200 so the install SURVIVES (broken-shell stays inert), but the
    // cached bytes are the harness poison: the module throws at evaluation,
    // so a cache-served worker import fails on its OWN module.
    const POISON_BODY = 'throw new Error("unit-114 harness: poisoned ASR worker module")'
    const importBlockHits: ImportBlockHit[] = []
    const armedAt = Date.now()
    await context.route('**/asr.worker*.js', async (route) => {
      const request = route.request()
      const name = request.url().slice(request.url().lastIndexOf('/') + 1)
      importBlockHits.push({ name, resourceType: request.resourceType(), t: Date.now() - armedAt })
      if (request.resourceType() === 'script') return route.abort('failed')
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: POISON_BODY })
    })
    // (2) Page route registered AFTER routeAsrNetwork: most-recently-added
    // page handler runs first. The dedicated-worker script request is
    // page-attributed (measured — a media-worker script request is seen
    // here), so a pre-activation worker import is aborted outright; every
    // other request route.fallback()s to the untouched ASR policy.
    await page.route('**/*', async (route) => {
      const request = route.request()
      if (ASR_WORKER_URL.test(request.url())) {
        const name = request.url().slice(request.url().lastIndexOf('/') + 1)
        importBlockHits.push({ name, resourceType: request.resourceType(), t: Date.now() - armedAt })
        return route.abort('failed')
      }
      await route.fallback()
    })

    await boot(page)
    await intakeMedia(page)

    await startTinyJob(page)
    const startedAt = Date.now()
    const codedFailure = page.locator('[data-testid=job-error], [data-testid=toast-detail]').filter({ hasText: /WORKER|BOOT/iu })
    let surfacedAt = -1
    try {
      await codedFailure.first().waitFor({ state: 'visible', timeout: SURFACE_TIMEOUT_MS })
      surfacedAt = Date.now() - startedAt
    } catch {
      surfacedAt = Date.now() - startedAt // timed out — the measurement goes into the red message
    }

    // ── Prerequisite: the harness really intercepted the worker chunk's
    // OWN bytes — the precache install fetch it serves POISONED and/or the
    // renderer-side script request it aborts (every hit is a request for
    // the asr.worker chunk itself; the frozen leg's witness verified a
    // different request class, this one names the chunk and path taken). ──
    const hitSummary = JSON.stringify(importBlockHits.map((hit) => `${hit.name}:${hit.resourceType}@${String(hit.t)}ms`))
    expect(importBlockHits.length, `the ASR worker chunk's own URL was intercepted by the harness — poisoned precache bytes and/or an aborted script request (hits: ${hitSummary})`).toBeGreaterThanOrEqual(1)
    expect(importBlockHits.every((hit) => /^asr\.worker[^/]*\.js$/u.test(hit.name)), `every intercepted hit is the ASR worker chunk itself; hits: ${hitSummary}`).toBe(true)

    // ── Seam-path witness: the SW install is HEALTHY here (no context
    // route poisoned the precache), so isServiceWorkerInstallBroken() is
    // false and the synchronous broken-shell branch (jobs.ts:736) cannot
    // have produced the status — the EnginePort.onBootFailure seam did. ──
    const swState = await page.evaluate(async () => {
      try {
        await navigator.serviceWorker.ready
      } catch {
        /* never resolves on a broken install — the null witness below */
      }
      const registration = (await navigator.serviceWorker.getRegistration?.()) ?? null
      return {
        active: registration?.active?.state ?? null,
        installing: registration?.installing?.state ?? null,
        waiting: registration?.waiting?.state ?? null,
      }
    })
    expect(swState.active, `the service worker install must be healthy for this seam-path leg (a dead install would route the failure through the broken-shell branch instead); registration: ${JSON.stringify(swState)}`).not.toBeNull()

    // ── #50: never silent — a WORKER/BOOT-coded status must appear ──
    const surfaced = surfacedAt >= 0 && surfacedAt < SURFACE_TIMEOUT_MS
    expect(surfaced, `#50: worker import failure stayed SILENT — no WORKER/BOOT-coded job-error/toast surfaced after ${String(surfacedAt)}ms (Start left inert-silent)`).toBe(true)

    // ── The measured contract: ≤ 2 s from Start (spec floor, not loosened) ──
    expect(surfacedAt, `failure surfaced ${String(surfacedAt)}ms after Start — the spec floor is 2000ms (report the measurement, do NOT loosen it)`).toBeLessThanOrEqual(SPEC_FLOOR_MS)

    // ── Codes-only copy (SECURITY-03) ──
    const codeSlots: string[] = []
    for (const selector of ['[data-testid=job-error]', '[data-testid=toast-detail]']) {
      const located = page.locator(selector)
      const count = await located.count()
      for (let i = 0; i < count; i += 1) codeSlots.push(((await located.nth(i).textContent()) ?? '').trim())
    }
    const coded = codeSlots.filter((text) => /WORKER|BOOT/iu.test(text))
    expect(coded.length, 'a WORKER/BOOT-class coded failure renders in a code slot (status job-error or toast detail)').toBeGreaterThanOrEqual(1)
    for (const text of codeSlots) {
      expect(text, `the coded surface must render codes only, never prose: "${text}"`).toMatch(CODE_ONLY)
    }
    const canaryLeak = codeSlots.filter((text) => text.includes(CANARY_MARKER))
    expect(canaryLeak, 'canary never appears on the failure surfaces').toEqual([])

    // ── Honest capability reflection at the Start affordance (#50 req. 1) ──
    const popoverText = ((await page.getByTestId('transcribe-popover').textContent().catch(() => '')) ?? '')
    const startDisabled = await page.getByTestId('transcribe-start-button').isDisabled().catch(() => false)
    const popoverCarriesCode = /[A-Z][A-Z0-9_]{3,}/u.test(popoverText)
    expect(popoverCarriesCode || startDisabled, `the Start affordance still silently offers a doomed run — popover carries no code and Start is enabled (popover: "${popoverText}")`).toBe(true)

    expect(audit.external, 'no non-allowlisted host was touched').toEqual([])
    expect(counters.blocked, 'the harness blocked only the same-origin worker script — no policy host was aborted').toEqual([])
  })
})
