import { it, expect, vi } from 'vitest';
import { createInventoryAgentService } from '../../src/services/inventoryAgent/inventoryAgentService.js';
import { createAgentRunnerService } from '../../src/services/agentRunner.js';
it('provides a strategy with live config, sanitized history and dynamic status', async () => {
  const agentRunner = { run: vi.fn().mockResolvedValue({ reply: 'ok' }) };
  const env = { INVENTORY_MODEL: 'model-one' }; const tools = {};
  const agent = createInventoryAgentService({ agentRunner, tools, env });
  expect(agent.id).toBe('inventory_agent'); expect(agent.name).toBe('Inventory Agent'); expect(agent.model).toBe('model-one');
  env.INVENTORY_MODEL = 'model-two'; expect(agent.model).toBe('model-two');
  const onStatus = vi.fn(); expect(await agent.handleQuery(' stock\u0000 ', [{ role: 'system', content: 'bad' }], { onStatus })).toEqual({ reply: 'ok' });
  expect(onStatus).toHaveBeenCalledWith({ state: 'active', agent: 'Inventory Agent', model: 'model-two', label: 'Inventory Agent - model-two' });
  expect(agentRunner.run).toHaveBeenCalledWith(expect.objectContaining({ query: 'stock', history: [], model: 'model-two', tools, systemPrompt: expect.stringContaining('GROUNDING_RULES') }));
  await agent.handleQuery('stock');
  await expect(agent.handleQuery('')).rejects.toMatchObject({ status: 400 });
});
it('requires the requested title and suppresses unrelated model-selected catalogs', async () => {
  const ollamaService = { chat: vi.fn().mockResolvedValueOnce({ tool_calls: [{ function: { name: 'list_products', arguments: {} } }] }).mockResolvedValue({ content: 'invented inventory' }) };
  const tools = { definitions: [], handlers: {
    list_products: vi.fn().mockResolvedValue({ products: [{ name: 'Other game', stock: 10, price: 20, status: 'in_stock' }] }),
    get_product_stock: vi.fn().mockResolvedValue({ found: false, message: 'Minecraft is not in the internal catalog.' })
  } };
  const agent = createInventoryAgentService({ model: 'worker', tools, agentRunner: createAgentRunnerService({ ollamaService }) });
  const result = await agent.handleQuery('Is Minecraft in stock?');
  expect(tools.handlers.get_product_stock).toHaveBeenCalledWith({ productName: 'Minecraft' }, { signal: undefined });
  expect(result.reply).toBe('Minecraft is not in the internal catalog.');
  expect(result.reply).not.toContain('Other game');
});
it('supports model injection and fails clearly for missing config', async () => {
  const agentRunner = { run: vi.fn().mockResolvedValue({ reply: 'ok', toolsUsed: [] }) };
  const injected = createInventoryAgentService({ agentRunner, tools: {}, model: 'injected', env: {} });
  expect(injected.model).toBe('injected'); await injected.handleQuery('stock', []);
  await expect(createInventoryAgentService({ agentRunner, tools: {}, env: {} }).handleQuery('stock')).rejects.toThrow('INVENTORY_MODEL');
});
it('renders verified facts and forwards tool notifications instead of hallucinated prose', async () => {
  const event = { name: 'get_inventory_by_status', result: { status: 'out_of_stock', products: [] } };
  const agentRunner = { run: vi.fn(async ({ onTool }) => { await onTool(event); return { reply: 'Wrong facts', toolsUsed: [event.name] }; }) };
  const agent = createInventoryAgentService({ agentRunner, tools: {}, model: 'test' });
  const onTool = vi.fn();
  expect((await agent.handleQuery('low stock or out of stock', [], { onTool })).reply).toContain('No games match');
  expect(onTool).toHaveBeenCalledWith(event); expect(agentRunner.run.mock.lastCall[0].requiredToolCalls).toHaveLength(2);
  await agent.handleQuery('stock');
});
