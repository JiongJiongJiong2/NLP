# Acceptance evidence and outstanding work

This is an implementation audit, not a completion claim. School requests in this scope: zero. Real calibration, two smoke runs, six development comparisons and twelve confirmation comparisons remain not_run.

| Requirement | Current evidence | Status |
| --- | --- | --- |
| Pinned Pi/shared model runtime | package-lock; handoff/runtime.ts delegates every stage to PiRuntime | Implemented; offline tested |
| Single intake with bounded field correction | submit_owner_plan; handoff-run.test.ts invalid-plan recovery | Implemented; mock tested |
| Two workers, dependency ordering, Owner synthesis | strategy.ts; worker assignment checks; HTTP overlap test | Independent path tested; dependent path needs dedicated regression |
| At most one directed repair | request_repair yield, repair unit and unique continuation | Mock tested |
| Artifact root completion, no final duplication | DocumentDelivery, getCompletion, completeArtifact | Mock and local HTTP tested |
| S/B/R independent roots and body timing | run.ts; explicit full/reference projection; actual local HTTP body test | Implemented; no school evidence |
| Fine-grained immutable reads | evidence-store.ts exact root/revision/hash/claim checks | Unit and Pi loop tested |
| Owner adoption provenance | Owner prompt requires reading bodies; reads are recorded | Final adoption declarations and mechanical enforcement incomplete |
| Input/rubric isolation | public source loader, evaluator-only scoring, manifest tests | Current suite checked |
| Root resources and all request charges | ResourceLedger, RequestGate, real loopback counts | Implemented; synthetic usage only |
| Durable budget across phases | sealed single-use resume; development continuation HTTP test | Same-plan continuation tested; version/authorization amendment incomplete |
| Freeze confirmation | CandidateFreeze hash checks; continuation API | Unit tested; full confirmation success test pending |
| Data | 2 smoke + 6 development + 12 synthetic confirmation tasks | Files/hash checks complete; no external blind benchmark |
| Independent semantics | artifact-bound human review rubric + QuickJS hidden cases | Scorers tested; task outputs unreviewed/not_run |
| Calibration/prefix | <=12 calls, shared prefix gate, files/marker/tool checks | HTTP failure stop tested; full positive calibration test pending |
| Full regression | npm-check-candidate-v2.log | Running at audit creation |
| Real executable commands | three-agent-handoff.ts plan/verify/dry-run/run-prefix/continue/score/report/freeze | CLI surfaces exist; later phase gates need final audit |
| Actual semantic task delivery | offline-demo-v2 produces scripted files only | Not established for school model |
| Incremental R benefit/default | No school S/B/R observations | Not established; do not claim R wins |

Before requesting new live authorization, finish the remaining independent enforcement and regression work, refresh the immutable plan/version hashes, and provide the concrete prefix command and output location. Do not reuse old 1812 scope allowances. The proposed 1356/1500 ceilings and 204 prefix are upper bounds, not permission or quotas to consume.

## Candidate v3 verification update

The fixed candidate passed `npm run check` under Node24.5.0:295 tests passed, zero failed; both TypeScript configurations and build passed. Default `npm run demo` passed. Logs are npm-check-candidate-v3.log and npm-demo-candidate-v3.log in runs/three-agent-handoff-20261111. The earlier source-identity failures were caused by editing during a source-sensitive regression; their three test files subsequently passed all24 tests with source fixed. Original failure logs remain preserved.

Previously pending engineering items now have evidence: mandatory final provenance declarations with unread/unseen rejection; dependent-worker serial/full-import HTTP checks; positive calibration HTTP+QuickJS;36-root frozen confirmation loopback; sealed development continuation; versioned one-time revision with inherited charges. See tests/handoff-provenance.test.ts, handoff-wire.test.ts, handoff-calibration-http.test.ts, handoff-continue-http.test.ts and handoff-request-gate.test.ts. These do not establish school-model correctness.

The actual candidate plan is full-plan-v3.json, hash a054866cf018a0c96f242d92fc319a9f5dafec6eed315f1483e5613ad2d14600. live-preparation-v3.json provides the exact config and prefix command. New authorization is still unbound. No new school call has been sent. Real experiments, artifact-bound semantic reviews, per-task live failures, benefit analysis and empirical default selection remain incomplete. The overall objective is not achieved.
