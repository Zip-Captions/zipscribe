// CC-116.7 (L5, chromium, production build): #62 replayed end-to-end —
// the header overlays dismiss like standard menus/dialogs. Escape (through
// the REAL window keydown → command-registry path, no component keybinding)
// closes the open overlay with focus back on its trigger; a REAL mouse click
// outside dismisses (the #62 `aria-expanded` stays `true` finding); the
// sidebar tab switch closes the popover; and the two overlays never stack
// (the measured occlusion is gone — asserted via geometry: only one overlay
// node, its rows hit-test as topmost at their own centre, and no second
// overlay box overlaps them).
//
// SECURITY-03: only testids, roles, aria states, labels and geometry
// numbers/lengths are collected — never transcript or file-name strings.
import { expect, test } from '@playwright/test'
import { CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { assertFixture, boot, intakeMedia } from './helpers/truth-harness'

async function focusTestId(page: import('@playwright/test').Page): Promise<string | null> {
  return page.evaluate(() => {
    const active = document.activeElement
    return active instanceof HTMLElement ? active.getAttribute('data-testid') ?? active.textContent?.trim().slice(0, 4) ?? '' : null
  })
}

test.describe('CC-116.7 (L5): popover + ⋯ menu dismissal — #62 replay', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-116.7: Escape closes the Transcribe popover and focus returns to the trigger', async ({ page }) => {
    test.setTimeout(120_000)
    assertFixture()
    await boot(page)
    await intakeMedia(page)

    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover'), 'the popover opened').toBeVisible({ timeout: 10_000 })

    await page.keyboard.press('Escape')
    await expect(page.getByTestId('transcribe-popover'), '#62 step 4: Escape unmounts the dialog').toHaveCount(0)
    expect(await focusTestId(page), 'focus returns to the Transcribe trigger').toBe('transcribe-button')
  })

  test('CC-116.7: a real mouse click on the stage dismisses the ⋯ menu (aria-expanded flips to false)', async ({ page }) => {
    test.setTimeout(120_000)
    assertFixture()
    await boot(page)
    await intakeMedia(page)

    const menuButton = page.getByRole('button', { name: 'More' })
    await menuButton.click()
    const menu = page.getByRole('menu', { name: 'More' })
    await expect(menu, 'the ⋯ menu opened').toBeVisible({ timeout: 10_000 })
    await expect(menuButton, 'open menu is expanded').toHaveAttribute('aria-expanded', 'true')

    // REAL mouse click (pointerdown path, not a keyboard/click-programmatic
    // shortcut) at a point OUTSIDE the menu's own box — clicking a menu row
    // would close it via its action (vacuous), which is exactly how the first
    // draft of this leg false-passed against the #62 build. Bottom-centre of
    // the stage, asserted clear of the menu box (geometry only).
    const box = await page.getByTestId('panel-stage').boundingBox()
    expect(box, 'the stage is on screen').not.toBeNull()
    const menuBox = await menu.boundingBox()
    expect(menuBox, 'the menu has geometry (the occluder measured in #62)').not.toBeNull()
    const point = { x: box!.x + box!.width / 2, y: box!.y + box!.height - 24 }
    const insideMenu = point.x >= menuBox!.x && point.x <= menuBox!.x + menuBox!.width && point.y >= menuBox!.y && point.y <= menuBox!.y + menuBox!.height
    expect(insideMenu, 'the click point is outside the menu box (not a menu-item click)').toBe(false)
    await page.mouse.click(point.x, point.y)

    await expect(menu, '#62: the outside mouse click dismisses the menu').toHaveCount(0)
    await expect(menuButton, 'aria-expanded follows the dismissal').toHaveAttribute('aria-expanded', 'false')
  })

  test('CC-116.7: switching the sidebar tab closes the Transcribe popover', async ({ page }) => {
    test.setTimeout(120_000)
    assertFixture()
    await boot(page)
    await intakeMedia(page)

    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover'), 'the popover opened').toBeVisible({ timeout: 10_000 })

    await page.getByTestId('tab-media').click()
    await expect(page.getByTestId('transcribe-popover'), '#62 step 5: the tab switch dismisses the popover').toHaveCount(0)
  })

  test('CC-116.7: KEYBOARD-opened overlays stay single-overlay (no pointer event exists to close the other)', async ({ page }) => {
    test.setTimeout(120_000)
    assertFixture()
    await boot(page)
    await intakeMedia(page)

    // ⋯ menu open (mouse), then the popover opened by KEYBOARD-activating its
    // trigger: the mouse path is absent, so only the single-overlay wiring can
    // close the menu — this leg reddens if that wiring is removed (the mouse
    // legs alone do not, PR #97 reviewer MINOR).
    await page.getByRole('button', { name: 'More' }).click()
    const menu = page.getByRole('menu', { name: 'More' })
    await expect(menu, 'the menu opened').toBeVisible({ timeout: 10_000 })
    await page.getByTestId('transcribe-button').focus()
    await page.keyboard.press('Enter')
    await expect(page.getByTestId('transcribe-popover'), 'the keyboard-opened popover mounted').toBeVisible({ timeout: 10_000 })
    await expect(menu, 'the exclusivity wiring closed the menu (no pointer event)').toHaveCount(0)
    await expect(page.getByRole('button', { name: 'More' })).toHaveAttribute('aria-expanded', 'false')
  })

  test('CC-116.7: opening one overlay closes the other — geometry proves no second-overlay occlusion', async ({ page }) => {
    test.setTimeout(120_000)
    assertFixture()
    await boot(page)
    await intakeMedia(page)

    // ⋯ open → popover open: only the popover is mounted; its first model row
    // is the TOPMOST element at its own centre (nothing of a second overlay
    // occludes it — the #62 stacking finding, boxes/lengths only).
    await page.getByRole('button', { name: 'More' }).click()
    const menu = page.getByRole('menu', { name: 'More' })
    await expect(menu).toBeVisible({ timeout: 10_000 })
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover'), 'the popover opened while the menu was open').toBeVisible({ timeout: 10_000 })
    await expect(menu, 'the ⋯ menu was closed by the popover opening (single overlay)').toHaveCount(0)
    expect(await page.locator('.shell-pwa-menu').count(), 'no second overlay node exists').toBe(0)

    const row = page.getByTestId('transcribe-model-option').first()
    await expect(row, 'model rows hydrate').toBeVisible({ timeout: 10_000 })
    const rowBox = await row.boundingBox()
    expect(rowBox, 'the first model row has geometry').not.toBeNull()
    const topAtCentre = await page.evaluate((point: { x: number; y: number }) => {
      const element = document.elementFromPoint(point.x, point.y)
      const rowEl = document.querySelector('[data-testid="transcribe-model-option"]')
      return element !== null && rowEl !== null && (rowEl === element || rowEl.contains(element) || element.contains(rowEl))
    }, { x: rowBox!.x + rowBox!.width / 2, y: rowBox!.y + rowBox!.height / 2 })
    expect(topAtCentre, 'the first model row hit-tests as topmost (not occluded by a second overlay)').toBe(true)

    // And the reverse: popover open → ⋯ open closes the popover.
    await page.keyboard.press('Escape')
    await expect(page.getByTestId('transcribe-popover')).toHaveCount(0)
    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover')).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: 'More' }).click()
    await expect(menu, 'the menu reopened').toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('transcribe-popover'), 'opening the menu closed the popover').toHaveCount(0)
    expect(await page.locator('[data-testid="transcribe-popover"]').count(), 'never both mounted').toBe(0)
  })
})
