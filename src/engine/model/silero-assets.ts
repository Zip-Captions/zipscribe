// Silero VAD asset identity (unit-206 / FR-206.3).
//
// The ASR worker runs every whisper-family load through the Silero VAD
// (`src/workers/asr.worker.ts` `createSileroScorer`), so Silero bytes are a
// RUNTIME DEPENDENCY of every ASR model row — offline-usable means the
// `zipscribe-models` cache holds them too, not only the registry files and
// `runtimeWasm` (the #71 ENGINE_INTERNAL: a panel-cached model without
// silero says "Stored" but cannot run offline).
//
// The constants live here — an SDK-free module — so BOTH the worker-side
// adapter (`src/engine/asr/adapters/silero-vad.ts`, which re-exports them
// unchanged) and the main-thread composition (the Offline models panel's
// seeding path via `src/engine/model/adapters/browser-cache.ts`) address the
// SAME logical cache key without pulling `@huggingface/transformers` into
// the app bundle. The `silero-vad` row of `models/ci-registry.json` owns the
// revision pin; `pnpm models:fetch` warms `.cache/models/silero-vad/`.
// SECURITY-03: fixed constants only.

/** Same-origin models-fetch mirror (`.cache/models/silero-vad/onnx/model.onnx`). */
export const SILERO_SAME_ORIGIN_URL = '/.cache/models/silero-vad/onnx/model.onnx'
/** Pinned fallback (models/ci-registry.json `silero-vad` row — never `main`, FR-03.6). */
export const SILERO_HF_URL = 'https://huggingface.co/onnx-community/silero-vad/resolve/e71cae966052b992a7eca6b17738916ce0eca4ec/onnx/model.onnx'
