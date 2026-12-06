# Overnight pipeline — repo binding and pre-adaptations

Unattended runs in this repo are executed by the **`overnight-pipeline`
skill** (`~/.config/opencode/skills/overnight-pipeline/` — SKILL.md,
process.md, run-config.md). The orchestrator runs as the `overnight`
primary agent defined in `opencode.json`; pipeline subagents
(`test-author`, `builder`, `adversary`, `fixer`, `reviewer`, `qa`) carry their
permission fences there. Review procedure: `.agent/REVIEW.md`.

This file records **pre-kickoff assumption adaptations** (process.md
Assumptions policy: adapt before kickoff, never mid-run). The run's
Step 0 ledger entry must cite this file.

## Adaptation 1 — `CI_GREEN` deferred for unit-01

`.github/workflows/ci.yml` does not exist yet; it is a deliverable of
`unit-01-scaffold-quality-gates` (FR-1.0.7). Until `ci.yml` lands:

- **Unit-01 only:** `gh pr checks <n>` returning *no checks reported*
  counts as `CI_GREEN (adapted: pre-CI unit)` in the ledger. Any check
  that DOES exist (e.g. added mid-run) must be green as normal.
- **Every unit from unit-02 onward:** the normal gate applies — missing
  checks is treated as red (hard blocker), because unit-01 is required
  to have delivered the workflow. If unit-01 merged without `ci.yml`,
  that is a morning-review finding, not something later units paper over.

## Adaptation 2 — branch protection unavailable (Free org)

`Zip-Captions` is a private repo on the **Free** plan: the branch-protection
and ruleset APIs return 403 "Upgrade to GitHub Pro". FR-1.0.7's
platform-level protection (required checks, no direct/force pushes) therefore
cannot be created, and there is nowhere for unit-01 to test it.

- The enforced substitute is the `branch-policy` CI check (rejects PRs into
  `main` from anything but `release/*`/`hotfix/*`) plus git-flow and the
  orchestrator's own rule against pushing to `main`/`develop`.
- CC-01.13 is reported as **partially met (adapted)**: `develop` exists and
  is the default branch (verified via API `default_branch=develop`);
  platform-level rejection is **deferred to the owner** (needs Pro/org plan
  or a public repo) and is never marked done.
- Unit-01's report must record this as an adaptation, not as passing.

## Adaptation 3 — `[DEPLOY]` criteria deferred for this run

No Cloudflare Pages project, no GitHub Environments (API: `total_count: 0`)
and no `CLOUDFLARE_*` secrets exist. Owner decision (2026-10-28): run the
deterministic work; record CC-01.14/15/16 as **awaiting-credentials** in the
ledger and the report, flag them for morning review. Environment secrets are
repo-level on this plan, so the owner can add them later without a re-run.

## Adaptation 4 — working-directory boundary enforced in three places

Trigger: during the unit-02/unit-03/unit-04 runs two sub-agents asked for
permission to operate outside the repo. Root causes, all fixed:

1. **The rule was only in the orchestrator's prompt template.** Sub-agents
   read `.agent/AGENTS.md` on their own; it never mentioned the boundary. Now
   it is the first section there ("Working-directory boundary", hard rule,
   with `<repo>/.night/` as the scratch location and BLOCKED as the fallback).
2. **The permission layer allowed it.** `opencode.json` had
   `permission.external_directory: {"/tmp/zipscribe-review-*": "allow"}`, an
   escape hatch that existed for the old reviewer-worktree convention. Removed.
   The pipeline sub-agents (builder, test-author, adversary, fixer, reviewer)
   additionally deny `git worktree add /tmp/**`, `mkdir|cp|mv|touch /tmp/**`.
3. **The skill's review template still said `/tmp`-adjacent things** and the
   orchestrator kept paraphrasing the standing block instead of pasting it
   verbatim. `~/.config/opencode/skills/overnight-pipeline/process.md` now
   states that the boundary OUTRANKS the task brief (a brief that asks for an
   outside path is wrong and must be refused, not obeyed), and the review
   template spells out `git worktree add <repo>/.night/review-pr<n>` with an
   explicit "no /tmp, no ~/".

`.night/` is now in `.gitignore`, so the sanctioned scratch location actually
exists. Reviewers/adversaries use it; the orchestrator does not hand out
out-of-repo paths.

