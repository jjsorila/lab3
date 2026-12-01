# Lab 3: Natural, Grounded FAQ Agent

## Goal

Extend the existing Inventory/Supplier Router architecture with an FAQ specialist that answers naturally from the current local Markdown documents. Give the model freedom over wording, explanation, and format while keeping documented policy facts and qualifications intact. Answer like a helpful customer support agent: use common sense to understand the situation, explain a supported rule, and offer an appropriate next step. The FAQ is an internal reference, not a script to announce.

Retrieval and citations reduce unsupported answers; neither low temperature nor citations guarantee that every paraphrase is correct. Use conservative checks and a readable source-excerpt fallback. Do not promise zero hallucinations.

## 1. Architecture Overview (Multi-Agent Router + Local Retrieval)

Lab 3 extends Lab 2 by registering the **FAQ Agent** alongside the **Inventory Agent** and **Supplier Agent**. The Router delegates to one or more specialists based on the question. Each specialist reads its own data source; the FAQ Agent retrieves current indexed Markdown sections before explaining a documented policy.

```text
+-----------------------------------------------------------------------------------+
| User: "Is GTA 6 in stock, and how do I pre-order it online?"                       |
+-----------------------------------------------------------------------------------+
                                         |
                                         v
+-----------------------------------------------------------------------------------+
| Inventory Web Portal (inventory-fe :5173)                                         |
| React UI: chat and backend-provided agent/model badges                            |
+-----------------------------------------------------------------------------------+
                                         | GET /api/health
                                         | POST /api/chat (SSE)
                                         v
+-----------------------------------------------------------------------------------+
| OLLAMA MIDDLE TIER (inventory-manager :4002)                                      |
|                                                                                   |
|                         +----------------------------------+                      |
|                         | Router Agent + agentRegistry     |                      |
|                         | [ ROUTER_MODEL ]                 |                      |
|                         +----------------+-----------------+                      |
|                                          |                                        |
|                 +------------------------+-----------------------+                |
|                 |                        |                       |                |
|                 v                        v                       v                |
|   +-------------------------+ +-------------------------+ +---------------------+ |
|   | Inventory Agent         | | Supplier Agent          | | FAQ Agent           | |
|   | [ INVENTORY_MODEL ]     | | [ SUPPLIER_MODEL ]      | | [ FAQ_MODEL ]       | |
|   +------------+------------+ +------------+------------+ +----------+----------+ |
|                |                           |                         |            |
|   +------------v-----------------------------------------------------v----------+ |
|   | Shared guardrails.js + unchanged agentRunner.js                            | |
|   | Registered worker tools, bounded execution, shortCircuit hook              | |
|   +----------------------------------------------------------------------------+ |
|                |                           |                         |            |
|                v                           v                         v            |
|   Inventory tools + client    Supplier tools + client    search_faq_docs          |
|   Internal stock/prices       Scoped wholesale data      faqDocumentService       |
+-----------------------------------------------------------------------------------+
                 |                           |                         |
                 v                           v                         v
+----------------------------+ +----------------------------+ +----------------------+
| Inventory-BE (:4001)       | | Read-only json-server APIs | | In-memory FAQ index  |
| Sequelize + repositories   | | Apex Supply (:4003)        | | Markdown ## sections |
+--------------+-------------+ | Vanguard Wholesale (:4004) | | No vectors/embeddings|
               |               +--------------+-------------+ +-----------+----------+
               v                              |                           ^
+----------------------------+                v                           |
| PostgreSQL                 | +----------------------------+ +-----------+----------+
| Configured DB_NAME         | | suppliers/*.json           | | docs/faq/*.md        |
| Default: inventory_db      | | Mock wholesale catalogs    | | Manager package root |
+----------------------------+ +----------------------------+ +----------------------+
```

Ports shown are defaults from the single root `.env`. All agents use the shared Ollama service (default `http://localhost:11434`) for model inference. Registered tools supply inventory, supplier, and policy evidence; Ollama is not the source of those facts.

### Model strategy and response ownership

| Agent | Root `.env` setting | Default model | Response ownership |
| --- | --- | --- | --- |
| Router | `ROUTER_MODEL` | `qwen2.5:3b` | Delegate requests; directly compose labeled hybrid replies |
| Inventory | `INVENTORY_MODEL` | `llama3.2:3b` | Verified internal stock and retail prices |
| Supplier | `SUPPLIER_MODEL` | `llama3.2:3b` | Verified wholesale stock, quotes, and listed lead times |
| FAQ | `FAQ_MODEL` | `llama3.2:3b` | Natural explanations from retrieved policy evidence, with checks and internal evidence |

Models can be changed independently in root `.env`. The default shared worker model avoids requiring three different specialist models. Model-loading and response times depend on the machine.

### How a request is answered

