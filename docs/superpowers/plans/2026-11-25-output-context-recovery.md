# Output Context Recovery Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans for this runtime change; keep implementation and verification in the current worktree.

**Goal:** Recover long unfinished responses without repeatedly sending the full response until the declared context window is exhausted.

**Architecture:** Keep visible output fragments in the host for final assembly. Reduce only the unfinished assistant response in subsequent requests, preserving original instructions and completed tool history; use its original input usage as the context anchor without altering real usage accounting.

**Tech Stack:** TypeScript, pinned Pi 0.57.1, node:test, local streaming HTTP fixtures.

**Spec:** User request dated 2026-11-25; runtime failure `Output token limit recovery stopped: insufficient context space for continuation`; compatibility semantics in `docs/output-recovery.md` and `docs/development-contract.md`.

## Global Constraints

- Keep Mid_Test source inputs, evaluation configuration and scheduling budgets unchanged (web 60 calls, 24 turns, 180000 ms per execution).
- Keep defaults: 16384 output tokens, declared context 32768, two continuations; permit explicit provider-confirmed context overrides.
- All model calls use the shared runtime; tests and demo remain offline.
- Preserve real tool effects, token accounting, cancellation/deadline priority and the v1 event envelope.
- Never derive provider capacity from its model name or rewrite historical failures.

## Review Focus

- No silent deletion of original requests, attachment reads or completed tool results.
- Multiple truncations and an idle retry after reduction keep correct accounting and output assembly.
- Reasoning-only truncation never adds a placeholder or private reasoning to the final answer.
- Tool/terminal drafts never execute partially or replay earlier successful writes.
- Oversized original input still fails honestly within the original budgets.

## Task 1: Recover unfinished output and expose confirmed capacity

**Files:** `src/runtime/pi-runtime.ts`, `src/config.ts`, `tests/output-recovery.test.ts`, `tests/plan-completion.test.ts`, `.env.example`, `docs/output-recovery.md`, `docs/development-contract.md`, `docs/collaboration-engine.md`, `docs/budget-control.md`.

**Interfaces:** Existing `PiRuntime.execute` and `parseConfig`; optional `UST_CONTEXT_WINDOW`; additive metadata event `runtime.context_recovered` with `mode`, `removedCharacters`, `retainedCharacters`, `contextWindow`.

- [x] Reproduce the failures with local streaming fixtures: long text, long tool drafts, terminal planning and missing usage fail before a continuation request.
- [x] Preserve full visible fragments outside requests; reduce long responses to a bounded Unicode tail only when context headroom is low. Drop unfinished tool/terminal drafts before regeneration.
- [x] Anchor the rewritten request at its prior input usage, keeping provider usage unchanged. Preserve limits and original history; reject genuinely oversized immutable input.
- [x] Verify a recovered plan commits once and starts real offline Pi Workers; cover reasoning-only output, repeated truncation and idle retry.
- [x] Validate `UST_CONTEXT_WINDOW` for UST only and align documentation with actual limits.
- [x] Run `TMPDIR=/private/tmp npm run check` and `TMPDIR=/private/tmp npm run demo`; all 177 tests, typecheck/build and offline demo pass.
- [x] Obtain an independent read-only review of this change; resolve material findings with regression coverage.
- [x] Check all scoped workspaces for active tasks before reloading the local services; verify existing history stays available.

## Evidence

Initial targeted run: five new cases failed for the expected missing recovery/configuration behavior; oversized original input correctly remained failed. After implementation, 31 targeted runtime/plan tests passed. These are offline engineering checks, not an independent Mid_Test quality score or a new live benchmark run.

Independent review found four material boundaries: a queued time warning bypassed truncation recovery; tails needed to fit remaining capacity; missing usage lost prior measured anchors; text alone could falsely complete a terminal-tool execution. Each was reproduced by a failing test, then fixed. Both shorter and long visible text now fit their tail to the available space. Final full verification: 177/177 tests, typecheck/build and default offline demo passed. The generic terminal prompt now refers to the selected tool's schema rather than assuming a planning-specific payload.

Review boundaries: provider capacity remains unverified and is never inferred from the model name; no new live Mid_Test correctness claim is made. Full-suite checks and local service state/reload verification are performed by the implementer. No historical test reports or products are rewritten. Thirteen source/configuration hashes match the pre-change baseline.

Waited for user task `task-771b3472` to finish before reloading the services. After reload, all three entry pages returned 200; four workspaces and twelve existing tasks retained exactly the same task statuses, message counts, uploads and artifact lists. No running task was interrupted. Changes remain in the local working tree for review; no commit or push was performed.

Later on 2026-11-25, the user explicitly requested common runtime budgets across the product and Mid_Test; that supersedes this completed task's earlier budget-freeze constraint. The historical checks above describe the output-recovery milestone. The later budget change and its separate verification are recorded in `2026-11-25-shared-execution-budgets.md`.
