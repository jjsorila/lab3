# Lab 3 verification

Implemented November 27, 2026, against the local PostgreSQL database, Ollama and two mock supplier APIs.

## Implementation

- Added all three Markdown documents from the plan, package-relative loading, section indexing, hyphen/plural normalization, weighted keyword retrieval and real-path checks that reject escaped files.
- Added the FAQ strategy and tool with required retrieval, temperature 0.05, an unchanged shared runner, a pre-synthesis missing-document short circuit, and extractive policy rendering.
- Registered FAQ alongside inventory and supplier workers. Deterministic routing repairs missing FAQ and hybrid routes while preserving supplier priority; worker execution remains parallel with combined status labels.
- Added named inventory lookup enforcement and concise factual rendering for named inventory/supplier requests. Existing database, supplier clients, runner, frontend, SSE controller and health endpoint remain in use.
- Kept root `.env` tracked at the user's explicit request. Updated root configuration and `.env.example`; no additional `.env` files were created.

## Automated results

`npm run test:coverage`: **88 tests passed**, 17 backend test files.

| File | % Stmts | % Branch | % Funcs | % Lines |
| --- | --- | --- | --- | --- |
| All backend services | 99.59 | 97.64 | 100 | 100 |

Frontend unit tests and coverage are excluded. `npm run build` passed.

Tests cover normalized retrieval, package-root paths across working directories, traversal and real-path escapes, Markdown-only filtering, empty/unsupported queries, mandatory retrieval despite incorrect model output, policy hallucination rejection, missing-document short circuits, dynamic models, sanitized history, parallel inventory-plus-FAQ status, all-three-worker routing, and named-title catalog suppression. Retrieval averaged approximately **0.015 ms** across 1,000 warmed searches during the live check.

## Live results

`npm start -- --no-watch` started all five services, including PostgreSQL schema sync/seeding. `node --env-file=.env scripts/verify-lab3.js --chat` passed every plan scenario through real Ollama and SSE:

| Query | Verified result |
| --- | --- |
| How do I preorder GTA 6 online? | FAQ-only route; documented $10 deposit, 48-hour cutoff and online steps; Router → FAQ → Ready |
| which supplier has minecraft stock? | Supplier-only route; explicit missing title at both suppliers; no unrelated games |
| Is GTA 6 in stock, and how do I pre-order it online? | Inventory + FAQ route; database reported 3 units at $69.99; documented preorder terms; combined Inventory Agent + FAQ Agent badge |
| What is your policy on trading in used consoles? | Exact no-document support referral; no fabricated trade-in policy |

The complete live chat run preceded the final concise inventory/supplier rendering changes; those changes passed the backend suite and build afterward. The live service check confirmed the unchanged frontend was served, but no interactive browser verification was performed.

`node scripts/verify-lab3-watch.js` verified the real root `.env` watcher: FAQ_MODEL changed to a temporary marker, appeared in `/api/health`, then returned to the original model. The root file was restored. Windows required elevated process cleanup for the isolated watch-test server. Task servers were stopped afterward.

## External verification remaining

GitHub push/pull and first boot on a second laptop were not performed. The configured origin currently points to the Lab 2 repository. No commit or push was made. Tracked Markdown and package-root resolution support transfer; follow README setup instructions on the destination machine.

## Natural grounded FAQ revision ? November 30, 2026

Lab 3 PLAN.md and the FAQ implementation now allow natural wording and flexible formatting from retrieved Markdown evidence. Source references are attached by code. The unchanged runner executes mandatory retrieval without a model selection call; successful retrieval gets one writing call at temperature 0.2, while no matches need no writing call. Old assistant replies never enter the writing evidence. Follow-ups resolve from previous user questions and search again.

Policy checks validate real quoted lines, figures, time units, key eligibility/condition terms, negation, contacts and obvious order-action claims. Invalid writing or model failure uses a readable cited excerpt; valid selected evidence narrows that excerpt. Compound policy parts are searched separately to retain an incomplete-coverage warning even when the writer fails. Router hybrid replies directly preserve labeled specialist answers and references without an unused synthesis call.

Validation:

- 118 backend tests across 17 files passed. Statements 99.52%, branches 97.51%, functions 100%, lines 100%.
- Tests cover accepted natural paraphrases, quote/citation normalization, receipt and eligibility omissions, changed amounts and time units, invented contacts/actions, partial fallback warnings, contextual retrieval, missing information, model errors, cancellation, Markdown reindexing on restart, and direct hybrid composition.
- Local five-service startup, four-agent health, FAQ matching/normalization and basic UI availability passed. Mean FAQ retrieval was approximately 0.004 ms in the live script measurement; timing depends on the machine.
- Live Ollama/SSE checks passed for opened-game returns; a contextual follow-up despite an earlier false 999-day answer; returns plus an undocumented used-console trade-in question; combined GTA 6 stock/preorder advice with combined badges and source references; and an undocumented-policy no-information answer.
- Early live runs exposed a missing partial-coverage warning and brittle model-written quote metadata. Those paths were corrected and the live scenarios repeated successfully. The local 3B model still sometimes omitted qualifiers or supplied incomplete evidence, so these drafts correctly used source excerpts. Natural prose is accepted when checks pass; these checks are conservative and do not prove all paraphrases semantically equivalent or guarantee zero hallucinations.
- The existing Markdown policies, inventory/supplier agents, shared runner/guardrails, frontend, credentials and environment-file tracking were preserved. No deep frontend tests, commit or push. User-deleted Lab 2 documents were left deleted.
- Verification app processes were stopped; ports 4001, 4002, 4003, 4004, and 5173 were confirmed closed. PostgreSQL and Ollama were left running as found.

## Customer-support reply style ? November 30, 2026

FAQ-backed policy replies now address the customer directly. Normal and fallback replies omit ?according to?, visible source labels, filenames, and retrieval explanations. Policy evidence remains in response metadata and is preserved during hybrid composition. The prompt allows practical explanations, empathy, and a focused clarification while retaining the existing factual checks and read-only action boundaries. Missing/partial-policy replies use customer-facing wording. Lab 3 PLAN.md, README, and sample prompts were updated.

All 122 backend tests passed: statements 99.52%, branches 97.54%, functions 100%, lines 100%. Tests cover supported customer-facing prose, attribution-free fallback, readable procedure steps, preserved internal evidence, and hybrid metadata. Live manager/Ollama checks returned the opened-physical-game exception with the same-title/30-day conditions and no visible attribution; an undocumented trade-in question returned an honest support-style limitation. The verification manager was stopped and port 4002 confirmed closed. No frontend changes, deep frontend tests, credential changes, commit, or push.
