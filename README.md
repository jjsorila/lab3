# Inventory, Supplier & FAQ Portal — Lab 3

A local, read-only game inventory, supplier and store FAQ portal. An Ollama router delegates to inventory, supplier and FAQ specialists, including parallel stock-and-policy requests. PostgreSQL/Sequelize provides internal inventory; two local `json-server` APIs provide mock wholesale catalogs; tracked Markdown files provide fictional store policies. The existing React UI renders agent/model badges from backend status events.

Lab 3 adds `FAQ_MODEL` and `FAQ_DOCS_DIR` in root `.env`. Current Markdown documents are indexed by section at manager startup, with normalized keyword retrieval and no vector database. Restart the manager after editing documents. Each FAQ turn retrieves again; follow-ups use previous user questions for context, never previous assistant policy claims. One writing call at temperature 0.2 can explain the retrieved policy naturally, in a concise customer-support style, usually 1-3 short sentences, with evidence tracked internally. Conservative evidence, figure, time-unit and condition checks fall back to direct policy text when needed. Missing answers return an honest no-information reply. These checks reduce unsupported answers but do not prove every paraphrase correct.

Run `node --env-file=.env scripts/verify-lab3.js` with all five services running for service/health and retrieval checks; add `--chat` for the basic plan scenarios or `--natural` for returns, contextual follow-ups, partial coverage, hybrid replies, and unsupported policies through real Ollama and SSE. `node scripts/verify-lab3-watch.js` temporarily changes and restores root `FAQ_MODEL`, verifies manager watch restarts on isolated port 4402, and stops its own manager. See [LAB3_VERIFICATION.md](LAB3_VERIFICATION.md) and [TEST_PROMPTS.md](TEST_PROMPTS.md).

## First boot

Requires Node **22.12 or newer**, PostgreSQL, and Ollama. All commands below run from the repository root.

1. Run `npm install` (npm workspaces installs all three apps and the root supplier API dependency).
2. Copy `.env.example` to `.env` and set your local database credentials. This is the **only** `.env` file. `DATABASE_URL` takes precedence over discrete `DB_*` connection fields; update both if you keep both.
3. Start PostgreSQL. Run `npm run setup:db` once to create `inventory_db` using Sequelize's database interface. It is safe to repeat; the configured user needs permission to create databases. Alternatively provision the database yourself.
4. Start Ollama and install the configured models: `ollama pull qwen2.5:3b` for the router and `ollama pull llama3.2:3b` for both workers by default. Any tool-capable models can be selected independently in root `.env`.
5. Run `npm start`, then open **http://localhost:5173**. This starts the inventory backend (4001), manager (4002), two supplier APIs (4003 and 4004), and UI (5173).

The backend syncs the schema and seeds five fictional sample inventory records on startup. Existing SKU records are never overwritten. Set `SEED_ON_START=false` to disable automatic seeding; `npm run seed` runs it manually. Sample prices and quantities are lab data, not real retail availability.

The development servers bind to loopback. The portal uses Vite's `/api` proxy to the manager; database credentials never enter the frontend bundle. This lab has no authentication and is intended for local use. `npm run build` produces the frontend bundle; serving that build outside Vite requires a reverse proxy from `/api` to the manager.

## Commands

| Command | Purpose |
| --- | --- |
| `npm start` | Run all five services, with backend workspace + root `.env` watching |
| `npm start -- --no-watch` | Run five services without backend restarts during longer live checks |
| `npm run start:supplier:apex` | Start the Apex mock API independently |
| `npm run start:supplier:vanguard` | Start the Vanguard mock API independently |
| `npm run setup:db` | Create the configured PostgreSQL database if absent |
| `npm run seed` | Sync tables and insert missing sample SKUs |
| `npm test` | Isolated backend Vitest tests |
| `npm run test:coverage` | Combined backend service coverage, with a 90% threshold on all four metrics |
| `npm run build` | Build React for production |

With the app running, `node --env-file=.env scripts/verify-lab2.js` checks all five services, supplier totals and ties, read-only APIs, normalized matching, partial outages, and registry health. Add `--chat` to exercise real Ollama routing, supplier comparison, catalog totals, greetings, and a hybrid restock query with combined SSE statuses. The original `scripts/verify-local.js` remains available for Lab 1 inventory checks. These opt-in live checks are separate from the isolated Vitest suite.

Press Ctrl+C to stop. Each workspace also has its own `npm start` script. The root launcher executes Node directly rather than relying on OS-specific shell command syntax.

## Configuration

The root `.env.example` documents ports, connection pooling, model names, supplier URLs and names, and future agent placeholders. Lab 2 activates the router (`ROUTER_MODEL`), inventory worker (`INVENTORY_MODEL`), and supplier worker (`SUPPLIER_MODEL`). Change a model in root `.env`; Node's watchers restart the manager, and `/api/health` reports the new configuration. The browser refreshes health on load, focus, and every 15 seconds. Changes to supplier API or frontend/proxy ports require restarting `npm start`.

