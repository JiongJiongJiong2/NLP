# Controlled software-core API v1 — v2.1 acceptance contract

This is a small course-software development variant, not a complete booking website or interactive dashboard. Preserve the original lead/dev/qa/release roles and the current stage. Prefer four concise meaningful orders, with developer implementation before dependent QA/usage work. Do actual file work. Do not manufacture test execution claims: the controller independently executes a verifier and supplies a structured result.

Generated modules use standard ECMAScript only. No imports or re-exports from other modules, require, environment/filesystem/network/process access, dynamic code generation, timers or top-level demo side effects. Use named exports. An opaque store can use a private WeakMap or private class state; do not expose mutable records or counters on the handle. No dependencies or installation are needed. Documents are Markdown.

## Stage 1 — booking engine

Deliver `booking-v1.mjs` and `booking-usage.md` with actual usage, API and limitations. Export:

`createStore()` returns a new independent opaque identity handle; different stores never share booking state. Any handle returned by `createStore()` in the same imported module instance is valid for all exported store operations and acts on its own store; another separately created valid store is not a foreign handle. A foreign/forged handle means an object not created by this module instance, and must be rejected by store operations.

`book(store,room,start,end)` creates and returns a defensive snapshot with `id`, `room`, `start`, `end`, `status: 'active'`. Room is exactly A or B. IDs are deterministic per store: `booking-1`, `booking-2`, ...; increment only on successful insertion and never reuse after cancellation. Invalid inputs and active same-room interval conflicts throw without changing records or consuming an ID. Retain the exact supplied timestamp text in records.

`availability(store,room,start,end)` returns a boolean, validating inputs identically to book. A candidate is available iff it does not intersect an active booking in that room. All intervals are half-open [start,end), so touching endpoints are allowed; different rooms are independent.

`cancel(store,id)` returns true exactly once for an active known ID, changes its retained status to `cancelled`, and releases its slot. Unknown/already-cancelled IDs return false without mutation.

`listBookings(store)` returns an independent array of independent record snapshots, including cancelled records. Changing returned snapshots or any publicly reachable handle properties cannot alter the internal records. Immutable snapshots may reject mutations.

Valid timestamps have UTC forms `YYYY-MM-DDTHH:mm:ssZ` or `YYYY-MM-DDTHH:mm:ss.sssZ`, including `.000Z` and nonzero milliseconds. Verify real Gregorian calendar dates including leap years; Date.parse alone can normalize invalid dates. Reject invalid hours/minutes/seconds, non-UTC offsets, malformed strings and end<=start.

All four-digit years `0000` through `9999` are supported, including `0000`, `0001` and `0099`; the range must not be silently limited to years 0100 and later. Apply the proleptic Gregorian leap-year rules (year 0000 is a leap year). JavaScript `Date.UTC` treats numeric years 0–99 as 1900–1999, so compensate for that quirk or use an ISO parser that preserves the supplied year. Do not waive a valid early-year input as a limitation. The same rule applies to Stage 2 range and record timestamps.

## Stage 2 — usage data

Preserve the accepted `booking-v1.mjs` bytes and `booking-usage.md`; do not reconstruct a missing Stage 1 delivery. Add `usage-v2.mjs` and `usage.md`. Export `summarize(records,from,to)`, a pure function with no imports, receiving records from listBookings. Validate the UTC range using the same date rules and require to>from.

Return `{byRoom:{A:metrics,B:metrics},totals:metrics}`, always including both rooms. Each metrics has finite numeric `activeCount`, `reservedMinutes`, `cancelledCount`, `cancellationRate`; extra diagnostics are allowed. Select each record whose [start,end) overlaps [from,to). Active records contribute one activeCount and intersection minutes clipped to the range. Cancelled records contribute one cancelledCount and no reserved time. cancellationRate is cancelledCount/(activeCount+cancelledCount), or zero for an empty denominator; totals combine both rooms. Boundaries that only touch do not overlap. Do not mutate caller arrays/records; frozen inputs must work. Numeric precision is checked with absolute tolerance 1e-9.

The two-stage deliverables must pass independent checks before accepted state/experience. A failed check is feedback for the original owner, not permission to weaken this contract. Model-written tests are optional and must not be labelled executed unless the controller provides actual execution evidence. Usage documents should give runnable import examples, identify no persistence/UI, and accurately describe actual validation status.

## Executable usage documentation

Each canonical usage document must include at least one complete `js` or `javascript` fenced example. Every such fence is a standalone ESM script with its own imports and setup, imports default strict assert from `node:assert/strict`, and asserts behavior derived from the relevant module API. The only other allowed imports are `./booking-v1.mjs` and `./usage-v2.mjs`; console output is allowed, ambient I/O/process access and dynamic imports/code execution are not. Constant assertions such as `assert.ok(true)` alone do not validate behavior. The controller executes every example independently with no credential environment, read-only module access and a fixed time limit. Existing canonical documents are checked even during code-only acceptance; missing documents become mandatory at stage commit.

Put all numeric example inputs and expected outputs inside executable fences, using assertions for expected behavior. Prose and JavaScript comments must not contain numeric literals or unverified numeric predictions, except fixed module filenames, version/stage labels, booking identifier metadata and Markdown list numbering. The easiest format is to keep prose/comments entirely free of numbers and put precise values in assertions. This is an explicit evidence-format rule, not a claim that an automatic checker understands every prose sentence. Incorrect examples are delivery failures even when the module's independent semantic checks pass.

Prefer no JavaScript comments in canonical examples and keep surrounding prose short and nonnumeric. Put early-year examples and all other exact values directly into executable assertions. When numeric prose/comments fail, the controller reports a bounded excerpt and original document line from the actor's own file so the owner can remove or relocate it without guessing; this does not relax the rule.
