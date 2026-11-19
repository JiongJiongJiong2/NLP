# Runtime request telemetry

PiRuntime emits additional v1-envelope events: pi.model_request.started, first_update, completed and interrupted. Each carries the logical call index and elapsed milliseconds; completed/interrupted include firstUpdateMs when observed. No prompt, response content, credentials or headers are emitted by these events.

first_update means the first update exposed by the Pi SDK, not the first network byte. These events locate waiting inside the runtime but cannot identify a gateway/backend/SDK cause or count SDK HTTP retries. Interrupted calls can lack final token usage; known usage is retained as before. Existing task/result, provider selection, logical budgets and offline demo behavior are unchanged.

Tool lifecycle events additionally include toolCallId when provided by Pi, so per-phase observers can pair concurrent executions correctly. Tool durations are individual intervals and can overlap; their sum is not necessarily a partition of wall time.

PiRuntimeOptions.includeBuiltInTools defaults to true. A pure decision phase can set it to false and return no custom tools, yielding a text-only model request. This prevents tools inherited from the shared runtime from consuming a one-call structured-decision allowance. Coding phases retain the original tools; model/provider and core root budgets do not change.

2026-11-11: compatible-sse-v2 additionally records optional httpHeadersMs on pi.http_response, pi.http_first_body.firstBodyMs for the first nonempty body chunk, and responseModels/httpHeadersMs/firstBodyMs on pi.wire_response. Times start immediately before the actual HTTP dispatch. First body includes possible SSE keepalive bytes and is not time to first content/reasoning token. The reported model names are bounded service labels with known API key occurrences removed, not proof of the underlying model revision. Existing event envelope/schemaVersion stays1; older records are unchanged.

The `pi.wire_response` event also exposes `systemFingerprints` when the provider supplies `system_fingerprint` in its streamed response. The array is empty when absent. Both identifier arrays are size-bounded and redact the configured credential. These are provider labels.

`pi.http_error` includes a bounded machine error code when present, header-arrival state, and whether the signal was aborted. It does not contain the error body or headers.

### Course scenario request deadlines

`PiRuntimeOptions.requestTimeoutMs` is an opt-in timeout for one compatible SSE HTTP attempt, including response body reads. It composes with the role and session cancellation signal. A timeout records `pi.http_error` with `requestTimeout` and the `before_headers` or `after_headers` location. The transport issues at most one HTTP attempt per logical request. Any strategy recovery uses a new work-unit identity and retains the original request and any unknown usage.

A failed local context estimate emits `pi.context_rejected` with the logical request number, UTF-8 input and component byte estimates, the limit and `httpSent: false`. This precedes the wire observer and HTTP reservation. Estimate bytes and provider-reported usage remain distinct.
