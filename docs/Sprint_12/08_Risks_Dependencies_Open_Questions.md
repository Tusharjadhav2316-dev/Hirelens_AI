# Risks, Dependencies and Open Questions — Updated

| ID | Risk / question | Required action | Gate |
|---|---|---|---|
| MP-01 | RapidAPI subscriptions may not be active | Verify dashboard subscription status | Day 2 |
| MP-02 | Free quotas may differ from earlier estimates | Record actual plan and quota | Day 2 |
| MP-03 | Endpoint/parameter assumptions may be wrong | Verify each product's current docs and test endpoint | Day 2 |
| MP-04 | India/Pimpri-Chinchwad coverage may be weak | Run identical benchmark | Day 3 |
| MP-05 | JSearch may overlap with Indeed/Glassdoor inventory | Measure duplicate overlap | Day 3 |
| MP-06 | Provider terms may restrict caching/display/storage | Review current terms | Day 3 |
| MP-07 | RapidAPI may charge overages | Configure internal hard stops below plan limits | Day 6 |
| MP-08 | Slow provider may delay response | Bounded parallel requests and deadline | Day 5 |
| MP-09 | Incorrect deduplication may merge different jobs | Conservative matching and fixtures | Day 5 |
| MP-10 | Location may be inferred too broadly | Distinguish exact locality, nearby city and remote | Days 3–5 |
| MP-11 | Provider response shape may change | Runtime validation and contract tests | Day 4 |
| MP-12 | Existing UI/persistence may differ from audit assumptions | Re-verify Day 1 evidence before implementation | Day 1 |
| MP-13 | API keys may leak through client bundle/logs | Server-only env and redaction tests | Days 2–4 |
| MP-14 | Seven days is tight for three providers | Prioritize correctness, no fake completion | Day 7 |

## Open decisions requiring owner input
- Whether nearby-location expansion is opt-in or default.
- Whether a partial result response is sufficient for the first UI release or incremental streaming is required.
- Whether provider terms allow caching and for how long.
- Whether provider plan limits are hard caps or overage-billed.
- Whether any provider should be excluded after benchmark.

Do not silently resolve consequential product or terms decisions. Record evidence and ask the owner.
