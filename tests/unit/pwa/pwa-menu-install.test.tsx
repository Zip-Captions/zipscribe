// (L2, jsdom): the ⋯ menu renders EXACTLY ONE "Install app" item per
// install-entry state (PR #97 reviewer MAJOR — the unit-116 wiring round
// duplicated the `instructions` block; untested, so it rode green). One test
// per honest branch of useInstallPrompt (`use-install-prompt.ts`): `prompt`
// (captured beforeinstallprompt → real deferred prompt) and `instructions`
// (Safari-family Add-to-Home-Screen copy). The seam is the register module
// (`installPromptState`/`promptInstall` — `registerPwaRuntime` is
// PROD-guarded, so the capture can never fire under jsdom; module-mocking
// the state source is the only honest lever).
//
// Non-vacuity: the item COUNT is asserted (a re-duplicated block reddens),
// and the prompt branch keeps its behavior contract — click closes the menu
// and calls install() exactly once (the pre-existing gating must survive the
// dedupe).
// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { mountWorkbench } from '../workbench/helpers/mount'

const installState = vi.hoisted(() => ({ canPrompt: true, installed: false }))
const installCalls = vi.hoisted(() => ({ install: 0 }))

vi.mock('../../../src/ui/pwa/register', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../src/ui/pwa/register')>()
  return {
    ...original,
    installPromptState: () => ({ canPrompt: installState.canPrompt, installed: installState.installed }),
    promptInstall: async () => {
      installCalls.install += 1
      return true
    },
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  installState.canPrompt = true
  installState.installed = false
  installCalls.install = 0
})

async function openMenu(): Promise<void> {
  const user = userEvent.setup()
  const button = document.querySelector('.shell-pwa-menu-button') as HTMLButtonElement
  expect(button, 'the ⋯ trigger is mounted').toBeTruthy()
  await user.click(button)
  await screen.findByRole('menu', { name: 'More' })
}

function menuItems(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLButtonElement>('[role="menu"][aria-label="More"] [role="menuitem"]'))
}

describe('Install-app single-item (PR #97 reviewer MAJOR): the ⋯ menu renders exactly ONE Install-app item per install-entry state', () => {
  test('Install-app single-item (PR #97 reviewer MAJOR): prompt state → exactly one "Install app" item; its click closes the menu and runs install() once', async () => {
    installState.canPrompt = true
    await mountWorkbench({ project: {}, pwa: true })
    await openMenu()

    const items = menuItems()
    const installItems = items.filter((item) => item.textContent?.trim() === 'Install app')
    expect(installItems.length, 'exactly ONE "Install app" menuitem when kind === prompt (no duplicate block)').toBe(1)
    expect(document.querySelectorAll('[data-testid="pwa-menu-install"]').length, 'exactly one pwa-menu-install node').toBe(1)
    // The other rows are unaffected by the dedupe (non-vacuity of the menu).
    expect(items.some((item) => item.textContent?.includes('Offline models')), 'Offline models row present').toBe(true)
    expect(items.some((item) => item.textContent?.includes('About')), 'About row present').toBe(true)

    const user = userEvent.setup()
    await user.click(installItems[0] as HTMLElement)
    expect(document.querySelector('[role="menu"][aria-label="More"]'), 'the click closed the menu').toBeNull()
    expect(installCalls.install, 'install() ran exactly once (existing prompt behavior intact)').toBe(1)
  })

  test('Install-app single-item (PR #97 reviewer MAJOR): instructions state → exactly ONE Add-to-Home-Screen item (the round that duplicated it reddens here)', async () => {
    installState.canPrompt = false
    // The `instructions` branch requires the Safari-family UA
    // (use-install-prompt.ts isSafariFamily) — jsdom's UA is neither Safari
    // nor Chrom. Override userAgent as an OWN property on the REAL navigator
    // (replacing the global breaks jsdom's Navigator brand checks elsewhere).
    const descriptor = Object.getOwnPropertyDescriptor(window.navigator, 'userAgent')
    Object.defineProperty(window.navigator, 'userAgent', { value: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15', configurable: true })
    try {
      await mountWorkbench({ project: {}, pwa: true })
      await openMenu()

      const items = menuItems()
      const installItems = items.filter((item) => item.textContent?.trim().startsWith('Install app'))
      expect(installItems.length, 'exactly ONE install item when kind === instructions (the #97 duplicate)').toBe(1)
      expect((installItems[0] as HTMLElement).textContent, 'the single item carries the instructions copy').toMatch(/Add to Home Screen/u)
    } finally {
      if (descriptor !== undefined) Object.defineProperty(window.navigator, 'userAgent', descriptor)
      else delete (window.navigator as unknown as { userAgent?: string }).userAgent
    }
  })
})
