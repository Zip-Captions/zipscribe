// CC-101.5 (L5, chromium): axe scan on the shell (0 critical/serious) +
// keyboard-only region focus on the PRODUCTION build. The axe scan runs in
// Playwright per the device policy (axe-core stays out of jsdom suites); the
// project is seeded through the ziptest bridge so the scan covers the
// populated shell, not only the empty state.
//
// unit-121 (CC-121.2 / FR-121.2) APPENDS a second describe below: the
// computed-contrast legs issue #102's verification note asked for. The two
// CC-101.5 legs stay green WITHOUT edits — additive only ([RULING] 4).
import { expect, test, type Page } from '@playwright/test'
import { MEDIA_ASSET } from '../../tests/unit/workbench/helpers/fake-engine'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import { attachSecurityGuards, PREVIEW_BASE } from '../pwa/helpers/pwa-harness'
import { assertFixture, boot, intakeMedia, startTinyJob } from '../status/helpers/truth-harness'
import { contrastRatio } from '../../tests/helpers/wcag-contrast'

async function seededShell(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => Boolean(window.__zipWorkbenchBridge), undefined, { timeout: 20_000 })
  await page.evaluate((asset) => window.__zipWorkbenchBridge?.openProject(asset), MEDIA_ASSET)
  await expect(page.getByTestId('panel-sidebar')).toBeVisible({ timeout: 10_000 })
}

test.describe('CC-I2.8 CC-101.5: axe clean + keyboard-only region focus', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('CC-101.5 CC-I2.8: axe reports 0 critical/serious violations on the shell', async ({ page }) => {
    test.setTimeout(120_000)
    // DYNAMIC import: `@axe-core/playwright` is an approved devDep not yet
    // installed — a static import would fail SPEC COLLECTION (even for the
    // gates-scaffold child run, whose tests are all `test.skip`ped below),
    // breaking the existing `pnpm test:e2e` gate. Deferred to the test body:
    // the intended GREENFIELD RED lands here as an unresolved import until the
    // builder installs the package (unit-05 fast-check precedent).
    const { AxeBuilder } = await import('@axe-core/playwright')
    await seededShell(page)
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
    const blocking = results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
    expect(blocking.map((violation) => `${violation.id}: ${violation.description}`), 'intent exit gate pre-figured: 0 critical/serious on shell views').toEqual([])
  })

  test('CC-101.5 CC-I2.8: Alt+1/2/3 focus the regions keyboard-only on the built app', async ({ page }) => {
    test.setTimeout(90_000)
    await seededShell(page)
    const activeRegion = () => page.evaluate(() => (document.activeElement instanceof Element ? document.activeElement.getAttribute('data-region') : null))
    await page.keyboard.press('Alt+1')
    await expect.poll(activeRegion, { timeout: 5_000, message: 'Alt+1 focuses the sidebar region' }).toBe('sidebar')
    await page.keyboard.press('Alt+2')
    await expect.poll(activeRegion, { timeout: 5_000, message: 'Alt+2 focuses the preview stage' }).toBe('stage')
    await page.keyboard.press('Alt+3')
    await expect.poll(activeRegion, { timeout: 5_000, message: 'Alt+3 focuses the timeline' }).toBe('timeline')
  })
})

// ── unit-121 (CC-121.2 / FR-121.2, issue #102): computed-contrast legs ─────
// The gate whose absence let the violation persist: getComputedStyle color vs
// the EFFECTIVE rendered background (walk up while transparent — the disabled
// header buttons paint on their own --bg-raised #1c2027; the transparent
// .ws-project-name input climbs to the header's --bg-panel) + the WCAG
// relative-luminance math SHARED with the L2 suite
// (tests/helpers/wcag-contrast.ts), on the production preview build, in
// empty / loaded / error states. The error state borrows the sanctioned
// broken-shell route of e2e/status/worker-boot-failure.spec.ts (context.route
// abort of the asr.worker chunk + routeAsrNetwork) — that spec is frozen
// here, not modified.

interface HeaderControlSample {
  key: string
  disabled: boolean
  /** getComputedStyle color — the label's paint color. */
  color: string
  /** The first OPAQUE background found walking up from the control; null
   *  when the walk never resolved (the spec's failure case: an unresolved
   *  effective background mis-measures raw token vs page bg and reddens the
   *  leg by design). */
  effectiveBackground: string | null
  /** True when the walk climbed past the control itself (the transparent
   *  .ws-project-name case). */
  resolvedFromAncestor: boolean
}

/** Enumerate the header controls actually present and resolve each one's
 *  EFFECTIVE background. Returns one sample per control found; controls
 *  absent from the DOM are skipped (never phantom-measured). */
