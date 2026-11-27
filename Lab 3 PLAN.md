# Inventory, Supplier & FAQ Portal (Retrieval / RAG Pattern) — Lab 3 Implementation Plan

> **Governance:** Strictly adheres to `CONSTITUTION.md` (Single root `.env`, Git portability across machines, Sequelize ORM, fast indexed DB lookups, `json-server` mock suppliers, Registry/Strategy patterns, deterministic grounded answers with single-sentence prose used whenever needed, strict supplier routing & no unrequested catalog dumps, non-vectorized in-memory FAQ retrieval, dynamic SSE status, and backend-only Vitest coverage).

## 1. Architecture Overview (Extending Lab 2 -> Lab 3)

Lab 3 extends the Lab 2 Multi-Agent Router architecture by registering a third specialist—the **FAQ Agent (SLM)**—into `routerAgentService.js`'s `agentRegistry`. It answers store policy, pre-order, shipping, and return questions using **local Markdown documents (`docs/faq/*.md`) indexed in memory** while preserving the exact **Inventory Agent** (backed by PostgreSQL + Sequelize ORM with indexes and idempotent startup seeding), **Supplier Agent** (`json-server` mock suppliers), and `agentRunner.js` from Labs 1 and 2 with **zero rewrites**.

```text
+-----------------------------------------------------------------------+
|  User                                                                 |
|  "Is GTA 6 in stock, and how do I pre-order it online?"               |
+-----------------------------------------------------------------------+
                                   |
                                   v
+-----------------------------------------------------------------------+
|  Inventory Web Portal (inventory-fe :5173)                            |
|  - Zero UI badge rewrites (automatically displays FAQ Agent - Model   |
|    or combined parallel labels like "Inventory Agent + FAQ Agent")    |
+-----------------------------------------------------------------------+
                                   | GET /api/health & POST /api/chat (SSE)
                                   v
+-----------------------------------------------------------------------+
|  OLLAMA MIDDLE TIER (inventory-manager :4002)                         |
|  (node --watch --watch-path=. --watch-path=../.env                    |
|        --env-file=../.env src/server.js)                              |
|                                                                       |
|                   +-------------------------------+                   |
|                   |  Router Agent (Orchestrator)  |                   |
|                   |  [ process.env.ROUTER_MODEL ] |                   |
|                   +---------------+---------------+                   |
|                                   |                                   |
|            +----------------------+----------------------+            |
|            |                      |                      |            |
|            v                      v                      v            |
|  +-------------------+  +-------------------+  +-------------------+  |
|  | Inventory Agent   |  | Supplier Agent    |  | FAQ Agent (SLM)   |  |
|  | [INVENTORY_MODEL] |  | [SUPPLIER_MODEL]  |  |   [FAQ_MODEL]     |  |
|  +---------+---------+  +---------+---------+  +---------+---------+  |
|            |                      |                      |            |
|            +----------------------+----------------------+            |
|                                   |                                   |
|                                   v                                   |
|                   +-------------------------------+                   |
|                   | agentRunner.js + guardrails.js|                   |
|                   | (with shortCircuit hook)      |                   |
|                   +---------------+---------------+                   |
+------------|----------------------|----------------------|------------+
             |                      |                      |
             v                      v                      v
  +--------------------+  +--------------------+  +--------------------+
  | Inventory-BE (:4001|  | Supplier APIs      |  | faqDocumentService |
  |   Sequelize ORM    |  | json-server        |  | (In-Memory Index)  |
  +---------+----------+  | (:4003 / :4004)    |  +---------+----------+
            |             +--------------------+            |
            v                                               v
  +--------------------+                          +--------------------+
  |     PostgreSQL     |                          | Local Docs Folder  |
  |   (inventory_db)   |                          |   docs/faq/*.md    |
  +--------------------+                          +--------------------+
```

### Performance & Model Strategy (Independent Swapping via Root `.env`)

