# Antigravity Execution Rules — Sprint 12

## Day-by-day operation
1. Read the master plan and the current day's document completely.
2. Read relevant architecture, API contract, QA and risk documents.
3. Inspect the actual repository before assuming paths or implementation details.
4. Execute only the current day. Do not start future days.
5. Before coding, state the files expected to change and why.
6. Do not modify unrelated features or refactor unrelated code.
7. Preserve existing UI and working functionality.
8. Never expose or commit API secrets.
9. Run the tests relevant to the current day's work and record exact commands/results.
10. Create the day's evidence files under `docs/Sprint_12/evidence/`.
11. Update the sprint index/change log with factual completion status.
12. End with a concise report: completed, files changed, tests, blockers, risks, next-day prerequisites.
13. Stop and wait for owner review/approval before proceeding to the next day.

## Approval gates
- Day 1: audit only; no source changes and no live API calls.
- Day 2: API contract probes only; no production integration.
- Day 3: benchmark and decision proposal; wait for owner approval before adapters.
- Day 4–7: implement only after approval; no provider substitution without approval.
- Day 7: owner acceptance gate before Interview Trainer workstream.
- Day 8–14: follow original Interview Trainer day documents and architecture.

## Evidence integrity
Never report a test as passed unless it was run. Distinguish `PASS`, `FAIL`, `BLOCKED`, `NOT RUN`, and `NOT VERIFIED`. Do not invent API results, quota numbers, coverage, response times or terms conclusions.