async function sampleHeaderControls(page: Page): Promise<HeaderControlSample[]> {
  return page.evaluate(() => {
    const controls = [
      { key: 'project-name', selector: '[data-testid="project-name"]' },
      { key: 'transcribe-button', selector: '[data-testid="transcribe-button"]' },
      { key: 'export-button', selector: '[data-testid="export-button"]' },
      // The ⋯ menu button rides the enabled-button invariant: it is the
      // enabled header BUTTON whose color is --text-primary (#e8eaed) — the
      // value the unit brief pins for enabled controls. (Transcribe is
      // .ws-button-primary #fff — pinned alongside, workbench.css:167.)
      { key: 'pwa-menu-button', selector: '.shell-pwa-menu-button' },
    ]
    const header = document.querySelector('[data-testid="workbench-shell"] header')
    if (header === null) return []
    const alphaOf = (value: string): number => {
      const match = /^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(value)
      if (match === null) return 1
      return match[1] === undefined ? 1 : Number(match[1])
    }
    return controls.flatMap((control) => {
      const element = header.querySelector(control.selector)
      if (element === null) return []
      const style = getComputedStyle(element)
      let node: Element = element
      let background = style.backgroundColor
      let climbed = false
      // Walk up while the background is transparent. Semi-transparent
      // (< 1) mid-walk backgrounds are out of scope — every header surface
      // is opaque (2026-12-08 CSS audit: --bg-raised buttons, --bg-panel
      // header, transparent project-name input).
      while (alphaOf(background) === 0 && node.parentElement !== null) {
        node = node.parentElement
        climbed = true
        background = getComputedStyle(node).backgroundColor
      }
      return [
        {
          key: control.key,
          disabled: (element as HTMLButtonElement).disabled === true,
          color: style.color,
          effectiveBackground: alphaOf(background) === 0 ? null : background,
          resolvedFromAncestor: climbed,
        },
      ]
    })
  })
}

/** The dark theme must be the rendered theme — the unit-121 measurements
 *  (#5c6470 / #9aa2ad on #1c2027) are dark-theme values; a light-theme
 *  render would measure a different, out-of-scope contract (the light token
 *  is frozen byte-identical, [RULING] 2). Default settings are theme:'dark'
 *  (settings.ts), so a fresh context renders dark. */
async function expectDarkTheme(page: Page): Promise<void> {
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark', undefined, { timeout: 10_000 })
}

function sampleMap(samples: HeaderControlSample[]): string {
  const disabled = samples.filter((sample) => sample.disabled).map((sample) => sample.key)
  const enabled = samples.filter((sample) => !sample.disabled).map((sample) => sample.key)
  return `disabled=[${disabled.join(', ')}] enabled=[${enabled.join(', ')}]`
}

function assertDisabledControlsClearAA(samples: HeaderControlSample[], state: string): void {
  for (const sample of samples.filter((sample) => sample.disabled)) {
    expect(
      sample.effectiveBackground,
      `${state}/${sample.key}: the effective background must resolve (walk up while transparent) — an unresolved background mis-measures raw token vs page bg and reddens this leg by design`,
    ).not.toBeNull()
    const ratio = contrastRatio(sample.color, sample.effectiveBackground ?? 'rgb(0, 0, 0)')
    const origin = sample.resolvedFromAncestor ? 'resolved from an ancestor' : 'the control paints it itself'
    expect(
      ratio,
      `${state}/${sample.key}: disabled label ${sample.color} on effective background ${sample.effectiveBackground} (${origin}) = ${ratio.toFixed(2)}:1 — the AA mandate is ≥ 4.5:1 (design.md § Focus/a11y, issue #102)`,
    ).toBeGreaterThanOrEqual(4.5)
  }
}

