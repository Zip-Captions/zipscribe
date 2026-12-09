// ADVERSARY unit-122 (#95, CC-122.1) — the measurement harness
// (scripts/measure-zoom-latency.mjs) reviewed against the FROZEN estimator
// doctrine ([RULING] docs/ops/overnight-plan-2026-12-06.md § W5; the #93
// spike records). The harness is a DEV TOOL — reportable evidence, never a
// CI gate — but its estimator must mirror the frozen gate's zoomKey category
// verbatim in spirit: 6 discarded warmups, 5 rounds × 30 samples, 2 ms poll,
// per-round p95 over non-stalled samples, verdict = MEDIAN of the per-round
// p95 (NEVER min/best-of), a REAL 6× CDP CPU throttle, non-origin route
// blocking, numbers-only output (SECURITY-03).
//
// Review outcome (unit report): NO deviation found — the harness's
// measureZoom sampler, p95/median definitions, settle, warmup alternation and
// round pattern are line-for-line the frozen gate's; the budget verdict is
// printed as DATA (exit 0 either way; non-zero only on harness failure),
// which the spec's [MANUAL] report-procedure framing requires. These legs
// PIN the structural facts so a future rewrite cannot silently swap the
// estimator for a min/best-of or drop the real throttle. They read the file
// (the perf-gate-byte-freeze pattern) — structural, not byte-level: the tool
// is NOT frozen, but its estimator semantics are pinned by the [RULING].
import { describe, expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../../helpers/repo'

const CHILD = process.env.ZIPSCRIBE_CHILD === '1'
const CHILD_REASON = 'gates-scaffold child run: authoritative execution is the parent `pnpm test` / verify:unit'

const HARNESS = join(REPO_ROOT, 'scripts/measure-zoom-latency.mjs')

function harnessSource(): string {
  return readFileSync(HARNESS, 'utf8')
}

describe('ADVERSE-122: measurement-harness honesty (the frozen estimator, the real throttle, dev-tool scope)', () => {
  test('ADVERSE-122.15: the harness verdict is the FROZEN estimator — median of per-round p95 over non-stalled samples; min/best-of is structurally absent', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const src = harnessSource()
    expect(src, 'the verdict line computes the MEDIAN over the per-round p95 set').toContain('median(results.roundP95)')
    expect(src, 'no best-of/min over the round p95 set — the [RULING] forbids it').not.toMatch(/Math\.min\(\s*\.{0,3}\s*results\.roundP95/)
    expect(src, 'no best-of/min over the round p95 set (alt spelling)').not.toMatch(/Math\.min\(\s*\.{0,3}\s*roundP95/)
    expect(src, 'per-round p95 is computed over NON-STALLED samples only (the frozen filter)').toContain('roundSamples.filter((v) => v >= 0)')
    // The frozen p95 definition (ceil-index) and median definition ride verbatim.
    expect(src, 'the p95 definition matches the frozen gate (ceil-index over the sorted set)').toContain('Math.ceil(0.95 * sorted.length) - 1')
    expect(src, 'stall semantics: a sample that never saw the state move is -1').toContain('if (!changed()) return -1')
  })

  test('ADVERSE-122.16: the harness carries the FROZEN shape — 6 discarded warmups, 5 rounds × 30 samples, the 2 ms poll, the 500 ms sample budget, the 16 ms reference budget', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const src = harnessSource()
    expect(src).toContain('const ZOOM_SAMPLES = 30')
    expect(src).toContain('const ZOOM_ROUNDS = 5')
    expect(src).toContain('const ZOOM_WARMUPS = 6')
    expect(src).toContain('const ZOOM_SETTLE_MS = 120')
    expect(src).toContain('const ZOOM_IDLE_CEILING_MS = 400')
    expect(src).toContain('const SAMPLE_BUDGET_MS = 500')
    expect(src).toContain('const P95_BUDGET_MS = 16')
    // The frozen gate's zoomKey sampler polls on a 2 ms TIMER (not the rAF
    // quantum — FR-11.5): the state-move contract, not the paint contract.
    expect(src, 'the zoom sampler polls on the frozen 2 ms timer').toContain('setTimeout(r, 2)')
    // Warmups are DISCARDED (dispatched before the recorded rounds, net-neutral
    // alternation) — the first-interaction JIT/GC spike lands outside samples.
    const warmupAt = src.indexOf('for (let i = 0; i < warmups; i++)')
    const roundsAt = src.indexOf('for (let round = 0; round < rounds; round++)')
    expect(warmupAt, 'the warmup loop exists').toBeGreaterThan(-1)
    expect(roundsAt, 'the rounds loop exists').toBeGreaterThan(-1)
    expect(warmupAt, 'warmups run BEFORE the recorded rounds (discarded, not mixed in)').toBeLessThan(roundsAt)
  })

  test('ADVERSE-122.17: the harness arms a REAL 6× CDP CPU throttle BEFORE boot and route-blocks every non-origin host', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const src = harnessSource()
    expect(src, 'the throttle is the real CDP domain call, not a stub').toContain("cdp.send('Emulation.setCPUThrottlingRate'")
    expect(src).toContain('const THROTTLE_RATE = 6')
    expect(src, 'the throttle rides the declared rate constant').toContain('rate: THROTTLE_RATE')
    const armAt = src.indexOf("cdp.send('Emulation.setCPUThrottlingRate'")
    const bootAt = src.indexOf('await bootAndSeed(page)')
    expect(armAt, 'the throttle arming exists').toBeGreaterThan(-1)
    expect(bootAt, 'the boot exists').toBeGreaterThan(-1)
    expect(armAt, 'the throttle is armed BEFORE the boot (the determinism-battery arming order)').toBeLessThan(bootAt)
    // Route blocking: same-origin continues, everything else aborts and counts.
    expect(src, 'every request is routed').toContain("page.route('**/*'")
    expect(src, 'same-origin continues').toContain('url.startsWith(`${ORIGIN}/`)')
    expect(src, 'non-origin requests abort').toContain("route.abort('blockedbyclient')")
  })

  test('ADVERSE-122.18: SECURITY-03 — the harness counts the page console/pageerror channels WITHOUT echoing content', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const src = harnessSource()
    // The console handler takes NO event argument — it cannot reach message
    // content; it only increments a counter.
    expect(src, 'the console channel is counted, never echoed').toMatch(/page\.on\('console', \(\) => \{\s*consoleLines \+= 1/)
    expect(src, 'the pageerror channel is counted, never echoed').toMatch(/page\.on\('pageerror', \(\) => \{\s*pageErrors \+= 1/)
    expect(src, 'the summary prints counts only').toContain('console lines:')
    // The harness-failure path truncates to 200 chars and never prints page content.
    expect(src).toContain('.slice(0, 200)')
  })

  test('ADVERSE-122.19: the harness is a DEV TOOL, never a CI gate — no package.json script and no CI workflow references it', async ({ skip }) => {
    skip(CHILD, CHILD_REASON)
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')) as { scripts?: Record<string, string> }
    for (const [name, command] of Object.entries(pkg.scripts ?? {})) {
      expect(command, `package.json script "${name}" must not wire the measurement harness into a gate`).not.toContain('measure-zoom-latency')
    }
    const ci = readFileSync(join(REPO_ROOT, '.github/workflows/ci.yml'), 'utf8')
    expect(ci, 'CI must not run the measurement harness (the #93 doctrine: perf assertions never live in CI)').not.toContain('measure-zoom-latency')
  })
})