| Agent Role | Root `.env` Variable | Recommended Default | Approx. Size | Why This Default (Swappable Anytime) |
| :--- | :--- | :--- | :--- | :--- |
| **Router Agent (Orchestrator)** | `ROUTER_MODEL` | `qwen2.5:3b` *(or `qwen3:1.7b` with `think: false`)* | ~1.4–1.9 GB | Fast 3-way intent routing (`inventory`, `supplier`, `faq`) and hybrid synthesis. |
| **Inventory Agent (SLM)** | `INVENTORY_MODEL` | `llama3.2:3b` | ~2.0 GB | Reused unchanged from Lab 1 (Sequelize ORM + PostgreSQL + indexes + idempotent startup seed). |
| **Supplier Agent (SLM)** | `SUPPLIER_MODEL` | `llama3.2:3b` | ~2.0 GB | Reused unchanged from Lab 2 (`Apex Supply` & `Vanguard Wholesale` via `json-server`). |
| **FAQ Agent (SLM)** | `FAQ_MODEL` | `llama3.2:3b` | ~2.0 GB | **Shares `llama3.2:3b` by default** so all three specialist workers reuse the exact same hot model in RAM ($0\text{ ms}$ model swap). Can be pointed to any tool-capable Ollama model in root `.env` at any time. |

---

## 2. FAQ Niche & Local Markdown Knowledge Base (`inventory-manager/docs/faq/`)

The FAQ knowledge base covers customer-facing store policies and procedures for the **Video Game Retail & Inventory Portal**. Documents are organized into 3 clean Markdown files split by `##` headings so `faqDocumentService.js` can retrieve exact sections in $< 1\text{ ms}$. Because these files are tracked in Git alongside the codebase, cloning onto another laptop includes the full FAQ corpus automatically.

### File 1: `inventory-manager/docs/faq/ordering-and-preorders.md`

```markdown
# Ordering & Pre-Orders

## How to Order Online
1. Search for your game title in the Inventory Web Portal and verify it is in stock.
2. Add the desired edition (Standard or Deluxe) to your cart and proceed to checkout.
3. Sign in with your store account, choose Home Delivery or In-Store Pickup, and complete payment.
4. You will receive an order confirmation email with your tracking or pickup code within 15 minutes.

## Pre-Ordering Upcoming Releases (e.g., GTA 6)
- Pre-orders are open for confirmed upcoming titles such as GTA 6.
- A $10 refundable deposit reserves a physical copy for release-day pickup, or pay in full for launch-day shipping.
- Pre-orders can be canceled or modified anytime up to 48 hours before the official release date.

## Payment Methods & Digital Codes
- We accept major credit/debit cards, GCash, Maya, and store gift cards.
- Digital activation keys are delivered immediately to your account email once payment clears and cannot be refunded once revealed.
```

### File 2: `inventory-manager/docs/faq/shipping-returns-warranty.md`

```markdown
# Shipping, Returns & Warranty

## Shipping Timelines & Pickup
- Standard Shipping takes 2–4 business days (free on orders over $50).
- Express Next-Day Delivery is available for orders placed before 2:00 PM.
- Same-Day In-Store Pickup is ready within 2 hours of order confirmation; bring a valid government ID.

## Return & Refund Policy
- Unopened, factory-sealed physical games may be returned within 14 days of purchase with a receipt for a full refund.
- Opened physical games are non-refundable unless the disc is defective, in which case we provide a free replacement of the same title within 30 days.

## Age Verification
- Mature-rated (M / 18+) titles require valid government-issued photo ID verification at delivery or store pickup.
```

### File 3: `inventory-manager/docs/faq/restocks-and-store-support.md`

```markdown
# Restocks & Store Support

## Out-of-Stock Items & Restock Lead Times
- When a title shows 0 units in stock, restock timelines depend on our wholesale partners (Apex Supply and Vanguard Wholesale), typically taking 2 to 5 business days.
- High-demand launch titles are limited to 2 copies per customer household during the first week of release.

## Store Hours & Customer Support
- Physical store and pickup desk hours: Monday–Sunday, 10:00 AM to 9:00 PM.
- For order issues, damaged deliveries, or bulk inquiries, contact support@gamevaultportal.local or call (02) 8555-0199.
```

---

## 3. Non-Vectorized In-Memory Retrieval & Seamless Registry Integration

