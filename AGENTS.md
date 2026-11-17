# Repository guidance

Prefer concise paragraph-style explanations. This repository provides only the shared platform for a course project. Meeting discussions describe individual members' ideas; they are not platform requirements, a backlog, or a roadmap. Members independently choose and implement their projects. Keep shared infrastructure generic and use actual integration needs to evolve interfaces. Do not infer a plan to implement, combine, or adopt member ideas from meeting notes. Implement a specific mechanism only when explicitly requested.

Use the pinned Pi package versions and the shared runtime for all model calls. Keep UST credentials in environment variables or the ignored `.env`; never place keys in source, fixtures, JSON config or reports. Tests and the default demo must remain offline. Clearly distinguish mock plumbing checks, successful execution and validated task correctness.

Run `npm run check` and `npm run demo` after changes to core behavior. Keep documentation aligned with actual capabilities and preserve the versioned event contract. Candidate external benchmarks and replay tools are not integrated until an adapter is implemented and verified.

For teacher-task runs, the developed system's agents must initiate and perform the testing, browser operations, fact checking, calculations, and repair/retest workflow through their actual tools. Codex may implement tools and independently audit execution evidence. Codex must not perform the agents' required tests for them or count host-side audits, manually prepared answers, or edited outputs as system-agent accomplishments. Acceptance evidence must identify the actual system agent, its tool invocation, observed result, and any subsequent repair and retest.

The team uses main for stable versions and develop for integration. Do not create remote repositories, publish data or invite collaborators unless requested.

Contributor onboarding is in CONTRIBUTING.md. Public interface changes follow docs/development-contract.md; claims about research outcomes follow docs/research-contract.md with templates/experiment-record.md. These documents distinguish current implementation from proposed evaluation work; do not present a template, mock run or unconnected interface as an implemented scorer.
