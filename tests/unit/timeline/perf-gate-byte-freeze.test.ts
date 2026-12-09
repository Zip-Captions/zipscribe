// CC-122.4 (L2): the unit-122 frozen surfaces are BYTE-UNTOUCHABLE — the
// [RULING] (docs/ops/overnight-plan-2026-12-06.md § W5, reaffirming the #93
// doctrine) makes the frozen perf gate and its golden math table
// byte-untouchable: this unit is a SRC-SIDE perf unit (Timeline.tsx onViewport
// wiring + the additive setProjectName guard), and the fix must not move a
// single byte of either file below.
//
// The SHA-256 pins mirror the unit-208 W4 overlay.ts byte-freeze pattern
// (tests/unit/style/overlay-import-graph-208.test.ts): read the file, hash
// the current bytes, compare to the constant computed at TESTS_RED authoring.
// A future unit that legitimately changes one of these surfaces updates the
// pin IN THAT UNIT (registry-snapshot freeze-pin doctrine). The git-diff leg
// (reviewer check) stays outside this suite.
import { describe, expect, test } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../helpers/repo'

/** SHA-256 of e2e/timeline/perf-10k-latency.spec.ts at unit-122 TESTS_RED
 *  authoring (branch ai-dlc/caption-studio-ui/unit-122-zoom-commit-latency,
 *  HEAD 0aedd16 — the spec commit). FROZEN by the [RULING]: budget
 *  (P95_BUDGET_MS = 16), estimator (median-of-per-round-p95), samples,
 *  warmups, settle and every non-vacuity guard live in this file. */
const PERF_SPEC_SHA256 = 'e2828d4633744a557530919927c8d7c45891f6de53b9fde5443266ec8b219f44'

/** SHA-256 of fixtures/golden/timeline/viewport-mapping.json at the same
 *  authoring point. FROZEN by the unit's frozen list: the golden table pins
 *  timeToX/xToTime/anchorZoom (its `note` rules are binding) — FR-122.2 keeps
 *  the zoom math byte-identical, so the table must not move either. */
const VIEWPORT_GOLDEN_SHA256 = '7ac5209ac6f2623adfe9d7677dfef5996d14b618b48630730ea6660ab617e659'

function sha256(relPath: string): string {
  return createHash('sha256').update(readFileSync(join(REPO_ROOT, relPath))).digest('hex')
}

describe('CC-122.4: frozen surfaces byte-untouched (unit-122 [RULING])', () => {
  test('CC-122.4: e2e/timeline/perf-10k-latency.spec.ts is byte-frozen (SHA-256 pin)', () => {
    expect(sha256('e2e/timeline/perf-10k-latency.spec.ts'), 'the frozen perf gate is BYTE-FROZEN for unit-122 — the fix lives in the src-side commit path (Timeline.tsx/controller wiring), never in the gate, its budget or its estimator').toBe(PERF_SPEC_SHA256)
  })

  test('CC-122.4: fixtures/golden/timeline/viewport-mapping.json is byte-frozen (SHA-256 pin)', () => {
    expect(sha256('fixtures/golden/timeline/viewport-mapping.json'), 'the zoom-math golden table is BYTE-FROZEN for unit-122 (FR-122.2: the pure math stays byte-identical — the fix must not touch zoomKey/anchorZoom semantics)').toBe(VIEWPORT_GOLDEN_SHA256)
  })
})