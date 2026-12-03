// unit-117 (#64, L5 chromium, PRODUCTION build): the seven #64 defects,
// measured where they were measured — the live DOM of the built app.
//
//   1. ⋯ header button: accessible name "More" (was the bare glyph).
//   2–4. About & licensing / Offline models / model-download confirm:
//        NATIVE <dialog>s opened with showModal() — getByRole('dialog')
//        visible, `:modal`, the background hit-test BLOCKED by the native
//        backdrop/inert (elementFromPoint over a shell control returns the
//        dialog, never the control), focus inside on open, Esc closes
//        (native — no component keybinding), focus returns to the opener.
//        No hand role/aria-modal attributes on the migrated surfaces.
//   5. Export dialog: named via aria-labelledby → its "Export" heading.
//   6. Selected transcript row carries aria-current="true" (moves).
//   7. Style preset cards expose aria-pressed (only the applied one); the
//      offline per-model buttons have DISTINCT accessible names naming the
//      model.
//   8. axe (wcag2a/aa/21a/aa): 0 critical/serious on the shell AND with
//      each migrated dialog open (native dialogs must REDUCE violations).
//
// The #62 dismissal (unit-116) is NOT touched here — its own spec
// (e2e/status/overlay-dismissal.spec.ts) is re-run by this unit's gate to
// prove no regression. SECURITY-03: only testids, roles, aria states,
// names of static chrome and geometry numbers are asserted — no transcript
// content, no file names, no canaries.
// @vitest-environment ignored (Playwright spec)
import { expect, test, type Page } from '@playwright/test'
import { MEDIA_ASSET } from '../../tests/unit/workbench/helpers/fake-engine'
import { CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'

const SRC = '/fixtures/speech-2min.mp4'
const MODEL_HOST = '**huggingface.co/**'

interface EditorBridgeWindow {
  __zipEditorBridge?: { openProjectWithMedia(asset: unknown, srcUrl: string, blocks?: unknown): void }
}

/** Synthetic, SECURITY-03-safe seed blocks (generated words, 3-decimal grid). */
function seedBlocks(): unknown[] {
  return [
    { id: 'blk_a11y_1', start: 0.5, end: 2.5, text: 'alpha beta gamma', words: [{ text: 'alpha', start: 0.5, end: 1.2, timing: 'asr' }, { text: 'beta', start: 1.3, end: 1.9, timing: 'asr' }, { text: 'gamma', start: 2.0, end: 2.5, timing: 'asr' }], speakerId: 'spk_1' },
    { id: 'blk_a11y_2', start: 3.0, end: 5.0, text: 'delta epsilon', words: [{ text: 'delta', start: 3.0, end: 4.1, timing: 'asr' }, { text: 'epsilon', start: 4.2, end: 5.0, timing: 'asr' }], speakerId: 'spk_1' },
    { id: 'blk_a11y_3', start: 6.25, end: 7.75, text: 'zeta eta theta', words: [{ text: 'zeta', start: 6.25, end: 7.0, timing: 'asr' }, { text: 'eta', start: 7.1, end: 7.4, timing: 'asr' }, { text: 'theta', start: 7.5, end: 7.75, timing: 'asr' }], speakerId: 'spk_2' },
  ]
}

async function seedShell(page: Page): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => (window as unknown as EditorBridgeWindow).__zipEditorBridge !== undefined, undefined, { timeout: 20_000 })
  await page.evaluate(([asset, src, blocks]) => (window as unknown as EditorBridgeWindow).__zipEditorBridge?.openProjectWithMedia(asset, src, blocks), [MEDIA_ASSET, SRC, seedBlocks()] as const)
  await expect(page.getByTestId('transcript-row'), 'seeded rows are mounted (export gating needs blocks too)').not.toHaveCount(0, { timeout: 15_000 })
}

function menuButton(page: Page): ReturnType<Page['getByRole']> {
  return page.getByRole('button', { name: 'More' })
}

/** The native-modal witness set for a migrated overlay: real <dialog>,
 *  :modal, NO hand role/aria-modal, focus inside, and the page behind it
 *  hit-test-blocked (elementFromPoint over a shell control resolves to the
 *  dialog — the browser's inert/backdrop, not a hand inert toggle). */