test.describe('CC-121.2: disabled header-control computed contrast ≥ 4.5:1 (empty / loaded / error)', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('CC-121.2: EMPTY state — every disabled header control clears ≥ 4.5:1 against its effective background (non-vacuous: issue #102 measured 2.73:1 here)', async ({ page }) => {
    test.setTimeout(60_000)
    await page.goto('/?ziptest=1')
    await page.waitForFunction(() => Boolean(window.__zipWorkbenchBridge), undefined, { timeout: 20_000 })
    await expect(page.getByTestId('workbench-shell')).toBeVisible({ timeout: 20_000 })
    await expectDarkTheme(page)
    const samples = await sampleHeaderControls(page)
    // Record the empirical map BEFORE asserting — the observation survives a
    // RED run (and a future absence-only state is documented, not guessed).
    test.info().annotations.push({ type: 'observation', description: `EMPTY header controls: ${sampleMap(samples)}` })
    const disabled = samples.filter((sample) => sample.disabled)
    expect(disabled.length, 'EMPTY must present at least one disabled header control — non-vacuity is mandated (the 2.73:1 measurement lives in this state)').toBeGreaterThanOrEqual(1)
    assertDisabledControlsClearAA(samples, 'EMPTY')
  })

  test('CC-121.2: LOADED state — disabled controls clear ≥ 4.5:1 AND the enabled header controls keep their frozen colors (the re-pin must not touch them)', async ({ page }) => {
    test.setTimeout(90_000)
    await seededShell(page)
    await expectDarkTheme(page)
    const samples = await sampleHeaderControls(page)
    const disabled = samples.filter((sample) => sample.disabled)
    // Record the empirical map BEFORE asserting — and if the state presents
    // no disabled header control, that observation IS the leg's output
    // (adversary F-1 fix — FR-121.2 + § Risks: EVERY state's leg records
    // absence explicitly, mirroring the ERROR leg below; an all-enabled
    // LOADED state never passes its disabled side with zero measurements
    // silently). The enabled invariants below are this leg's non-vacuity
    // guard; the disabled loop asserts per sample it actually finds.
    test.info().annotations.push({
      type: 'observation',
      description:
        disabled.length === 0
          ? `LOADED state presented no disabled header control: ${sampleMap(samples)} — recorded per FR-121.2/§ Risks (the token is global; empty + error measure the fix)`
          : `LOADED header controls: ${sampleMap(samples)}`,
    })
    // The enabled-button invariant (FR-121.2): the re-pin changes ONLY
    // --text-disabled (the :disabled consumers) — every enabled header
    // control keeps its color. --text-primary = #e8eaed = rgb(232, 234, 237).
    // Asserted FIRST so the RED phase verifies the enabled pins empirically
    // even while the disabled-token leg is red.
    const enabled = new Map(samples.filter((sample) => !sample.disabled).map((sample) => [sample.key, sample]))
    expect(enabled.get('project-name')?.color, 'LOADED: the enabled project-name input keeps --text-primary #e8eaed (unchanged by the re-pin)').toBe('rgb(232, 234, 237)')
    expect(enabled.get('pwa-menu-button')?.color, 'LOADED: the enabled ⋯ header button keeps --text-primary #e8eaed (unchanged by the re-pin)').toBe('rgb(232, 234, 237)')
    expect(enabled.get('transcribe-button')?.color, 'LOADED: the enabled Transcribe button keeps .ws-button-primary #fff (workbench.css:167 — untouched by the re-pin)').toBe('rgb(255, 255, 255)')
    assertDisabledControlsClearAA(samples, 'LOADED')
  })

  test('CC-121.2: ERROR state — the sanctioned broken-worker shell measures its disabled header controls at ≥ 4.5:1 (absence recorded explicitly, never a phantom)', async ({ page, context }) => {
    test.setTimeout(180_000)
    assertFixture()
    assertModelCachePresent()
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    const audit = attachSecurityGuards(context, page)
    await routeAsrNetwork(page, PREVIEW_BASE, counters)
    const blockedHits: string[] = []
    // CONTEXT route, not page route (the worker-boot-failure measurement):
    // the dedicated-worker script fetch is context/SW-surfaced — a page
    // route never sees the asr.worker-*.js request.
    await context.route('**/asr.worker*.js', (route) => {
      blockedHits.push(route.request().url())
      void route.fulfill({ status: 404, contentType: 'text/plain', body: 'blocked by unit-121 contrast harness' })
    })
    await boot(page)
    await intakeMedia(page)
    await startTinyJob(page)
    // The error-state gate: the WORKER/BOOT coded surface — the same proof
    // worker-boot-failure.spec.ts uses. We borrow the ROUTE, not its 2 s
    // contract (that stays CC-114.3's frozen leg).
    await page.locator('[data-testid=job-error], [data-testid=toast-detail]').filter({ hasText: /WORKER|BOOT/iu }).first().waitFor({ state: 'visible', timeout: 30_000 })
    expect(blockedHits.length, 'the harness really blocked the ASR worker chunk').toBeGreaterThanOrEqual(1)
    await expectDarkTheme(page)
    const samples = await sampleHeaderControls(page)
    const disabled = samples.filter((sample) => sample.disabled)
    // Record the empirical map BEFORE asserting — and if the state presents
    // no disabled header control, that observation IS the leg's output (spec
    // § Risks: the token is global — empty + loaded carry the fix; never fail
    // on a phantom control. Morning flag, not a blocker).
    test.info().annotations.push({
      type: 'observation',
      description:
        disabled.length === 0
          ? `ERROR state presented no disabled header control: ${sampleMap(samples)} — recorded per spec § Risks (the token is global; empty + loaded carry the fix)`
          : `ERROR header controls: ${sampleMap(samples)}`,
    })
    if (disabled.length > 0) assertDisabledControlsClearAA(samples, 'ERROR')
    expect(audit.external, 'no non-allowlisted host was touched').toEqual([])
  })
})
