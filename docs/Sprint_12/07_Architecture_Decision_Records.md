# Architecture Decision Records — Updated Multi-Provider Plan

## ADR-12-01 — Sprint 12 scope
Sprint 12 is redefined as Real Job Discovery (Days 1–7) and Intelligent Interview Trainer (Days 8–14). Payments are displaced, not cancelled.

## ADR-12-02 — Three independent provider integrations
**Decision:** Evaluate and integrate JSearch, Indeed third-party RapidAPI product and Glassdoor third-party RapidAPI product as independent provider adapters. No permanent primary/backup designation.
**Reason:** Owner explicitly wants all three used to improve coverage and manage separate free quotas.
**Conditions:** Each provider must pass actual API, India coverage, accuracy, terms and quota verification. A provider that fails must be reported and excluded only after owner approval.

## ADR-12-03 — Dynamic multi-provider orchestration
**Decision:** Use a server-side orchestrator to choose eligible providers for each query and run them concurrently within bounded time/quota budgets.
**Alternatives:** Sequential fallback; one fixed provider; all providers without quota controls.
**Reason:** Sequential fallback increases latency; fixed provider reduces coverage; uncontrolled fan-out exhausts free limits.
**Trade-off:** More complex telemetry, concurrency and quota management.

## ADR-12-04 — Provider-specific adapters and capability maps
Each provider adapter owns its endpoint, parameter mapping, authentication, response parsing, error mapping and capability declarations. The UI must not assume identical filters.

## ADR-12-05 — Canonical normalization and provenance-preserving deduplication
Normalize to one job model. Preserve `sourceProviders[]` and provider IDs/URLs where permitted. Similarity-only matching must not merge distinct vacancies.

## ADR-12-06 — Quota ledger and permitted cache
Track each provider independently. Internal caps must remain below verified plan limits. Cache only data and fields permitted by each provider's current terms.

## ADR-12-07 — Reuse existing matching engine
Reuse existing `analyzeJobMatch()` through a thin honesty wrapper. No new opaque AI match score. Scores can be unavailable when evidence is insufficient.

## ADR-12-08 — Server-side user-owned job persistence
Use existing authenticated Firebase Admin/Firestore route patterns. Do not rebuild persistence. Confirm ownership and rules from Day 1 audit.

## ADR-12-09 — Honest application tracking
Opening a provider job link is `Link Opened`. Only explicit user confirmation changes status to `Applied`.

## ADR-12-10 — Interview Trainer architecture
Retain original Days 8–14 design: extend existing Firestore sessions, server-authoritative lifecycle, mode-specific strategies, deterministic aptitude grading and evidence-grounded qualitative reporting.