async function assertNativeModal(page: Page, dialogTestId: string): Promise<void> {
  const dialog = page.getByRole('dialog')
  await expect(dialog, `${dialogTestId}: queryable as role=dialog (native implicit role)`).toBeVisible({ timeout: 10_000 })
  await expect(dialog, 'exactly one plain dialog').toHaveCount(1)
  const facts = await dialog.evaluate((el, testId) => {
    const shellControl = document.querySelector<HTMLElement>('[data-testid=export-button]')
    const shellBox = shellControl?.getBoundingClientRect()
    const hit = shellBox !== undefined ? document.elementFromPoint(shellBox.x + shellBox.width / 2, shellBox.y + shellBox.height / 2) : null
    return {
      tag: el.tagName,
      modal: el.matches(':modal'),
      hasRole: el.hasAttribute('role'),
      hasAriaModal: el.hasAttribute('aria-modal'),
      testId: el.getAttribute('data-testid'),
      focusInside: el.contains(document.activeElement),
      backgroundHit: hit !== null && (hit === el || el.contains(hit)),
      expected: testId,
    }
  }, dialogTestId)
  expect(facts.tag, 'native <dialog> element (not a div[role=dialog])').toBe('DIALOG')
  expect(facts.modal, 'opened with showModal() (:modal)').toBe(true)
  expect(facts.hasRole, 'NO hand role attribute (MWG anti-pattern)').toBe(false)
  expect(facts.hasAriaModal, 'NO hand aria-modal attribute').toBe(false)
  expect(facts.testId).toBe(dialogTestId)
  expect(facts.focusInside, 'focus moved INSIDE the modal (was <body> pre-#64)').toBe(true)
  expect(facts.backgroundHit, 'the shell behind the modal is hit-test blocked (native backdrop/inert)').toBe(true)
}

async function focusOnMenuButton(page: Page): Promise<boolean> {
  return page.evaluate(() => document.activeElement !== null && document.activeElement.classList.contains('shell-pwa-menu-button'))
}

// Repo e2e convention (junit-trust credit policy, scripts/lib/criteria-credit.ts):
// a Playwright junit case credits a CC-ID only when the ID LEADS the reporter's
// `name` — which is the whole describe chain — so every journey gets its own
// describe leading its criterion (pattern: e2e/intent/styling-and-export.spec.ts).
test.describe('CC-117.1: the ⋯ button exposes the accessible name "More" (never the glyph) and keeps its menu semantics', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-117.1: the ⋯ button exposes the accessible name "More" (never the glyph) and keeps its menu semantics', async ({ page }) => {
    test.setTimeout(120_000)
    await seedShell(page)
    const button = menuButton(page)
    await expect(button).toBeVisible()
    await expect(button, 'the accessible name is a real word now (#64 defect 1)').toHaveAccessibleName('More')
    await expect(button, 'the visible glyph is unchanged').toHaveText('⋯')
    await expect(button).toHaveAttribute('aria-haspopup', 'menu')
    await expect(button, 'collapsed at rest').toHaveAttribute('aria-expanded', 'false')
    await button.click()
    await expect(page.getByRole('menu', { name: 'More' }), 'the menu still opens (unit-116 surface untouched)').toBeVisible({ timeout: 10_000 })
    await expect(button).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu', { name: 'More' }), 'the registry-routed Escape still dismisses').toHaveCount(0)
    await expect(button).toHaveAttribute('aria-expanded', 'false')
  })
})

