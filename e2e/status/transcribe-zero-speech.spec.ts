// CC-120.3 (L5, chromium, production build): the #50-B honest empty
// transcript — the zero-speech fixture (fixtures/audio/silence-10s.wav)
// completes with 0 segments (Silero VAD finds no speech → 0 planned windows →
// 0 job:segments; the transcriber never probes language with zero windows) →
// the transcript pane shows the explicit canned "No speech detected" state on
// its stable testid — never a blank pane that looks like a dead run.
// REAL whisper-tiny through the sanctioned routeAsrNetwork policy (bytes from
// the LOCAL model cache; zero external origins), real picker intake.
//
// RED-before: the pane is blank with NO notice (#50-B's dead-run look).
//
// SECURITY-03: the empty state is canned copy (never transcript-derived);
// asserted strings are codes/numbers/the pinned sentence; the request audit
// stays clean.
import { expect, test } from '@playwright/test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPO_ROOT } from '../../tests/helpers/repo'
import { assertModelCachePresent, routeAsrNetwork, type NetworkCounters } from '../asr/helpers/asr'
import { attachSecurityGuards, CHILD, CHILD_REASON } from '../pwa/helpers/pwa-harness'
import { CANARY_MARKER } from '../../src/test-support/redaction'
import { dismissConfirmGate, boot, TINY_ID } from './helpers/truth-harness'

const PREVIEW_BASE = 'http://127.0.0.1:4310'
const SILENCE_FIXTURE = join(REPO_ROOT, 'fixtures', 'audio', 'silence-10s.wav')

test.describe('CC-120.3 (L5): zero-speech completion → "No speech detected", never a blank pane', () => {
  test.skip(CHILD, CHILD_REASON)

  test('CC-120.3: silence-10s.wav → Start → the transcript shows the explicit "No speech detected" state (0 segments, 0 rows)', async ({ page, context }) => {
    test.setTimeout(300_000)
    if (!existsSync(SILENCE_FIXTURE)) throw new Error(`${SILENCE_FIXTURE} missing — run \`pnpm fixtures\` (setup step, never during a test)`)
    assertModelCachePresent()
    const counters: NetworkCounters = { modelHost: 0, blocked: [] }
    const audit = attachSecurityGuards(context, page)
    await routeAsrNetwork(page, PREVIEW_BASE, counters)

    await boot(page)
    // Real picker intake of the zero-speech fixture (media-only project).
    await expect(page.getByTestId('drop-zone'), 'first-run screen before intake').toBeVisible({ timeout: 10_000 })
    await page.getByTestId('media-intake-button').setInputFiles({ name: 'silence-10s.wav', mimeType: 'audio/wav', buffer: readFileSync(SILENCE_FIXTURE) })
    await page.getByTestId('tab-media').click()
    await expect(page.getByTestId('media-asset-card'), 'the zero-speech project owns its asset card').toBeVisible({ timeout: 60_000 })
    await page.getByTestId('tab-subtitles').click()
    await expect(page.getByTestId('transcript-row')).toHaveCount(0)

    await page.getByTestId('transcribe-button').click()
    await expect(page.getByTestId('transcribe-popover'), 'the Transcribe popover opened').toBeVisible({ timeout: 10_000 })
    await page.locator(`[data-testid=transcribe-model-option][data-model-id="${TINY_ID}"]`).click()
    await page.getByTestId('transcribe-start-button').click()
    await dismissConfirmGate(page)

    // The run completes with 0 segments → the explicit named empty state.
    // (RED-before: the pane is blank with NO notice — indistinguishable from
    // a dead run, #50-B.)
    await expect(page.getByTestId('transcript-no-speech'), '#50-B: a zero-speech completion is never a blank pane').toBeVisible({ timeout: 240_000 })
    await expect(page.getByTestId('transcript-no-speech')).toHaveText('No speech detected')
    await expect(page.getByTestId('transcript-row'), '0 segments → 0 rows — the state owns the pane').toHaveCount(0)
    const statusText = ((await page.getByTestId('status-bar').textContent()) ?? '')
    expect(statusText, 'no canary ever reaches the feedback surfaces').not.toContain(CANARY_MARKER)
    expect(audit.external, 'no non-allowlisted host was touched').toEqual([])
  })
})