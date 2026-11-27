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