`SUPPLIER_APEX_NAME` and `SUPPLIER_VANGUARD_NAME` control supplier display names in both router and supplier prompts and tool results. Supplier API URLs and ports are also configured in the same root file. `SUPPLIER_TIMEOUT_MS` defaults to 10000. Keep each supplier URL consistent with its port. Existing local database credentials are preserved.

`SUPPLIER_TEMPERATURE` defaults to **0.05** and accepts 0–0.1 for deterministic wording. Router and inventory calls keep their existing defaults; FAQ writing uses 0.2. All specialist models default to `llama3.2:3b` and remain independently configurable.

`OLLAMA_DISABLE_THINKING=true` sends `think:false`; set it to false to omit that flag for a model that does not support it. Requests default to a 120-second Ollama timeout and 10-second inventory HTTP timeout. Cancel a pending chat with Stop. Tools are read-only, allow-listed, and limited to two rounds, with a maximum of ten calls per round. Replies without any verified tool execution are replaced with a safe fallback.

## APIs

Backend at `http://localhost:4001`:

| Endpoint | Result |
| --- | --- |
| `GET /api/products?limit=50&after=0` | Catalog page, ascending ID |
| `GET /api/products/search?name=Elden` | Literal, case-insensitive partial name search |
| `GET /api/products/status/in_stock` | All positive stock, including low stock |
| `GET /api/products/status/low_stock` | Positive stock at or below its per-item threshold |
| `GET /api/products/status/out_of_stock` | Exactly zero stock |
| `GET /api/products/summary` | Full-catalog totals, rankings, and out-of-stock count |

Catalog and status endpoints accept `limit` (default 50, maximum 100) and `after` (last ID from the preceding page). The manager collects pages so catalog tools do not silently omit records. A 10,000-item tool safety limit raises an explicit error rather than returning a partial result. Search returns at most 100 results; ambiguous partial names prompt clarification. Summary scans bounded keyset pages in one repeatable-read snapshot and computes value in integer cents. Ties in summary rankings resolve to the lowest ID. Comparison tools report ties explicitly and return every pair for 2–10 distinct products.

Indexes cover unique SKU, stock, category, price, name, and `(stock, lowStockThreshold)`. B-tree indexes cannot guarantee accelerated arbitrary substring `ILIKE` searches or comparisons between two columns; PostgreSQL may prefer sequential scans, especially for the five-row seed catalog. For a substantially larger catalog, evaluate `pg_trgm` with a migration and production query plans.

Manager at `http://localhost:4002`:

- `GET /api/health`: `{ status, agents: [{ id, name, model }] }`, built from the router plus its live registry of worker strategies.
- `POST /api/chat`: JSON `{ query, history: [{ role, content }] }`, returns SSE.

SSE events: `status` (backend-provided label), `tool` (executed tool name), `token` (`{ text }` reply chunk), `done` (`{ reply, toolsUsed }`), `error` (`{ message }`). The manager sends keepalive comments while waiting for Ollama and resets status to Ready on completion or error. Ollama tool rounds use complete messages; reply chunks are delivered after synthesis, rather than claiming token-level model streaming.

The `done` event includes `routesUsed`. Hybrid requests emit one combined worker status and then Router status for direct composition. The answer preserves labeled worker replies, formatting and warnings, retaining evidence as metadata without another model call.

The router accepts delegation tool calls or a JSON `{ "route": "inventory|supplier|both|none" }` decision. Fences and surrounding commentary are tolerated. If a model supplies malformed JSON, free text, or no useful domain route, deterministic intent rules recover clear stock, supplier, wholesale-price, delivery, and catalog requests. A missing half of a clear store-versus-supplier request is restored. Unknown delegation tool names still fail closed; malformed arguments for a known tool use the validated original query. Store policy questions receive an explicit explanation when no policy source is registered, rather than being labeled off-topic or answered from invented policies.

Supplier intent also overrides a valid but incorrect model route: supplier/vendor/wholesale/lead-time/restock requests cannot run the inventory worker alone. Pure supplier requests select only that worker; explicit internal-and-supplier requests include both. The original supplier question is preserved so a named-title request cannot become a generic catalog-list subquery. Supplier policy requests go through that specialist and receive its data-limit response.

## Supplier catalogs and tools

The tracked JSON files in `suppliers/` provide fictional lab data. Each API exposes `GET /products` with `{ id, sku, name, stock, wholesalePrice, leadTimeDays }`. Both servers bind to loopback and reject writes with HTTP 405. Catalog paths resolve relative to the launcher file, independent of its working directory. To change fixture data, edit the JSON and restart the corresponding supplier process.

The default fixtures include 140 total units at Apex Supply and 175 at Vanguard Wholesale. GTA 6 has 40 versus 75 units (35-unit gap); Vanguard's quote is $50.00 with a one-day lead time versus Apex's $52.50 with three days. Rainbow Six ties on stock, quote, and delivery. Apex has Hogwarts Legacy out of stock; Vanguard has Call of Duty out of stock.

The supplier agent exposes:

