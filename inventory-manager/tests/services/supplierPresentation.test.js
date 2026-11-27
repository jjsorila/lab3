import { it, expect, vi } from 'vitest';
import { requestedSupplierProduct, scopeSupplierResults } from '../../src/services/supplierAgent/queryScope.js';
import { renderSupplierPhrasing } from '../../src/services/supplierAgent/phrasing.js';
import { createSupplierAgentService } from '../../src/services/supplierAgent/supplierAgentService.js';
import { createSupplierTools } from '../../src/tools/supplierTools.js';
import { createOllamaService } from '../../src/services/ollamaService.js';
const found = { productName: 'Game', complete: true, found: true, comparisonComplete: true, stockLeader: 'North', stockGap: 0, priceLeader: 'North', fastestDelivery: 'North', suppliers: [{ supplier: 'North Supply', reachable: true, found: true, name: 'Game', stock: 5, wholesalePrice: 10, leadTimeDays: 2 }] };
const framing = { intro: 'Let’s weigh your options.', heading: 'Cost and timing', followUp: 'Which priority matters most to you?' };
it('identifies named-title questions without turning catalog requests into product names', () => {
  expect(requestedSupplierProduct('which supplier has minecraft stock?')).toBe('minecraft');
  for (const query of ['Show offers for Minecraft.', 'Compare Minecraft stock across suppliers', 'Minecraft stock?', 'Check "Minecraft" please']) expect(requestedSupplierProduct(query)).toBe('Minecraft');
  expect(requestedSupplierProduct('Which supplier has more GTA 6 stock?')).toBe('GTA 6');
  expect(requestedSupplierProduct('We are low on GTA 6—check our stock and which supplier can restock it fastest.')).toBe('GTA 6');
  for (const query of ['List all supplier games', 'Which supplier has more total stock?', 'Compare suppliers', 'Compare GTA 6 and Elden Ring stock', 'no title', `Show offers for ${'x'.repeat(201)}`]) expect(requestedSupplierProduct(query)).toBeNull();
});
it('scopes facts to the requested title and prefers a comparison over duplicate lookups', () => {
  const lookup = { name: 'get_supplier_product_stock', result: found };
  const compare = { name: 'compare_supplier_stocks', result: found };
  const catalog = { name: 'list_supplier_inventories', result: {} };
  expect(scopeSupplierResults([catalog, lookup], 'game')).toEqual([lookup]);
  expect(scopeSupplierResults([lookup, compare], 'Game')).toEqual([compare]);
  expect(scopeSupplierResults([catalog], 'Minecraft')).toEqual([]);
  expect(scopeSupplierResults([catalog, lookup], null, 'a specific title')).toEqual([lookup]);
  expect(scopeSupplierResults([catalog, lookup], null, 'list all games')).toEqual([catalog, lookup]);
});
it('uses generated language around immutable facts and rejects unsupported factual framing', () => {
  const facts = 'Game: North Supply has 5 units at $10.00.';
  expect(renderSupplierPhrasing(JSON.stringify(framing), facts, ['North Supply', 'Game'])).toBe(`${framing.intro}\n\n**Cost and timing**\n\n${facts}\n\n${framing.followUp}`);
  expect(renderSupplierPhrasing('```json\n{"intro":"Here’s a quick look."}\n```', facts)).toBe(`Here’s a quick look.\n\n${facts}`);
  const contextual = JSON.stringify({ intro: 'When it comes to GTA 6 stock, who leads the way?', heading: 'GTA 6 Stock Leaders', followUp: 'Are you prioritizing the lowest price or the fastest delivery?' });
  expect(renderSupplierPhrasing(contextual, facts, ['GTA 6'], ['GTA 6'])).toContain('When it comes to GTA 6 stock');
  expect(renderSupplierPhrasing('{"intro":"GTA 6 has 999 units"}', facts, ['GTA 6'], ['GTA 6'])).toBe(facts);
  for (const value of [undefined, 'plain facts 999', '{}', '{"intro":2}', '{"intro":""}', '{"intro":"Both sources are available"}', '{"intro":"North is best"}', '{"intro":"$999"}', '{"intro":"Here","followUp":"Order placed"}', '{"intro":"Here","followUp":"Let me know."}', '[]', 'null', JSON.stringify({ intro: 'x'.repeat(251) }), JSON.stringify({ intro: 'a\nb' }), '{"intro":"North Supply"}']) expect(renderSupplierPhrasing(value, facts, ['North Supply'])).toBe(facts);
});
it('samples only the supplier at a light temperature and runs a language-only second pass', async () => {
  const ollamaService = { chat: vi.fn().mockResolvedValueOnce({ tool_calls: [{ function: { name: 'get_supplier_product_stock', arguments: { productName: 'Game' } } }] }).mockResolvedValueOnce({ content: JSON.stringify(framing) }) };
  const tools = createSupplierTools({ supplierClient: { getSupplierProductStock: vi.fn().mockResolvedValue(found) } });
  const agent = createSupplierAgentService({ model: 'worker', ollamaService, tools, supplierNames: ['North Supply'] });
  const reply = await agent.handleQuery('Which supplier has Game stock?');
  expect(reply.reply).toContain('North Supply has 5 units of Game'); expect(reply.reply).not.toContain('Let’s weigh your options.');
  expect(ollamaService.chat.mock.calls.every(([options]) => options.temperature === 0.05)).toBe(true);
  expect(ollamaService.chat.mock.lastCall[0].tools).toBeUndefined();
  expect(JSON.parse(ollamaService.chat.mock.lastCall[0].messages[1].content).verifiedFacts).toContain('Game:');
});
it('forces the requested title lookup and prevents a model-selected catalog from replacing a missing game', async () => {
  const missing = { productName: 'Minecraft', found: false, complete: true, comparisonComplete: false, message: 'Minecraft was not found.', suppliers: [{ supplier: 'North Supply', reachable: true, found: false, message: 'Minecraft is not in this supplier catalog.' }] };
  const supplierClient = { listSupplierInventories: vi.fn().mockResolvedValue({ complete: true, suppliers: [] }), getSupplierProductStock: vi.fn().mockResolvedValue(missing) };
  const ollamaService = { chat: vi.fn().mockResolvedValue({ tool_calls: [{ function: { name: 'list_supplier_inventories', arguments: {} } }] }) };
  const agent = createSupplierAgentService({ model: 'worker', ollamaService, tools: createSupplierTools({ supplierClient }) });
  const result = await agent.handleQuery('Which supplier has Minecraft stock?');
  expect(supplierClient.getSupplierProductStock).toHaveBeenCalledWith('Minecraft', undefined);
  expect(result).toMatchObject({ shortCircuited: true, reply: expect.stringContaining('Minecraft was not found') });
  expect(result.reply).not.toContain('catalog totals'); expect(ollamaService.chat).toHaveBeenCalledTimes(1);
});
it('supports configurable light temperature, rejects invalid sampling, and passes it to Ollama HTTP', async () => {
  const agentRunner = { run: vi.fn().mockResolvedValue({ reply: 'safe fallback' }) };
  await expect(createSupplierAgentService({ model: 'worker', agentRunner, tools: {}, env: { SUPPLIER_TEMPERATURE: '0.9' } }).handleQuery('stock')).rejects.toThrow('SUPPLIER_TEMPERATURE');
  await expect(createSupplierAgentService({ model: 'worker', agentRunner, tools: {}, env: { SUPPLIER_TEMPERATURE: 'invalid' } }).handleQuery('stock')).rejects.toThrow('SUPPLIER_TEMPERATURE');
  const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ message: {} }) });
  await createOllamaService({ fetchImpl, env: {} }).chat({ messages: [], temperature: 0.3 });
  expect(JSON.parse(fetchImpl.mock.lastCall[1].body).options.temperature).toBe(0.3);
});