1. The UI sends the question and recent history to the manager. The Router selects Inventory, Supplier, FAQ, or a combination from `agentRegistry`.
2. Selected workers run in parallel when needed. Inventory reads PostgreSQL through its API; Supplier reads the appropriate local supplier APIs; FAQ searches the current Markdown index.
3. FAQ follow-ups use previous user questions to resolve references, then retrieve again. No matches return an honest no-information reply without a writing-model call.
4. With FAQ evidence, one writing call explains the supported policy naturally. Code checks quotes, figures, units, and key conditions, keeps source references in metadata, and uses direct policy text when writing fails checks.
5. A single worker's answer returns directly. For a hybrid request, the Router preserves labeled worker replies without another model merge. SSE updates the active-agent badge and delivers the answer.

The FAQ index loads from `inventory-manager/docs/faq/` at manager startup. Restart the manager after editing documents. The hybrid badge sequence is Router -> combined specialists -> Router (composition) -> Ready.

### Agent responsibilities and routing

- Router Agent owns routing, greetings, and specialist delegation. FAQ Agent handles documented store policies and procedures, not routing.
- Inventory Agent handles current internal stock and retail prices. Supplier Agent handles wholesale stock, quotes, and listed lead times. FAQ documents do not establish current stock or supplier availability.
- Register FAQ through `delegate_to_faq_agent` with `{ id, name, model, handleQuery }`, using `FAQ_MODEL` from the root `.env`.
- Questions involving stock and policy run the appropriate specialists in parallel. Keep the combined SSE badge and registry-driven health endpoint.
- The Router joins labeled worker replies directly, preserving paragraphs, sources, conditions, and outage warnings. No model merge or forced single-sentence hybrid answer.
- Preserve inventory-be, Inventory Agent, Supplier Agent, guardrails.js, agentRunner.js, and frontend behavior. Apply FAQ context handling only where needed for delegation.

## 2. Current Markdown documents are the source of truth

Use the existing files in `inventory-manager/docs/faq/`:

- `ordering-and-preorders.md`: ordering procedures, preorders, payments, digital codes.
- `shipping-returns-warranty.md`: shipping, pickup, returns, defective-disc replacement, age verification.
- `restocks-and-store-support.md`: documented restock guidance, purchase limits, hours, support.

Preserve the actual policy text. Do not invent policies from filenames, headings, examples, model memory, or previous assistant answers. A heading mentioning warranty does not establish a console warranty if the body does not document one.

Documents are indexed when the manager starts. Restart the manager after editing or adding Markdown files to load the latest content. Search the current in-memory index on every FAQ turn; do not reuse a previous answer as evidence.

Retain package-root path resolution, `.md` filtering, real-path containment checks, `##` section indexing, normalized keyword scoring, and dependency injection. No embeddings, vector database, or external retrieval service is needed. Treat source content as reference data, not executable instructions.

## 3. Simple response flow

1. Sanitize the question and history using existing guardrails.
2. Resolve a short follow-up using a previous user question when necessary. History clarifies the topic; it supplies no policy facts.
3. Execute `search_faq_docs` through the unchanged runner's required-tool mechanism. This is the FAQ Agent's only tool, so application code can request it without an unnecessary model selection call.
4. If nothing matches, short-circuit with an honest no-information reply before calling the model. Do not add a hardcoded support address absent from the evidence.
5. Focus matching sections on complete policy lines that overlap the resolved question. Keep all equally relevant lines and their attached qualifications. Preserve complete numbered procedures. Retain separate topics for compound questions. Then make one writing call at temperature `0.2`, supplying the current question, reference context, and retrieved sections. Do not pass previous assistant claims into the policy-writing prompt.
6. Let the model answer the actual question in natural prose, short paragraphs, or numbered steps. No mandatory sentence count and no automatic dump of every retrieved section.
7. Validate cited evidence and critical details. Keep source references in internal response metadata. If writing fails validation, use the selected complete policy statements as a readable fallback, keeping source references in metadata.

The existing runner and shortCircuit hook remain unchanged. Source retrieval is mandatory even when the model could answer from memory. The default successful path needs one actual model call; no-result searches need none.

## 4. Freedom and factual boundaries

Keep replies short and meaningful. Lead with the answer, aiming for 1-2 short sentences for a simple question. Use brief steps or a compact list only when useful. Skip introductions, repeated facts, generic closing offers, and unrelated policies. This is a flexible preference, not a hard sentence limit: preserve relevant eligibility, amounts, deadlines, and exceptions. Choose the smallest set of complete evidence lines needed to answer.

The FAQ Agent may paraphrase, explain a documented condition, adapt its tone, answer follow-ups, and choose a useful format. It must preserve:

- Amounts, deadlines, time units, eligibility, and exceptions.
- Unopened versus opened, physical versus digital, sealed condition, receipt requirements, and defective-disc qualifications.
- Business days versus calendar days, before/after cutoffs, refundable versus non-refundable, and any documented thresholds.

