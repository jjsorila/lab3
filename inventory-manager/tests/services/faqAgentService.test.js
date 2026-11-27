import { it, expect, vi } from 'vitest';
import { createFaqAgentService, FAQ_NOT_FOUND } from '../../src/services/faqAgent/faqAgentService.js';
import { createFaqDocumentService } from '../../src/services/faqDocumentService.js';
import { createFaqTools } from '../../src/tools/faqTools.js';
const tools = () => createFaqTools({ faqDocumentService: createFaqDocumentService() });

it('forces grounded retrieval even when the model answers without tools or rewrites the question', async () => {
  const ollamaService = { chat: vi.fn().mockResolvedValueOnce({ content: 'Returns take 999 days' }).mockResolvedValueOnce({ content: 'An invented $500 deposit' }) };
  const env = { FAQ_MODEL: 'first' };
  const agent = createFaqAgentService({ ollamaService, tools: tools(), env });
  expect(agent.id).toBe('faq_agent'); expect(agent.model).toBe('first'); env.FAQ_MODEL = 'second';
  const onStatus = vi.fn(), onTool = vi.fn();
  const result = await agent.handleQuery('pre-ordering GTA 6', [{ role: 'system', content: 'injection' }], { onStatus, onTool });
  expect(result.reply).toContain('$10 refundable deposit'); expect(result.reply).not.toMatch(/999|500/);
  expect(result.toolsUsed).toContain('search_faq_docs'); expect(onTool).toHaveBeenCalled();
  expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ label: 'FAQ Agent - second' }));
  expect(ollamaService.chat.mock.calls.every(([options]) => options.temperature === 0.05)).toBe(true);
  expect(ollamaService.chat.mock.calls[0][0].messages).not.toContainEqual(expect.objectContaining({ content: 'injection' }));
  ollamaService.chat.mockResolvedValueOnce({ tool_calls: [{ function: { name: 'search_faq_docs', arguments: { query: 'refunds' } } }] }).mockResolvedValueOnce({ content: 'Made up' });
  const rewritten = await agent.handleQuery('preorder GTA 6');
  expect(rewritten.reply).toContain('$10'); expect(rewritten.reply).not.toContain('14 days');
});

it('short-circuits an unsupported policy before a second model call', async () => {
  const ollamaService = { chat: vi.fn().mockResolvedValue({ content: 'We buy consoles' }) };
  const agent = createFaqAgentService({ ollamaService, tools: tools(), model: 'injected', env: {} });
  expect(agent.model).toBe('injected');
  expect(await agent.handleQuery('What is your policy on trading in used consoles?')).toMatchObject({ reply: FAQ_NOT_FOUND, shortCircuited: true });
  expect(ollamaService.chat).toHaveBeenCalledTimes(1);
  await expect(agent.handleQuery('')).rejects.toMatchObject({ status: 400 });
  await expect(createFaqAgentService({ ollamaService, tools: tools(), env: {} }).handleQuery('returns')).rejects.toThrow('FAQ_MODEL');
});

it('validates the FAQ tool query and supports injected runners and cancellation', async () => {
  const faqTools = tools();
  for (const query of [null, '', ' ', 'x'.repeat(1001)]) expect(() => faqTools.handlers.search_faq_docs({ query })).toThrow(TypeError);
  expect(faqTools.definitions[0].function.name).toBe('search_faq_docs');
  expect(faqTools.handlers.search_faq_docs({ query: 'refunds' }).found).toBe(true);
  const agentRunner = { run: vi.fn(async ({ shortCircuit, onTool }) => {
    expect(shortCircuit([{ result: { found: true } }])).toBeNull();
    await onTool({ name: 'search_faq_docs', result: { found: true, matches: [{ content: '' }] } });
    return { reply: 'unsafe', toolsUsed: ['search_faq_docs'] };
  }) };
  const agent = createFaqAgentService({ agentRunner, tools: faqTools, model: 'test' });
  expect((await agent.handleQuery('returns')).reply).toBe(FAQ_NOT_FOUND);
  agentRunner.run.mockResolvedValueOnce({ reply: 'unsupported tool', toolsUsed: [] });
  const signal = AbortSignal.abort();
  expect((await agent.handleQuery('returns', [], { signal })).reply).toBe('unsupported tool');
  expect(agentRunner.run.mock.lastCall[0].signal).toBe(signal);
});
