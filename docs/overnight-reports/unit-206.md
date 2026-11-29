# Unit report: unit-206-offline-model-availability — review-round fix (PR #81)

Status: fix round complete — branch `ai-dlc/styling-and-export/unit-206-offline-model-availability`, tests-only (production untouched). Round-1 independent review disposition: **APPROVE** (base `499162d`, head `246b50b`, verdict APPROVE with follow-ups F-1…F-6, none blocking the unit exit gate; frozen-integrity diff audit, six mutation kill-checks, `pnpm test` 2246/0, fresh build 174.6 KB / 350, precache 4.91 MiB / 15, `verify:unit` 5/5, `e2e/offline` 4/4, `e2e/pwa` 36/36 — see `.night/review-pr81-comment.md`).

## Fix round (this report)

Tests-only additions closing the review's test-gap findings F-3 (MODERATE) and F-2 (MINOR). No production change was needed — neither leg exposed a real defect beyond the disclosed, already-fixed ones.

### F-3 (MODERATE) — regression leg for the disclosed presence-idempotent `seedSpecFromMirror` fix

- File: `tests/unit/model/adapters/browser-cache-seed-idempotency.test.ts` (new, L2 engine-level — lowest honest level: the real `seedSpecFromMirror` + real `createModelCache` over an injected store with a fetch spy on the sanctioned same-origin mirror route; no L5 needed to prove the regression).
- Legs (both title-lead `CC-206.2` — offline-availability integrity; headers state they guard the disclosed PR #81 fix):
  - "CC-206.2: re-seeding a model whose SHARED runtimeWasm was removed with a sibling fetches ONLY the missing shared key — never a re-fetch of the survivor's verified bytes" — two mock specs sharing a `runtimeWasm` key → seed both → `removeCached(A)` (deletes the shared key, unit-03 per-spec `planEntries`) → re-seed B (panel reopen / `Make available offline` re-run): the fetch delta is EXACTLY `[shared wasm]`, each surviving file mirror URL has been fetched exactly once across the scenario, total cached bytes stay at the survivor's pinned sizes (the 166→323 MB inflation class), B stays honestly offline-ready, A stays removed.
  - "CC-206.2: seeding a spec whose every planned URL is already cached fetches NOTHING (skip-cached branch…)" — pins the skip-cached branch the reviewer noted had zero coverage outside L5.
- Kill-check (mutation (f) replay): the presence-idempotency line removed in-place from `src/engine/model/adapters/browser-cache.ts` → **BOTH legs REDDENED** (re-seed delta re-included the survivor's verified files; already-cached re-seed fetched all five URLs). File restored byte-clean (`git status --porcelain` empty).

### F-2 (MINOR) — panel confirm-answering leg

- File: `tests/unit/pwa/offline-models-confirm-answer.test.tsx` (new, L2 jsdom — achievable honestly at L2; no `?ziptest=1` involvement: jsdom `location.search` is empty so the panel calls `loadModel(id, undefined)` and the manager's >100 MB gate genuinely engages).
- Leg: "CC-206.1: >100 MB panel download holds ZERO bytes at the confirm gate, then the panel's "Download and continue" answer resumes the SAME sequence to Stored" — row is whisper-tiny (registry `approxBytes` 125 000 000 > `LARGE_DOWNLOAD_CONFIRM_BYTES` 100 000 000, asserted up-front so the leg cannot silently test an under-gate row). Stage 1 pins the documented gate semantics: `model-download-confirm` (role=alertdialog) appears and `cache.ensureOffline` is NEVER entered, zero bytes in the store (unanswered ⇒ the gate holds forever — the #71 stall shape). Stage 2 answers per the documented semantics: clicking "Download and continue" closes the dialog and RESUMES the same single-flight sequence — exactly ONE `ensureOffline([TINY])`, `role=progressbar` renders while downloading, monotonic bounded progress reaching the compile-phase 100 (MOVES — not the zero-byte stall), row lands `data-state="stored"` with every planned URL in the cache.
- Kill-check (mutation (b) replay): `manager.confirmDownload(pendingConfirm.model)` unhooked from the dialog's onClick in-place → **leg REDDENED** with the exact stall witness ("the panel never answered the confirm gate — the download stalls at ZERO bytes (kill-check (b) regression)"). File restored byte-clean.
- Outcome: **F-2 closed with a leg** (not the documented-unreachable path).

## Follow-ups recorded (from the round-1 F-table; none blocking)

- **F-4 (MINOR, dead code):** `TOAST_PRIMARY_COPY.OFFLINE_MODEL_MISSING` is unreachable — it is not an `EngineErrorCode` and the surfacing effect gates on `NETWORK` only; plus a no-op `return` (last statement of the try) in `mirrorSeedable` (`src/ui/pwa/OfflineModelsPanel.tsx`). Cleanup candidate for the next unit touching these files.
- **F-5 (MINOR, perf):** the panel's 2 s ticker calls `listCached()` (full re-hash + materializes every cached model's bytes per file) + `estimateStorage()` while open — ~125–330 MB/tick heap churn; `crypto.subtle` is off-thread so the 50 ms long-task gate likely holds, but a presence-only poll or event-driven refresh would remove the churn.
- **F-6 (INFO, trust model):** `ensureSileroCached` puts HF-fetched bytes into the "verified" cache WITHOUT a sha256 check (the worker only ever stores mirror-origin bytes). Documented trust model; consider pinning a known digest in `src/engine/model/silero-assets.ts` and verifying before `put`.
- **F-1 (pre-existing, inherited — disposition):** the qualification re-sign binds `contentHash` to the machine-local gitignored `public/samples/speech-2min.mp4`; a clean checkout recomputes a different hash and `scripts/qualification-check.ts` rejects the record (proved on this HEAD AND on `499162d` — same defect class the qualification-hash header warns about). Owner-side follow-up: add `samples` to `GENERATED_PUBLIC_DIRS` in `scripts/lib/qualification-hash.ts` (outside this unit; the four re-sign commits are otherwise legit).

## Gates (fix round)

- lint ✓ (exit 0 — `eslint` on both new files) · typecheck ✓ (`tsc` ×3, exit 0)
- `pnpm test` ✓ — `Tests 2249 passed | 1 skipped | 1 todo (2251)` across 297 files (the 1 skip is the tolerated env CC-01.2 leg), exit 0; includes the 3 new legs.
- `pnpm exec playwright test e2e/offline --project=chromium` ✓ — **4/4 passed (36.8 s)**, exit 0 (frozen legs unchanged; new legs are L2 so the offline dir stays exactly 4).
- `pnpm verify:unit --from-branch` — see below (CC-206.1–.5; new legs lead-cite `CC-206.1` / `CC-206.2`, which remain credited by their committed Playwright legs — the vitest titles add witness without disturbing the credit ledger).
- Frozen integrity: no pre-existing test file modified (`git status` showed only the two untracked additions); `browser-cache.ts` + `OfflineModelsPanel.tsx` restored byte-identical after the kill-checks; engine `protocol.ts`/`model.ts`/`manager.ts`/`cache.ts` and the ports cache section untouched (the CC-206.5 digest legs run green inside the suite above).

## Measurements (fix round)

- offline e2e dir: 4/4 in 36.8 s (legs 8.2 s / 15.0 s / 0.5 s / 4.5 s).
- Full vitest run: 431.5 s wall (297 files, serial workers).