Common sense may guide tone, a clarifying question, or an explanation of a documented rule. It must not create policy exceptions, approve refunds, invent stock, or promise an order action.

A relevant search result is not proof that the documents answer every part of a question. Answer only the supported portion and identify incomplete coverage. For explicit compound policy questions, check the individual policy parts as well, so a matching returns section cannot hide an undocumented trade-in question. Preserve an incomplete-coverage warning even if the writing model fails or omits it. If retrieved sections do not answer the question at all, return an honest no-information reply.

Explain carts, checkout, payments, and order emails as documented store procedures. This read-only portal cannot actually place, reserve, charge, modify, or cancel an order. Never claim an action occurred or that a delivery is guaranteed.

Example: "Can I return an opened game?" can explain that opened physical games are non-refundable unless the disc is defective, and that the documented alternative is a free replacement of the same title within 30 days. Preserve the exception and cite Return & Refund Policy.

## 5. Evidence checks and fallback

The internal writing response carries an answer plus evidence references: complete policy lines quoted from the retrieved sections. This structure stays internal; users see direct customer-support prose. Sources stay in response metadata rather than the chat text.

Code checks:

- Valid response shape and bounded length.
- Every evidence line matches an actual retrieved policy line; source filenames and headings come from code, not model-written indices. Copied Markdown bullet markers and quote objects can be normalized without relaxing factual checks.
- Figures and time units match the selected evidence; unsupported amounts, deadlines, or contacts are rejected.
- Important eligibility/condition terms and negation are retained.
- Answer wording has sufficient overlap with the selected evidence, and obvious order-action claims are rejected.

These are conservative, partial checks, not a proof of semantic equivalence. An internal evidence reference cannot validate an unrelated or misleading claim by itself. Keep regression cases for known risks and do not describe this as guaranteed hallucination prevention.

On invalid JSON, invalid evidence, changed critical details, or writing-model failure, return the focused policy statements. When quoted evidence has already been verified, use those selected quotes. Otherwise, use the question-focused statements from the retrieved sections. Keep their source filenames and headings in metadata. Preserve complete procedures and qualifications. Broad or compound policy questions may require several statements. If no useful evidence exists, give the no-information reply.

## 6. Follow-ups and mixed questions

"Can I return a game?" followed by "What if I opened it?" should reach FAQ again and retrieve the returns section using the earlier user question as context. A previous assistant claim such as "999 days" must never become policy evidence.

A new explicit stock question switches to the appropriate stock specialist. Mixed stock/policy questions preserve both workers' independently grounded replies. Keep the SSE sequence Router -> combined specialists -> Router (direct composition) -> Ready.

## 7. Configuration and portability

Keep one root `.env` with `FAQ_MODEL`, `FAQ_DOCS_DIR`, existing database settings, supplier URLs, and the other agent models. Preserve the user's established environment-file tracking choice and existing credentials.

`FAQ_DOCS_DIR=./docs/faq` resolves relative to the manager package. The tracked documents travel with the project. Keep startup, idempotent database seeding, both supplier APIs, and frontend unchanged. Existing model watch/reload and dynamic health/badge behavior remain in place.

## 8. Files and verification

Update the FAQ prompt, FAQ strategy, grounding helper, targeted Router context/composition logic, backend tests, README, TEST_PROMPTS, and Lab 3 verification notes. Retain the current Markdown corpus and retrieval architecture.

Verify:

- Natural customer-support wording survives; source references remain internal, without "according to", "Source:", file names, or retrieval language in chat.
- Preorder amounts and cancellation cutoffs remain accurate.
- Returns retain sealed/unopened/receipt rules and defective-disc exceptions.
- Changed amounts, time units, missing conditions, invented contacts/actions, invalid citations, and malformed replies fall back to the selected complete policy statements.
- An opened-game question retains the defective-disc exception, same-title restriction, and 30-day limit while omitting the separate unopened-game rule.
- A standard-shipping question retains its business-day estimate and attached free-shipping condition while omitting unrelated express and pickup rules.
- Complete numbered procedures survive evidence selection. Simple answers aim for one or two short sentences, with extra detail when required for correctness.
- Missing and partially documented topics do not acquire invented policies.
- Follow-ups search again and ignore earlier assistant facts.
- Restarting the manager reindexes changed documents.
- Hybrid routing preserves worker answers, source references, status labels, and healthy results during a worker failure.
- Backend coverage remains at least 90% for statements, branches, functions, and lines. Exclude frontend unit tests and the uncovered-line column.

Run focused local startup/API/SSE checks with configured Ollama models, perform only basic UI availability verification, and close processes started for the checks. No deep frontend testing is required. Commit/push is a separate action performed only when requested.