test.describe('CC-117.2: About & licensing opens as a native modal — backdrop blocks, Esc closes, focus returns', () => {
  test('CC-117.2: About & licensing opens as a native modal — backdrop blocks the page, Esc closes, focus returns to the ⋯ opener', async ({ page }) => {
    test.setTimeout(120_000)
    await seedShell(page)
    await menuButton(page).click()
    await page.getByRole('menuitem', { name: /about/iu }).click()
    await assertNativeModal(page, 'about-licensing-panel')
    await expect(page.getByRole('dialog'), 'labelled').toHaveAccessibleName(/about/iu)

    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog'), 'native Esc closed it (no component keybinding)').toHaveCount(0)
    await expect(page.getByTestId('about-licensing-panel')).toHaveCount(0)
    expect(await focusOnMenuButton(page), 'focus returned to the ⋯ opener (browser focus-return)').toBe(true)

    // The close button routes through dialog.close() → same onClose wiring.
    await menuButton(page).click()
    await page.getByRole('menuitem', { name: /about/iu }).click()
    await expect(page.getByTestId('about-licensing-panel')).toBeVisible({ timeout: 10_000 })
    await page.getByTestId('about-licensing-close').click()
    await expect(page.getByTestId('about-licensing-panel')).toHaveCount(0)
    expect(await focusOnMenuButton(page), 'close button ALSO returns focus to the opener').toBe(true)
  })
})

test.describe('CC-117.7 CC-117.2: Offline models is a native modal; per-model buttons have distinct model-naming accessible names', () => {
  test('CC-117.2 CC-117.7: Offline models opens as a native modal; the per-model buttons have distinct model-naming accessible names', async ({ page }) => {
    test.setTimeout(150_000)
    await seedShell(page)
    await menuButton(page).click()
    await page.getByRole('menuitem', { name: /offline models/iu }).click()
    await assertNativeModal(page, 'offline-cache-panel')
    await expect(page.getByTestId('offline-cache-panel').getByText('Checking cached models…'), 'rows hydrate from the cache query').toHaveCount(0, { timeout: 20_000 })

    const names = await page.getByTestId('offline-cache-panel').evaluate((panel) => {
      const rows = [...panel.querySelectorAll<HTMLElement>('[data-testid^="offline-model-row-"]')]
      return rows.map((row) => {
        const id = row.getAttribute('data-testid')?.replace('offline-model-row-', '') ?? ''
        return { id, label: row.querySelector('button')?.getAttribute('aria-label') ?? '' }
      })
    })
    expect(names.length, 'every registry row offers its action').toBeGreaterThanOrEqual(4)
    expect(names.every((entry) => entry.label.includes(entry.id)), 'each button name includes its model').toBe(true)
    expect(new Set(names.map((entry) => entry.label)).size, 'ALL button names distinct (#64 defect 7)').toBe(names.length)

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('offline-cache-panel')).toHaveCount(0)
    expect(await focusOnMenuButton(page), 'focus returned to the ⋯ opener').toBe(true)
  })
})

test.describe('CC-117.3: the >100 MB model-download confirm is a native alertdialog modal with autofocus inside', () => {
  test('CC-117.3: the >100 MB model-download confirm is a native alertdialog modal with autofocus inside', async ({ page, context }) => {
    test.setTimeout(120_000)
    await context.route(MODEL_HOST, (route) => route.abort()) // never actually download
    // No ziptest → the panel's manager holds the > 100 MB gate (the frozen
    // CC-206 confirm-answer semantics, on the production route).
    await page.goto('/')
    await expect(page.getByTestId('workbench-shell'), 'the production shell booted').toBeVisible({ timeout: 20_000 })
    await menuButton(page).click()
    await page.getByRole('menuitem', { name: /offline models/iu }).click()
    const panel = page.getByTestId('offline-cache-panel')
    await expect(panel).toBeVisible({ timeout: 20_000 })
    await expect(panel.getByText('Checking cached models…')).toHaveCount(0, { timeout: 20_000 })

    const bigRow = page.getByTestId('offline-model-row-whisper-base_timestamped@608c49e6')
    const ensureButton = bigRow.getByRole('button', { name: /make available offline/iu })
    await expect(ensureButton, 'whisper-base (211 MB) offers the download').toBeVisible({ timeout: 30_000 })
    await ensureButton.click()

    const confirm = page.getByTestId('model-download-confirm')
    await expect(confirm, 'the confirm gate surfaces').toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('alertdialog', { name: 'Model download confirmation' })).toBeVisible()
    const facts = await confirm.evaluate((el) => {
      const answer = el.querySelector<HTMLButtonElement>('[data-testid=model-download-confirm-button]')
      return {
        tag: el.tagName,
        role: el.getAttribute('role'),
        modal: el.matches(':modal'),
        focusInside: el.contains(document.activeElement),
        answerHasAutofocus: answer?.hasAttribute('autofocus') ?? false,
        answerIsFocused: document.activeElement === answer,
      }
    })
    expect(facts.tag, 'native <dialog>').toBe('DIALOG')
    expect(facts.role, 'alertdialog semantics (valid ARIA override on <dialog>)').toBe('alertdialog')
    expect(facts.modal, 'a real modal above the panel').toBe(true)
    expect(facts.focusInside, 'focus moved INTO the confirm (defect 4)').toBe(true)
    expect(facts.answerHasAutofocus, 'the answer carries the native autofocus attribute').toBe(true)
    expect(facts.answerIsFocused, 'initial focus IS the answer').toBe(true)

    await page.keyboard.press('Escape')
    await expect(confirm, 'Esc dismisses the confirm (native cancel → close event → panel state)').toHaveCount(0)
    await page.keyboard.press('Escape')
    await expect(panel, 'and the panel (native Esc, second modal) closes too').toHaveCount(0)
  })
})

