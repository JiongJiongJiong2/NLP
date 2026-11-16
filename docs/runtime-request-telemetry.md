# Runtime request telemetry

PiRuntime emits additional v1-envelope events: pi.model_request.started, first_update, completed and interrupted. Each carries the logical call index and elapsed milliseconds; completed/interrupted include firstUpdateMs when observed. No prompt, response content, credentials or headers are emitted by these events.

first_update means the first update exposed by the Pi SDK, not the first network byte. These events locate waiting inside the runtime but cannot identify a gateway/backend/SDK cause or count SDK HTTP retries. Interrupted calls can lack final token usage; known usage is retained as before. Existing task/result, provider selection, logical budgets and offline demo behavior are unchanged.

Tool lifecycle events additionally include toolCallId when provided by Pi, so per-phase observers can pair concurrent executions correctly. Tool durations are individual intervals and can overlap; their sum is not necessarily a partition of wall time.

PiRuntimeOptions.includeBuiltInTools defaults to true. A pure decision phase can set it to false and return no custom tools, yielding a text-only model request. This prevents tools inherited from the shared runtime from consuming a one-call structured-decision allowance. Coding phases retain the original tools; model/provider and core root budgets do not change.

2026-11-11: compatible-sse-v2 additionally records optional httpHeadersMs on pi.http_response, pi.http_first_body.firstBodyMs for the first nonempty body chunk, and responseModels/httpHeadersMs/firstBodyMs on pi.wire_response. Times start immediately before the actual HTTP dispatch. First body includes possible SSE keepalive bytes and is not time to first content/reasoning token. The reported model names are bounded service labels with known API key occurrences removed, not proof of the underlying model revision. Existing event envelope/schemaVersion stays1; older records are unchanged.