* **Pure In-Memory Retrieval (No Vectorization):**
  * **Strictly Prohibited:** Do **not** add vector databases (Chroma, Qdrant, pgvector, etc.) or embedding models (`nomic-embed-text`).
  * **Package-Root Path Resolution (CWD-Safe):** `faqDocumentService.js` resolves relative `FAQ_DOCS_DIR` values (like `./docs/faq`) against `inventory-manager`'s package root using `import.meta.dirname` / `fileURLToPath(import.meta.url)` (rather than `process.cwd()`), ensuring root npm scripts, Git clones on any path, and Vitest runners always find `inventory-manager/docs/faq`.
  * **Tokenizer Normalization (Short-Circuit Safety):** Before indexing and querying, `faqDocumentService.js` lowercases text, strips hyphens and punctuation (so `"pre-order"` and `"preorder"` produce matching tokens), filters stop words, and applies lightweight plural/suffix normalization (`"refunds"` $\rightarrow$ `"refund"`, `"returns"` $\rightarrow$ `"return"`, `"orders"` $\rightarrow$ `"order"`, `"pre-ordering"` $\rightarrow$ `"preorder"`). This prevents minor phrasing differences from causing false-negative short-circuits.
  * Exposes `searchFaqDocs(query, topK = 3)` returning the top-scoring `##` sections above a minimum relevance threshold in $< 1\text{ ms}$.
* **FAQ Tool (`src/tools/faqTools.js`):**
  * **`search_faq_docs(query)`** — Searches the in-memory FAQ index and returns `{ found, matches: [{ source, heading, content, score }] }`.
* **Automatic SSE Status & `/api/health` Scaling:**
  * Because Lab 2's `routerAgentService.js` and `GET /api/health` dynamically iterate over `agentRegistry`, registering `delegate_to_faq_agent: faqAgent` (with `id: 'faq_agent'`, `name: 'FAQ Agent'`, `model: process.env.FAQ_MODEL`) makes `"FAQ Agent - {FAQ_MODEL}"` appear in `/api/health` and the live `inventory-fe` status badge with **zero changes to `inventory-fe`, `managerController.js`, or `app.js` health logic**.
  * On hybrid queries (e.g., *"Is GTA 6 in stock, and how do I pre-order it online?"*), `routerAgentService.js` automatically emits the combined parallel label (`"Inventory Agent + FAQ Agent - llama3.2:3b"`) while both workers run concurrently via `Promise.all`, then synthesizes a unified response.

---

## 4. Rules & Guardrails (Zero Policy Hallucination, Strict Routing & Single-Sentence Format)

### Prompt Rules
* **FAQ Agent (`faqAgent/prompt.js` — Deterministic & Single-Sentence):**
  * Must always call `search_faq_docs` before answering any policy, ordering, shipping, return, or support question.
  * Keep responses deterministic and factual with low creative drift (`temperature: 0.05`); answer **strictly** from the retrieved Markdown section text without inventing return windows, discounts, fees, or support hours.
  * Reply as a normal, single complete sentence in plain prose whenever needed, using bullets, numbered lists, or compact lines only when explicitly needed.
* **Router Agent (`routerAgent/prompt.js` — Updated for 3-Way Routing):**
  * **Strict Supplier-Intent Priority:** Any query containing words like `supplier`, `suppliers`, `wholesale`, `vendor`, `lead time`, or `restock` must route to `delegate_to_supplier_agent` (or combine with `delegate_to_inventory_agent` when internal store stock is also asked)—**never** `delegate_to_inventory_agent` alone.
  * Add `delegate_to_faq_agent` routing rules for ordering, pre-orders, shipping, pickup, returns, warranty, age verification, restock policies, and store hours.
  * Route hybrid policy + stock questions to both the relevant stock/supplier agent and `delegate_to_faq_agent`, and format synthesized replies as a normal, single complete sentence in plain prose whenever needed, using bullets, numbered lists, or compact lines only when explicitly needed.
* **Stock & Supplier Agents (`inventoryAgent/prompt.js` & `supplierAgent/prompt.js` — No Unrequested Catalog Dump & Single-Sentence Format):**
  * When a user asks about a specific title (e.g., *Minecraft*), explicitly state whether that exact title was found or not found—never silently dump a list of other games as a substitute answer.
  * Keep responses deterministic and factual (`temperature: 0.05`) and reply as a normal, single complete sentence in plain prose whenever needed, using bullets, numbered lists, or compact lines only when explicitly needed.