test.describe('CC-117.4: the Export dialog is a native modal named via aria-labelledby', () => {
  test('CC-117.4: the Export dialog is a native modal NAMED "Export" (aria-labelledby → its heading)', async ({ page }) => {
    test.setTimeout(120_000)
    await seedShell(page)
    await page.getByTestId('export-button').click()
    const dialog = page.getByRole('dialog', { name: 'Export' })
    await expect(dialog, 'named via aria-labelledby → the Export heading (defect 5: nameless)').toBeVisible({ timeout: 10_000 })
    const facts = await dialog.evaluate((el) => {
      const shellControl = document.querySelector<HTMLElement>('[data-testid=transcribe-button]')
      const shellBox = shellControl?.getBoundingClientRect()
      const hit = shellBox !== undefined ? document.elementFromPoint(shellBox.x + shellBox.width / 2, shellBox.y + shellBox.height / 2) : null
      const heading = el.querySelector('h2')
      return {
        tag: el.tagName,
        modal: el.matches(':modal'),
        hasAriaModal: el.hasAttribute('aria-modal'),
        labelledbyPointsAtHeading: heading !== null && el.getAttribute('aria-labelledby') === heading.id,
        backgroundHit: hit !== null && (hit === el || el.contains(hit)),
        focusInside: el.contains(document.activeElement),
      }
    })
    expect(facts.tag).toBe('DIALOG')
    expect(facts.modal, 'showModal() modal').toBe(true)
    expect(facts.hasAriaModal, 'the hand aria-modal="true" is gone').toBe(false)
    expect(facts.labelledbyPointsAtHeading, 'aria-labelledby → the heading').toBe(true)
    expect(facts.backgroundHit, 'background inert/backdrop blocked').toBe(true)
    expect(facts.focusInside, 'focus inside').toBe(true)

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('export-dialog'), 'Esc closes → the SAME onClose wiring unmounts it').toHaveCount(0)
    const focused = await page.evaluate(() => document.activeElement instanceof HTMLElement ? document.activeElement.getAttribute('data-testid') : null)
    expect(focused, 'focus returned to the Export opener').toBe('export-button')

    // The close button path keeps working (frozen testids).
    await page.getByTestId('export-button').click()
    await expect(page.getByTestId('export-dialog')).toBeVisible()
    await page.getByTestId('export-close').click()
    await expect(page.getByTestId('export-dialog')).toHaveCount(0)
  })
})

test.describe('CC-117.5: the selected transcript row exposes aria-current=true and it MOVES', () => {
  test('CC-117.5: the selected transcript row exposes aria-current="true" and it MOVES with the selection', async ({ page }) => {
    test.setTimeout(120_000)
    await seedShell(page)
    const rows = page.getByTestId('transcript-row')
    await expect(rows).not.toHaveCount(0)
    await expect(rows.nth(0), 'nothing current before any selection').not.toHaveAttribute('aria-current', 'true')

    await rows.nth(0).click()
    await expect(rows.nth(0), 'the clicked row is current').toHaveAttribute('aria-current', 'true')
    await expect(rows.nth(0), 'frozen visual class still applied').toHaveClass(/ts-row-selected/)
    await expect(rows.nth(1), 'its neighbour is not current').not.toHaveAttribute('aria-current', 'true')

    await rows.nth(1).click()
    await expect(rows.nth(1), 'the new row is current').toHaveAttribute('aria-current', 'true')
    await expect(rows.nth(0), 'the old row is NOT current anymore (attribute moves)').not.toHaveAttribute('aria-current', 'true')
  })
})