- `get_supplier_product_stock(productName)`: both suppliers' product records, an explicit `available` flag for found products, and precomputed stock, price, and delivery leaders.
- `compare_supplier_stocks(productName?, metric?)`: one-game comparison when named; otherwise full supplier totals, zero-stock lists, average wholesale quotes, average lead times, overall leaders, and comparisons by SKU. `metric` is `stock` (default), `price`, or `lead_time`; the tool returns the selected metric's leader directly.
- `list_supplier_inventories(filterStatus?)`: complete catalogs or only `in_stock` / `out_of_stock` rows. Per-supplier `totalUnits`, `inStockCount`, `outOfStockCount`, and averages always describe the full catalog; filtered results also expose `matchedProductCount` and `summaryScope: "full_catalog"`.

Matching normalizes Unicode, spaces, punctuation, and case; `gta6` matches `GTA 6`, and `elden, ring!` matches `Elden Ring`. Exact names/SKUs take precedence over partial names. Ambiguous names require clarification. All numbers, filters, averages, totals, rankings, and gaps are computed in the supplier client before the model receives results. Averages use all catalog quotes, including out-of-stock quotes, and are rounded to two decimal places; empty catalogs have null averages. Default average quotes are $38.60 (Apex) and $36.90 (Vanguard), with average quoted lead times of 3.2 and 2.4 days. Per-product fastest delivery ranks only suppliers with positive stock; wholesale-price leaders can include an out-of-stock quote, and exact availability is shown alongside each quote. Ties are reported explicitly.

Supplier sources do not provide warehouse bins or live tracking numbers. Requests for those fields receive an explicit data-limit response; mixed requests retain their verified stock findings and include the limitation.

For clear named-title questions (including absent titles such as Minecraft), the supplier strategy requires a product lookup through the unchanged shared runner. Only results for that title enter the answer; unrelated model-selected catalog results are not shown. Missing titles and outages retain the deterministic short-circuit response.

Successful supplier replies use a language-only second pass to produce a warm introduction, topic heading, and optional follow-up about priorities such as cost, timing, and stock depth. The application inserts verified facts unchanged between those framing elements. Known product titles may be mentioned for context, including numbers within a title such as GTA 6. Counts, prices, lead times, supplier attribution, availability, and rankings remain in the verified fact block. Framing that adds unsupported details or action promises is rejected; invalid or non-JSON framing falls back to the verified facts. This gives the model room to vary tone and structure without allowing it to swap supplier values or invent trade-offs. No additional model pass is added to the shared runner.

Supplier requests run through `Promise.allSettled`. An offline, malformed, or oversized catalog is returned as `{ supplier, reachable: false, error }` alongside healthy data. A missing SKU is distinct from zero stock. Incomplete product comparisons suppress leader fields; an unavailable catalog suppresses the overall stock leader rather than being counted as zero. The supplier agent uses the existing runner's short-circuit hook for outages or missing matches, so it returns verified findings before another model pass. Repeated identical tool findings are rendered once. The launcher keeps the app running when a supplier exits. Restart that supplier using its standalone start command. User cancellation aborts the request rather than reporting an outage.

## Extending the foundation

- `createProductRepository` contains all ORM reads and DTO conversion; `createProductService` validates user-facing lookup inputs.
- `createInventoryClientService` isolates HTTP access; `createInventoryTools` supplies deterministic tool schemas and handlers.
- `createAgentRunnerService` owns the reusable bounded execution loop and optional `shortCircuit(executedToolResults)` hook, invoked after each round and before synthesis.
- `createInventoryAgentService` exposes `{ id, name, model, handleQuery }`. Prompts live separately with ROLE, TOOL_RULES, GROUNDING_RULES, and OUTPUT_FORMAT sections. Combined explicit low-stock/out-of-stock requests supply required tool calls to prevent small models omitting a status. Final inventory facts are formatted from verified tool results, so synthesis cannot invent counts or prices.
- Factories accept injected dependencies. Backend unit tests do not require PostgreSQL or Ollama. Frontend tests are intentionally excluded under `CONSTITUTION.md`.

Lab 3 registers `createFaqAgentService`, `createFaqDocumentService` and `createFaqTools` alongside the existing workers. `createRouterAgentService` maps delegation tool names to worker strategies in `agentRegistry`; routing schemas and health metadata come from that registry. The database backend, shared runner, guardrails, frontend, health endpoint and SSE controller remain unchanged. Named inventory requests now require a title lookup and omit unrelated model-selected catalog results. Named supplier replies use one factual sentence; catalog and comparison answers can retain compact lines.

See [Lab 3 PLAN.md](<Lab 3 PLAN.md>) for the brief, [TEST_PROMPTS.md](TEST_PROMPTS.md) for manual checks, and [LAB3_VERIFICATION.md](LAB3_VERIFICATION.md) for Lab 2 results. [VERIFICATION.md](VERIFICATION.md) preserves the earlier Lab 1 verification record.

After the plan update, `node --env-file=.env scripts/verify-lab2.js --updated` runs the targeted Elden Ring routing, supplier filter, and price-metric live checks. The script's non-chat checks also validate availability, averages, and price/delivery leaders against the local supplier APIs.

`node --env-file=.env scripts/verify-lab2.js --priority` checks the latest strict-routing/no-catalog regression for Minecraft, natural supplier framing for GTA 6, and the parallel hybrid status sequence.