### Code-Level Guardrails (`faqDocumentService.js` + `faqAgentService.js` + `routerAgentService.js`)
* **Deterministic Grounding Short-Circuit (Reusing `agentRunner.js` Unchanged):** `faqAgentService.js` passes the optional `shortCircuit(toolResults)` hook established in Lab 1 into `agentRunner.js`. If `search_faq_docs` returns `{ found: false }` (0 matching sections above threshold), `agentRunner.js` **short-circuits before Pass 2** and returns a single-sentence grounded fallback:
  > *"I do not have information on that in our store FAQ documents, so please contact support@gamevaultportal.local for assistance."*
* **Strict Supplier Fallback in Router:** Deterministic fallback routing in `routerAgentService.js` continues prioritizing `supplier` for supplier/wholesale/vendor/lead-time/restock queries (or `both` when internal/store stock is also requested) rather than routing supplier queries to `inventory` alone or falsely refusing valid domain queries.
* **Path Traversal Protection:** `faqDocumentService.js` resolves `FAQ_DOCS_DIR` relative to `inventory-manager`'s package root, validates resolved file paths stay inside that base directory, and strictly filters for `.md` files only.
* **Shared Guardrails Reused:** Input sanitization, `MAX_HISTORY_MESSAGES = 8` (`guardrails.js`), and `MAX_TOOL_ROUNDS = 2` (`agentRunner.js`) remain enforced automatically.

---

## 5. Updated Directory Structure (Lab 2 -> Lab 3)

Items are tagged `[REUSED]` (from Labs 1–2), `[UPDATED]`, or `[NEW]`:

```text
inventory-tool-use/
├── .env                                  # [UPDATED] Single root .env (gitignored; adds FAQ_MODEL, FAQ_DOCS_DIR)
├── .env.example                          # [UPDATED] Template with Lab 3 FAQ variables
├── CONSTITUTION.md                       # [REUSED] Project-wide engineering rulebook
├── package.json                          # [REUSED] 5-process concurrently start
├── scripts/
│   ├── coverage.js                       # [REUSED] Overall coverage table (no Uncovered Line #s)
│   └── coverage-all.js                   # [REUSED] Backend-only coverage aggregator
├── suppliers/                            # [REUSED] Apex Supply (:4003) & Vanguard Wholesale (:4004) via json-server
├── inventory-be/                         # [REUSED] Sequelize ORM + PostgreSQL (:4001) with indexes & idempotent startup seed
├── inventory-manager/                    # [UPDATED] 3-Agent Router + Local FAQ RAG (:4002)
│   ├── docs/
│   │   └── faq/                          # [NEW] Local Markdown FAQ knowledge base
│   │       ├── ordering-and-preorders.md
│   │       ├── shipping-returns-warranty.md
│   │       └── restocks-and-store-support.md
│   ├── src/
│   │   ├── tools/
│   │   │   ├── routerTools.js            # [UPDATED] Adds delegate_to_faq_agent
│   │   │   ├── inventoryTools.js         # [REUSED]
│   │   │   ├── supplierTools.js          # [REUSED]
│   │   │   └── faqTools.js               # [NEW] search_faq_docs tool definition
│   │   ├── services/
│   │   │   ├── guardrails.js             # [REUSED]
│   │   │   ├── ollamaService.js          # [REUSED] Supports per-call modelOverride & think: false
│   │   │   ├── agentRunner.js            # [REUSED] Unchanged! Short-circuit hook built in Lab 1
│   │   │   ├── inventoryClientService.js # [REUSED]
│   │   │   ├── supplierClientService.js  # [REUSED]
│   │   │   ├── faqDocumentService.js     # [NEW] Package-root Markdown loader + normalized tokenizer/scorer
│   │   │   ├── routerAgent/
│   │   │   │   ├── routerAgentService.js # [UPDATED] Registers delegate_to_faq_agent in agentRegistry
│   │   │   │   └── prompt.js             # [UPDATED] Adds FAQ routing & hybrid synthesis rules
│   │   │   ├── inventoryAgent/           # [REUSED]
│   │   │   ├── supplierAgent/            # [REUSED]
│   │   │   └── faqAgent/                 # [NEW]
│   │   │       ├── faqAgentService.js    # [NEW] FAQ strategy passing shortCircuit hook to agentRunner
│   │   │       └── prompt.js             # [NEW] Deterministic 1-sentence grounded FAQ prompt builder
│   │   ├── controllers/
│   │   │   └── managerController.js      # [REUSED] SSE status stream works automatically
│   │   ├── routes/
│   │   │   └── managerRoutes.js          # [REUSED]
│   │   └── app.js                        # [UPDATED] Wires faqDocumentService + faqAgent into agentRegistry
│   └── tests/
│       └── services/
│           ├── guardrails.test.js             # [REUSED]
│           ├── ollamaService.test.js          # [REUSED]
│           ├── agentRunner.test.js            # [REUSED]
│           ├── inventoryClientService.test.js # [REUSED]
│           ├── inventoryAgentService.test.js  # [REUSED]
│           ├── supplierClientService.test.js  # [REUSED]
│           ├── supplierAgentService.test.js   # [REUSED]
│           ├── faqDocumentService.test.js     # [NEW] Covers parsing, hyphen/plural normalization, cwd-safe paths & safety
│           ├── faqAgentService.test.js        # [NEW] Covers grounded retrieval & shortCircuit hook on 0 matches
│           └── routerAgentService.test.js     # [UPDATED] Covers 3-way routing & combined parallel SSE badge on hybrid queries
└── inventory-fe/                         # [REUSED] Dynamic badge shows FAQ Agent automatically; optionally adds FAQ quick chips (No UI tests)
```