test.describe('CC-117.6: the applied Style preset card is aria-pressed=true — and ONLY it', () => {
  test('CC-117.6: the applied Style preset card is aria-pressed=true — and ONLY it', async ({ page }) => {
    test.setTimeout(120_000)
    await seedShell(page)
    await page.getByTestId('tab-style').click()
    const gallery = page.locator('[aria-label="Preset library"]')
    await expect(gallery).toBeVisible()
    for (const id of ['karaoke', 'broadcast-box', 'bold-lower', 'minimal']) {
      await expect(gallery.getByTestId(`preset-${id}`), `fresh project presses no preset (${id})`).toHaveAttribute('aria-pressed', 'false')
    }
    await gallery.getByTestId('preset-karaoke').click()
    await expect(gallery.getByTestId('preset-karaoke')).toHaveAttribute('aria-pressed', 'true')
    for (const id of ['broadcast-box', 'bold-lower', 'minimal']) {
      await expect(gallery.getByTestId(`preset-${id}`), `only the applied preset is pressed (${id} is not)`).toHaveAttribute('aria-pressed', 'false')
    }
    await gallery.getByTestId('preset-broadcast-box').click()
    await expect(gallery.getByTestId('preset-broadcast-box')).toHaveAttribute('aria-pressed', 'true')
    await expect(gallery.getByTestId('preset-karaoke'), 'the press MOVES — non-vacuity').toHaveAttribute('aria-pressed', 'false')
  })
})

test.describe('CC-117.8: axe 0 critical/serious per view + the unit-116 dismissal replay (no regression)', () => {
  for (const surface of ['shell', 'about', 'offline', 'export'] as const) {
    test(`CC-117.8: axe reports 0 critical/serious with the ${surface === 'shell' ? 'shell' : `${surface} dialog`} open`, async ({ page }) => {
      test.setTimeout(180_000)
      const { AxeBuilder } = await import('@axe-core/playwright')
      await seedShell(page)
      if (surface === 'about') {
        await menuButton(page).click()
        await page.getByRole('menuitem', { name: /about/iu }).click()
        await expect(page.getByTestId('about-licensing-panel')).toBeVisible({ timeout: 10_000 })
      } else if (surface === 'offline') {
        await menuButton(page).click()
        await page.getByRole('menuitem', { name: /offline models/iu }).click()
        await expect(page.getByTestId('offline-cache-panel')).toBeVisible({ timeout: 10_000 })
        await expect(page.getByTestId('offline-cache-panel').getByText('Checking cached models…')).toHaveCount(0, { timeout: 20_000 })
      } else if (surface === 'export') {
        await page.getByTestId('export-button').click()
        await expect(page.getByTestId('export-dialog')).toBeVisible({ timeout: 10_000 })
      }
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
      const blocking = results.violations.filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
      expect(blocking.map((violation) => `${violation.id}: ${violation.description}`), `0 critical/serious with the ${surface} open`).toEqual([])
    })
  }

  test('CC-117.8: the #62 popover/menu dismissal still passes — no unit-116 regression (Esc closes, focus returns to the trigger)', async ({ page }) => {
    test.setTimeout(120_000)
    await seedShell(page)
    const button = menuButton(page)
    await button.click()
    await expect(page.getByRole('menu', { name: 'More' })).toBeVisible({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    await expect(page.getByRole('menu', { name: 'More' }), '#62 regression: Esc dismisses the ⋯ menu').toHaveCount(0)
    await expect(button).toHaveAttribute('aria-expanded', 'false')
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('transcribe-popover'), '#62 regression: Esc closes the popover').toHaveCount(0)
    const focused = await page.evaluate(() => (document.activeElement instanceof HTMLElement ? document.activeElement.getAttribute('data-testid') : null))
    expect(focused, 'focus returned to the popover trigger (unit-116 contract)').toBe('transcribe-button')
  })
})
