// Shared contentHash for the release-qualification artifacts (conventions
// § Release qualification; CC-02.5 / FR-02.10): SHA-256 over the sorted
// per-file digests of `src/**`, `public/**` (generated, git-ignored asset
// directories excluded — they are build products of `copy-wasm` /
// `copy-vendor-assets`, not source), `package.json`, `pnpm-lock.yaml` and the
// model registries under `models/`. Any one-byte change under `src/` flips
// the hash (the frozen tamper test in tests/unit/model-eval/qualify-runner).
//
// `harness/` joins the generated set (unit-04 adversary F-1): it is built by
// `scripts/build-harness.ts` at build time into the gitignored public dir,
// so its bytes are machine-local build output — binding them here made the
// record unverifiable on any clean checkout (recomputed hash differed from
// the builder's committed record purely on bundle bytes).
//
// `samples/` joins the generated set for the same reason (issue #79): it is
// populated at build/dev time by `scripts/copy-samples.ts` (byte-exact copy
// of fixtures/speech-2min.mp4) into the gitignored public dir, so on a clean
// checkout (CI, fresh clone) its bytes were absent from the hash and every
// committed record REJECTed until someone ran the build first — the exact
// harness/F-1 failure mode. The hash stays byte-sensitive to the committed
// source (src/**, package.json, lockfile, models/**); the sample bytes are
// a derived copy of fixtures/speech-2min.mp4, never a hash input directly.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, posix } from 'node:path'

const GENERATED_PUBLIC_DIRS = new Set(['wasm', 'sherpa', 'eval4x', 'fixtures', 'hf-cache', 'harness', 'samples'])

function walk(absoluteDir: string, relativeDir: string, files: string[]): void {
  if (!existsSync(absoluteDir)) return
  for (const entry of readdirSync(absoluteDir).sort()) {
    const absolute = join(absoluteDir, entry)
    const relative = relativeDir === '' ? entry : `${relativeDir}/${entry}`
    if (statSync(absolute).isDirectory()) walk(absolute, relative, files)
    else files.push(relative)
  }
}

export function qualificationInputFiles(repoRoot: string): string[] {
  const files: string[] = []
  walk(join(repoRoot, 'src'), 'src', files)
  if (existsSync(join(repoRoot, 'public'))) {
    for (const entry of readdirSync(join(repoRoot, 'public')).sort()) {
      if (GENERATED_PUBLIC_DIRS.has(entry)) continue
      const absolute = join(repoRoot, 'public', entry)
      if (statSync(absolute).isDirectory()) walk(absolute, `public/${entry}`, files)
      else files.push(`public/${entry}`)
    }
  }
  walk(join(repoRoot, 'models'), 'models', files)
  files.push('package.json', 'pnpm-lock.yaml')
  return files.filter((file) => existsSync(join(repoRoot, file))).sort()
}

export function computeContentHash(repoRoot: string): string {
  const digest = createHash('sha256')
  for (const file of qualificationInputFiles(repoRoot)) {
    const bytes = readFileSync(join(repoRoot, file))
    const fileHash = createHash('sha256').update(bytes).digest('hex')
    digest.update(`${posix.normalize(file)}\0${fileHash}\n`)
  }
  return digest.digest('hex')
}

/** Release-qualification file name for a package version (CC-02.5 contract:
 *  `qualification/0.0.0-spike.json`). Pre-release sentinels (0.0.0 — the
 *  tree has not shipped yet) get the `-spike` suffix so the spike's
 *  qualification never masquerades as a release qualification. */
export function qualificationFileName(version: string): string {
  return version === '0.0.0' ? '0.0.0-spike' : version
}