---

## 6. Step-by-Step Implementation & Testing Plan

### Phase 1: Local FAQ Knowledge Base & In-Memory Retriever
1. Create `inventory-manager/docs/faq/` and add `ordering-and-preorders.md`, `shipping-returns-warranty.md`, and `restocks-and-store-support.md`.
2. Build `faqDocumentService.js` using Factory DI (`createFaqDocumentService({ docsDir, fsModule })`) with package-root path resolution (`import.meta.dirname`) and hyphen/plural keyword normalization so `"preorder"` matches `"pre-order"` and `"refunds"` matches `"refund"`.

### Phase 2: `faqAgent/` & 3-Way Router Registration
1. Create `faqTools.js`, `faqAgent/prompt.js`, and `faqAgentService.js` implementing `{ id: 'faq_agent', name: 'FAQ Agent', model, handleQuery }` with deterministic temperature and passing the `shortCircuit(toolResults)` hook to `agentRunner.js`.
2. Add `delegate_to_faq_agent` to `routerTools.js`, update `routerAgent/prompt.js`, and register `delegate_to_faq_agent: faqAgent` inside `agentRegistry` in `app.js`.

### Phase 3: Backend Service Coverage, Git Transfer & Manual UI Verification
1. **Testing Scope (Backend Services Only):** Run `npm run test:coverage` across `inventory-be` and `inventory-manager` services only—**`inventory-fe` is excluded** from automated unit testing and coverage. Confirm $\ge 90\%$ overall coverage without the `Uncovered Line #s` column.
2. **Git Transfer Check:** Push Lab 3 from personal laptop to GitHub; on work laptop, pull latest changes, sync `./.env` from `.env.example`, and run `npm start` to verify automatic idempotent DB seeding, `json-server` mock suppliers, and FAQ Markdown indexing all work out of the box.
3. **Manual UI Verification (`http://localhost:5173`):**
   * *"How do I preorder GTA 6 online?"* -> tests hyphen normalization (`"preorder"` $\leftrightarrow$ `"pre-order"`), transitions `Ready` -> `Router Agent - {ROUTER_MODEL}` -> `FAQ Agent - {FAQ_MODEL}` -> `Ready`, and returns a grounded single-sentence response whenever needed (using bullets or compact lines only when explicitly needed).
   * *"which supplier has minecraft stock?"* -> routes to `Supplier Agent` (never `Inventory Agent` alone with an unrequested in-stock dump) and explicitly states in one sentence whether Minecraft is available or not found in supplier stock.
   * *"Is GTA 6 in stock, and how do I pre-order it online?"* -> triggers **Inventory Agent** (PostgreSQL/Sequelize) + **FAQ Agent** (Markdown docs) in parallel with combined SSE badge `"Inventory Agent + FAQ Agent - llama3.2:3b"` and returns a single-sentence unified response whenever needed.
   * *"What is your policy on trading in used consoles?"* -> `search_faq_docs` returns 0 matches; `shortCircuit` returns the single-sentence grounded fallback before Pass 2 without hallucinating a trade-in policy.
   * Change `FAQ_MODEL` in root `./.env` and save -> confirm `--watch-path=../.env` reloads `inventory-manager` and updates `/api/health` + the `inventory-fe` badge immediately.