## Adaptation 5 — `QA_PASSED` behavioural gate before merge (owner directive, 2026-12-06)

Trigger: the 2026-12-06 QA verification sweep (issues #48/#50/#52/#56/#65/#102) showed
independent behavioural QA catching what review + gates missed (contrast still failing,
overlay not repainting, raw codes as user copy). QA therefore becomes a **hard gate on
every PR**, between `REVIEW_PASSED` and `CI_GREEN`/merge (process.md Step 3 gains a step
before step 1). The `qa` subagent is defined in `opencode.json` (read-only toward repo
and GitHub, evidence under `.night/qa/`, `question`/`task` denied).

The loop, per PR:

1. Reviewer returns `APPROVE` (`REVIEW_PASSED`, Step 2 unchanged).
2. Orchestrator starts the preview/dev server per `<cfg:device policy>` (ledger records
   it as device state, same lifecycle rules as e2e servers), then spawns the **`qa`
   subagent** (Task tool, agent `qa`) with: PR number/URL + head SHA, the unit spec's
   `CC-…` criteria (or the linked issue's acceptance criteria for issue-derived PRs),
   the server URL, `<cfg:report format>`, and the standing + unattended blocks verbatim.
3. QA observes the running app and returns **one verdict per criterion — PASS / FAIL /
   UNVERIFIABLE, each with the evidence it observed** (qa agent rules: no pass without
   observation; exact on-screen text; defects noted even when unasked). PASS from code
   reading alone is not a pass. Orchestrator posts QA's full report as a PR comment and
   writes it to `docs/overnight-reports/qa-pr<n>.md` (committed on the unit branch),
   plus a ledger entry (`actor: qa`).
4. **Any FAIL → deficiencies**: treat exactly like a `CHANGES_REQUESTED` round —
   orchestrator spawns the **fixer** with the QA findings verbatim (evidence-carrying,
   same as review findings), gates re-verified, then the **review loop re-runs**
   (fresh reviewer), then **QA re-runs** (fresh qa spawn). Each such fix → re-review →
   re-QA cycle counts against `<cfg:review cap>` together with review rounds; the cap
   reached with FAILs standing is a hard blocker (morning adjudication), not another
   silent round.
5. `UNVERIFIABLE` criteria are ledger entries + morning flags, never loop triggers and
   never passes.
6. On QA `APPROVE` (no FAILs standing) → `QA_PASSED` → normal Step 3: `CI_GREEN`, merge,
   `MERGED`. Only after `MERGED` does the orchestrator ensure the linked issue is closed
   (PR body carries `Closes #n`; if not auto-closed: `gh issue close <n> --comment` with
   the QA verdict summary). An issue is never closed on a PR that merged without a
   `QA_PASSED` entry.

Units with no observable behaviour (pure engine/refactor PRs) still get a QA spawn; if
the QA brief genuinely has no UI-observable criterion, QA returns a criteria table
listing them all UNVERIFIABLE-with-reason and the gate passes with that on the ledger —
the orchestrator does not skip the spawn.

## Fixed run-config values (agreed, don't re-ask at kickoff)

| Key | Value |
|---|---|
| `base` | `develop` (remote default; `main` protected per git flow) |
| `ledger path` | `docs/overnight-ledger.md` (gitignored — verified) |
| run-config scratch | `.agent/overnight-run-config.md` (gitignored — verified) |
| `report format` | `docs/overnight-reports/unit-<N>.md` — tracked; note `reports/` is gitignored repo-wide, so the old default `docs/reports/` is unusable |
| `gates` | from `.ai-dlc/settings.yml` (orchestrator reads verbatim at kickoff) |
| `test quality probe` | `kill-check` default; **Stryker available** — `@stryker-mutator/core` + `@stryker-mutator/vitest-runner` are already in devDependencies, so `mutation:stryker` is a valid per-unit upgrade |
| `qa` | on for every PR (Adaptation 5): `QA_PASSED` gate between `REVIEW_PASSED` and merge; `qa` subagent from `opencode.json`; QA fix-rounds share `<cfg:review cap>`; evidence `.night/qa/`, report `docs/overnight-reports/qa-pr<n>.md` posted to the PR by the orchestrator |

Everything else (`units` order, `external deps`, `device policy`,
`unit exceptions`, …) stays a Phase B question.
