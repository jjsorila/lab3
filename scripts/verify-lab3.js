import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { FAQ_NOT_FOUND } from '../inventory-manager/src/services/faqAgent/faqAgentService.js';
import { createFaqDocumentService } from '../inventory-manager/src/services/faqDocumentService.js';

const manager = `http://127.0.0.1:${process.env.INVENTORY_MANAGER_PORT || 4002}`;
const health = await fetch(`${manager}/api/health`).then((response) => response.json());
assert.equal(health.status, 'ok');
assert.deepEqual(health.agents.map(({ id }) => id), ['router_agent', 'inventory_agent', 'supplier_agent', 'faq_agent']);
assert.equal(health.agents.find(({ id }) => id === 'faq_agent').model, process.env.FAQ_MODEL);
const faq = createFaqDocumentService();
assert.equal(faq.searchFaqDocs('preorder GTA 6').matches[0].heading, faq.searchFaqDocs('pre-ordering GTA 6').matches[0].heading);
assert.equal(faq.searchFaqDocs('refunds').found, true);
assert.equal(faq.searchFaqDocs('What is your policy on trading in used consoles?').found, false);
for (let index = 0; index < 100; index++) faq.searchFaqDocs('preorder GTA 6');
const start = performance.now();
for (let index = 0; index < 1000; index++) faq.searchFaqDocs('preorder GTA 6');
const mean = (performance.now() - start) / 1000;
assert.ok(mean < 1);
for (const port of [process.env.INVENTORY_BE_PORT || 4001, process.env.SUPPLIER_APEX_PORT || 4003, process.env.SUPPLIER_VANGUARD_PORT || 4004, process.env.INVENTORY_FE_PORT || 5173]) {
  const endpoint = port == (process.env.INVENTORY_BE_PORT || 4001) ? '/api/products' : [String(process.env.SUPPLIER_APEX_PORT || 4003), String(process.env.SUPPLIER_VANGUARD_PORT || 4004)].includes(String(port)) ? '/products' : '/';
  assert.ok((await fetch(`http://127.0.0.1:${port}${endpoint}`)).ok);
}
console.log(`PASS: five services, four-agent health, FAQ normalization, unsupported policy, ${mean.toFixed(3)} ms mean retrieval.`);

if (process.argv.includes('--chat') || process.argv.includes('--natural')) {
  const cases = process.argv.includes('--natural') ? [
    { query: 'Can I return an opened game?', roles: ['faq'], check: (reply) => { assert.match(reply, /non-refundable|not refundable|aren.t refundable/i); assert.match(reply, /defective/); assert.match(reply, /30 days/); assert.doesNotMatch(reply, /according to|Source:|\.md\b/i); } },
    { query: 'What if I opened it?', history: [{ role: 'user', content: 'Can I return a game?' }, { role: 'assistant', content: 'You have 999 days.' }], roles: ['faq'], check: (reply) => { assert.match(reply, /defective/); assert.match(reply, /30 days/); assert.doesNotMatch(reply, /999/); assert.doesNotMatch(reply, /according to|Source:|\.md\b/i); } },
    { query: 'Can I return a game and trade in a used console?', roles: ['faq'], check: (reply) => { assert.match(reply, /14 days/); assert.match(reply, /receipt/); assert.match(reply, /not (?:answer|specif|document)|not have|couldn.t find|not covered|no information|can.t confirm/i); } },
    { query: 'Is GTA 6 in stock, and how do I pre-order it online?', roles: ['inventory', 'faq'], check: (reply) => { assert.match(reply, /Inventory Agent:/); assert.match(reply, /FAQ Agent:/); assert.doesNotMatch(reply, /according to|Source:|\.md\b/i); assert.match(reply, /\$10/); } },
    { query: 'What is your policy on trading in used consoles?', roles: ['faq'], check: (reply) => assert.equal(reply, FAQ_NOT_FOUND) }
  ] : [
    { query: 'How do I preorder GTA 6 online?', roles: ['faq'], check: (reply) => assert.match(reply, /\$10 refundable deposit/) },
    { query: 'which supplier has minecraft stock?', roles: ['supplier'], check: (reply) => { assert.match(reply, /minecraft/i); assert.match(reply, /not (?:in|found)|missing/i); assert.doesNotMatch(reply, /Elden Ring|Hogwarts Legacy/); } },
    { query: 'Is GTA 6 in stock, and how do I pre-order it online?', roles: ['inventory', 'faq'], check: (reply) => { assert.match(reply, /GTA 6/); assert.match(reply, /\d+ units/); assert.match(reply, /\$10 refundable deposit/); } },
    { query: 'What is your policy on trading in used consoles?', roles: ['faq'], check: (reply) => assert.equal(reply, FAQ_NOT_FOUND) }
  ];
  for (const { query, roles, check, history = [] } of cases) {
    const response = await fetch(`${manager}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query, history }), signal: AbortSignal.timeout(360000) });
    assert.ok(response.ok);
    const body = await response.text();
    const events = body.split(/\r?\n\r?\n/).map((block) => {
      const event = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      return event && data ? { event, data: JSON.parse(data) } : null;
    }).filter(Boolean);
    assert.equal(events.some(({ event }) => event === 'error'), false, body);
    const done = events.find(({ event }) => event === 'done')?.data;
    assert.ok(done, body);
    assert.deepEqual(done.routesUsed, roles.map((role) => `delegate_to_${role}_agent`));
    check(done.reply);
    if (roles.includes('faq') && done.reply !== FAQ_NOT_FOUND) assert.ok(done.sources?.length, 'FAQ evidence should be retained as metadata');
    const statuses = events.filter(({ event }) => event === 'status').map(({ data }) => data.label);
    if (roles.length > 1) assert.ok(statuses.some((label) => label.includes('Inventory Agent + FAQ Agent')));
    assert.ok(statuses.includes('Ready'));
    console.log(JSON.stringify({ result: 'PASS', query, statuses, reply: done.reply }));
  }
}
