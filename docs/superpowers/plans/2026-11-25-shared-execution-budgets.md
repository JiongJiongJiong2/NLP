# Shared Execution Budgets Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans in the existing worktree. The user approved the proposed values and clarified that Mid-Test must exercise the same general system defaults.

**Goal:** Use 120 model calls per run, 30 responses per role execution and 600000 ms per role execution across the web workspace, collaboration CLI and Mid-Test adapters.

**Architecture:** Define fallback budgets once in the shared configuration parser. Collaboration and scenario configuration inherit those defaults; explicit supplied budgets retain precedence. A shared collaboration config loader handles provider selection so evaluation adapters do not inherit the separate short connectivity-smoke configuration.

**Tech Stack:** TypeScript, pinned Pi 0.57.1, node:test and offline model fixtures.

**Spec:** User approval and follow-up dated 2026-11-25: Mid-Test is a test of the general project, not a separate runtime profile.

## Constraints and Review Focus

- Preserve original test source files, historical reports, existing products and in-flight user work.
- No Mid-Test-specific budget profile or dataset detection in the runtime.
- Explicit budgets still enforce their configured limits; default changes do not rewrite past runs.
- Mock/demo remain offline; UST credentials remain environment-only, provider output defaults remain intact.
- Preserve output/context recovery, model accounting, phase reservations and v1 events.
- Cover actual execution beyond the old 24-turn/60-call limits, recorded effective timeout, CLI adapter defaults, and explicit adapter overrides above the former 150-call ceiling.

## Task 1: Unify configuration and verify entry points

- [x] Add failing offline regressions for a long web execution and the actual Mid-Test CLI configuration/report.
- [x] Define shared fallback limits; let collaboration/scenario config inherit them; share provider-aware config loading across entry points.
- [x] Remove old forced Mid-Test time/turn overrides and implicit 100-call default. Keep optional explicit positive call budgets.
- [x] Pin older failure-recovery regression fixtures to their intended small budgets so they continue testing those boundaries.
- [x] Update current capability/configuration documentation while preserving historical experiment facts.
- [x] Run `TMPDIR=/private/tmp npm run check` and `TMPDIR=/private/tmp npm run demo`; all 181 tests, typecheck/build and offline demo pass.
- [x] Obtain one read-only review, resolve material findings, then reload idle local services and verify workspace/history/product preservation.

## Clarification

The earlier proposal to separate daily and fixed evaluation budgets is superseded by the user's latest instruction. Source prompts and historical experiment records remain unchanged; future evaluation runs record the newly selected effective budgets.

## Verification and Review

Initial regression run reproduced all three old-limit failures: a 25-turn worker caused partial web delivery; the actual Mid-Test CLI recorded 100 rather than the shared 120 calls; explicit 200 calls was rejected by its old ceiling. After implementation the web fixture completes 69 real offline Pi responses and records the 600000 ms role deadline, while the CLI adapter records the shared defaults and the explicit override correctly.

Independent review identified that provider switching deleted explicitly configured output/context limits. A regression first reproduced 16384 instead of the caller's 700-token allowance; the fix removes redundant capacity declarations from the shipped configuration and preserves every explicit custom capacity. Final suite: 181/181 tests, typecheck/build and default offline demo passed. Current documentation was aligned with inherited budgets and optional overrides.

Additional offline entry checks: collaboration CLI records 120/30/600000; the public software scenario completes both stages with exact 36-call accounting and a manifest recording the same limits. These are plumbing checks, not validated task quality or a new live API/Mid-Test result.

After confirming all workspaces idle, reloaded the existing UST web services on ports 4317–4319. All entry pages respond; four workspaces, twelve existing tasks, messages, uploads and artifact lists match their pre-reload snapshots. All ten original Mid_Test Markdown files still match the supplied originals. No task was interrupted and no commit or push was made.
