// CC-127.1/CC-127.2 (L5, chromium): resize-handle DIRECTION on the real
// browser — dragging the timeline handle DOWN shrinks the panel (aria-valuenow
// + height decrease), UP grows it; the sidebar handle still widens on a right
// drag (its sign was already correct). Issue #127: the owner-reported inverted
// timeline handle. Numeric-only assertions (SECURITY-03: codes/numbers, never
// transcript content). Additive-only — no frozen leg is edited.
// RED-before: on develop the timeline down-drag GROWS aria-valuenow (the
// handle moves opposite the cursor).
import { expect, test } from '@playwright/test'
import { MEDIA_ASSET } from '../../tests/unit/workbench/helpers/fake-engine'

async function seededShell(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/?ziptest=1')
  await page.waitForFunction(() => Boolean(window.__zipWorkbenchBridge), undefined, { timeout: 20_000 })
  await page.evaluate((asset) => window.__zipWorkbenchBridge?.openProject(asset), MEDIA_ASSET)
  await expect(page.getByTestId('panel-sidebar')).toBeVisible({ timeout: 10_000 })
}

async function valueOf(handle: import('@playwright/test').Locator): Promise<number> {
  return Number(await handle.getAttribute('aria-valuenow'))
}

// PROSE describe on purpose (do NOT prefix it with `CC-…`): the junit test name
// is `describe › test`, and verify-criteria credits a criterion only from a
// title whose LEADING token is a full `CC-word.number` (junit-trust.ts
// citationsOf). A leading `CC-…` here would mark CC-127.1/127.2 e2e-backed and
// gate their credit on the heavy chromium sweep; keeping this describe prose
// leaves them vitest-creditable — the deterministic L2 suite is the CI credit
// gate. The two legs below are genuine real-browser evidence (verified green),
// not the credit source. See tests/unit/scaffold/verify-criteria-e2e-backing
// .test.ts for the credited-shape contract.
test.describe('resize handle direction (issue #127) — real-browser evidence', () => {
  test.skip(process.env.ZIPSCRIBE_CHILD === '1', 'gates-scaffold child run: authoritative execution is the parent `pnpm test:e2e` / verify:unit')

  test('CC-127.1: the timeline handle follows the cursor — mouse drag down shrinks, drag up grows', async ({ page }) => {
    test.setTimeout(120_000)
    await seededShell(page)
    const handle = page.getByTestId('resize-handle-timeline')
    const panel = page.getByTestId('panel-timeline')
    await expect(handle).toBeVisible()

    const box = (await handle.boundingBox()) as { x: number; y: number; width: number; height: number }
    const cx = box.x + box.width / 2
    const cy = box.y + box.height / 2
    const before = await valueOf(handle)
    const heightBefore = ((await panel.boundingBox()) as { height: number }).height

    // Drag 50 px DOWN: the panel boundary follows the cursor down → shrink.
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx, cy + 50, { steps: 5 })
    await page.mouse.up()

    await expect
      .poll(async () => await valueOf(handle), { message: 'down-drag shrinks (aria-valuenow)' })
      .toBeLessThan(before)
    const mid = await valueOf(handle)
    const heightMid = ((await panel.boundingBox()) as { height: number }).height
    expect(heightMid, 'panel height shrinks with the value').toBeLessThan(heightBefore)

    // Drag 30 px UP from the new position: grows back.
    const box2 = (await handle.boundingBox()) as { x: number; y: number; width: number; height: number }
    const cy2 = box2.y + box2.height / 2
    await page.mouse.move(cx, cy2)
    await page.mouse.down()
    await page.mouse.move(cx, cy2 - 30, { steps: 5 })
    await page.mouse.up()
    await expect
      .poll(async () => await valueOf(handle), { message: 'up-drag grows (aria-valuenow)' })
      .toBeGreaterThan(mid)
  })

  test('CC-127.2: the sidebar handle keeps its sign — right-drag widens', async ({ page }) => {
    test.setTimeout(120_000)
    await seededShell(page)
    const handle = page.getByTestId('resize-handle-sidebar')
    await expect(handle).toBeVisible()
    const box = (await handle.boundingBox()) as { x: number; y: number; width: number; height: number }
    const before = await valueOf(handle)

    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 50, box.y + box.height / 2, { steps: 5 })
    await page.mouse.up()

    await expect
      .poll(async () => await valueOf(handle), { message: 'right-drag widens the sidebar (unchanged sign)' })
      .toBeGreaterThan(before)
  })
})