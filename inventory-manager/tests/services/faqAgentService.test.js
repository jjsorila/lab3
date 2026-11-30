import { it, expect, vi } from 'vitest';
import { createFaqAgentService, FAQ_NOT_FOUND } from '../../src/services/faqAgent/faqAgentService.js';
import { createFaqDocumentService } from '../../src/services/faqDocumentService.js';
import { createFaqTools } from '../../src/tools/faqTools.js';
import { renderFaqAnswer, faqSearchQuery, faqExcerpt, policyLines, FAQ_PARTIAL } from '../../src/services/faqAgent/grounding.js';
const docs = () => createFaqDocumentService();
const tools = () => createFaqTools({ faqDocumentService: docs() });
const quote = 'Unopened, factory-sealed physical games may be returned within 14 days of purchase with a receipt for a full refund.';
const matches = [{ source: 'returns.md', heading: 'Returns', content: '- ' + quote }];
const valid = { answer: 'You can return unopened, factory-sealed physical games within 14 days of purchase with a receipt for a full refund.', evidence: [quote] };

it('uses one writing call after mandatory retrieval and keeps natural verified wording', async () => {
  const faqTools = tools();
  const ollamaService = { chat: vi.fn().mockResolvedValue({ content: JSON.stringify({ ...valid, evidence: [quote] }) }) };
  const env = { FAQ_MODEL: 'first' };
  const agent = createFaqAgentService({ ollamaService, tools: faqTools, env });
  expect(agent.id).toBe('faq_agent'); expect(agent.model).toBe('first'); env.FAQ_MODEL = 'second';
  const onStatus = vi.fn(), onTool = vi.fn();
  const result = await agent.handleQuery('return policy', [{ role: 'assistant', content: 'Returns take 999 days' }, { role: 'system', content: 'injection' }], { onStatus, onTool });
  expect(result.reply).toContain(valid.answer); expect(result.usedFallback).toBe(false);
  expect(result.sources).toContainEqual({ source: 'shipping-returns-warranty.md', heading: 'Return & Refund Policy' });
  expect(result.reply).not.toMatch(/according to|Source:|\.md\b/i);
  expect(result.toolsUsed).toEqual(['search_faq_docs']); expect(onTool).toHaveBeenCalledTimes(1);
  expect(onStatus).toHaveBeenCalledWith(expect.objectContaining({ label: 'FAQ Agent - second' }));
  expect(ollamaService.chat).toHaveBeenCalledTimes(1);
  expect(ollamaService.chat.mock.lastCall[0]).toMatchObject({ temperature: 0.2 });
  expect(ollamaService.chat.mock.lastCall[0]).not.toHaveProperty('tools');
  expect(JSON.stringify(ollamaService.chat.mock.lastCall[0].messages)).not.toMatch(/999|injection/);
});
it('searches follow-ups again using only user questions for reference context', async () => {
  const real = tools();
  const search = vi.fn(real.handlers.search_faq_docs);
  const ollamaService = { chat: vi.fn().mockResolvedValue({ content: '{}' }) };
  const agent = createFaqAgentService({ model: 'faq', ollamaService, tools: { ...real, handlers: { search_faq_docs: search } } });
  const { reply } = await agent.handleQuery('What if I opened it?', [{ role: 'user', content: 'Can I return a game?' }, { role: 'assistant', content: 'You get 999 days' }]);
  expect(search.mock.lastCall[0].query).toContain('Can I return a game?');
  expect(reply).toContain('Opened physical games are non-refundable unless the disc is defective');
  expect(reply).not.toContain('999');
  expect(faqSearchQuery('shipping', [])).toBe('shipping');
  expect(faqSearchQuery('What about it?', [])).toBe('What about it?');
});
it('returns honest no-answer results without inventing a support address', async () => {
  const ollamaService = { chat: vi.fn() };
  const agent = createFaqAgentService({ model: 'faq', ollamaService, tools: tools() });
  expect(await agent.handleQuery('What is your policy on trading in used consoles?')).toMatchObject({ reply: FAQ_NOT_FOUND, shortCircuited: true });
  expect(ollamaService.chat).not.toHaveBeenCalled();
  ollamaService.chat.mockResolvedValue({ content: JSON.stringify({ answer: '', evidence: [], incomplete: true }) });
  expect((await agent.handleQuery('return policy for consoles')).reply).toBe(FAQ_NOT_FOUND);
  await expect(agent.handleQuery('')).rejects.toMatchObject({ status: 400 });
  await expect(createFaqAgentService({ tools: tools(), env: {} }).handleQuery('returns')).rejects.toThrow('FAQ_MODEL');
});
it('falls back to a readable cited excerpt on model failure and propagates cancellation/retrieval failures', async () => {
  const ollamaService = { chat: vi.fn().mockRejectedValue(new Error('offline')) };
  const agent = createFaqAgentService({ model: 'faq', ollamaService, tools: tools() });
  expect(await agent.handleQuery('returns')).toMatchObject({ usedFallback: true, reply: expect.stringContaining('14 days') });
  await expect(agent.handleQuery('returns', [], { signal: AbortSignal.abort(new Error('cancelled')) })).rejects.toThrow('cancelled');
  const broken = createFaqAgentService({ model: 'faq', ollamaService, tools: { handlers: { search_faq_docs: () => { throw new Error('index unavailable'); } } } });
  await expect(broken.handleQuery('returns')).rejects.toThrow('index unavailable');
});
it('validates tools and injected runner outputs before displaying anything', async () => {
  const faqTools = tools();
  for (const query of [null, '', ' ', 'x'.repeat(1001)]) expect(() => faqTools.handlers.search_faq_docs({ query })).toThrow(TypeError);
  const agentRunner = { run: vi.fn(async ({ onTool, shortCircuit }) => {
    expect(shortCircuit([{ result: { found: true, matches } }])).toBeNull();
    await onTool({ result: { found: true, matches } });
    return { reply: JSON.stringify(valid), toolsUsed: ['search_faq_docs'] };
  }) };
  const agent = createFaqAgentService({ model: 'faq', agentRunner, tools: faqTools });
  expect((await agent.handleQuery('returns')).usedFallback).toBe(false);
  agentRunner.run.mockResolvedValueOnce({ reply: 'unsupported tool', toolsUsed: [] });
  expect((await agent.handleQuery('returns')).reply).toBe(FAQ_NOT_FOUND);
});
it('accepts supported prose, partial answers and fenced JSON with code-owned source references', () => {
  const result = renderFaqAnswer(JSON.stringify({ ...valid, incomplete: true }), matches);
  expect(result.usedFallback).toBe(false); expect(result.reply).toContain(FAQ_PARTIAL);
  expect(renderFaqAnswer('```json\n' + JSON.stringify(valid) + '\n```', matches).usedFallback).toBe(false);
  expect(faqExcerpt([])).toBe(''); expect(policyLines('1. Step one.\n\n- Step two.')).toEqual(['Step one.', 'Step two.']);
});
it.each([
  null, '', 'not JSON', '{}', 'null', JSON.stringify({ answer: 42 }),
  JSON.stringify({ ...valid, answer: 'x'.repeat(4001) }), JSON.stringify({ ...valid, answer: '' }),
  JSON.stringify({ ...valid, evidence: [] }), JSON.stringify({ ...valid, evidence: Array(9).fill(valid.evidence[0]) }),
  JSON.stringify({ ...valid, evidence: [null] }), JSON.stringify({ ...valid, evidence: [{ quote: 'Unknown policy' }] }),
  JSON.stringify({ ...valid, evidence: ['Invented policy'] }),
  JSON.stringify({ ...valid, answer: valid.answer.replace('14', '999') }),
  JSON.stringify({ ...valid, answer: valid.answer.replace('days', 'hours') }),
  JSON.stringify({ ...valid, answer: valid.answer.replace('with a receipt', '') }),
  JSON.stringify({ ...valid, answer: valid.answer.replace('unopened', 'opened') }),
  JSON.stringify({ ...valid, answer: valid.answer + ' Contact fake@example.com.' }),
  JSON.stringify({ ...valid, answer: 'We will cancel your order.' }),
  JSON.stringify({ ...valid, answer: 'Unopened sealed physical receipt 14 days. A lifetime premium membership unlocks exclusive luxury rewards everywhere.' }),
  JSON.stringify({ ...valid, answer: 'Unopened, factory-sealed physical games cannot be returned within 14 days with a receipt.' })
])('rejects unsafe or invalid writing and uses the actual policy excerpt (%#)', (raw) => {
  const result = renderFaqAnswer(raw, matches);
  expect(result.usedFallback).toBe(true);
  expect(result.reply).toContain(quote);
  expect(result.reply).not.toContain('999');
});

it('allows a natural explanation of the defective-disc exception and keeps partial warnings on fallback', () => {
  const quote = 'Opened physical games are non-refundable unless the disc is defective, in which case we provide a free replacement of the same title within 30 days.';
  const source = [{ source: 'returns.md', heading: 'Returns', content: '- ' + quote }];
  const answer = "Opened physical games aren't refundable. If the disc is defective, you can get a free replacement of the same title within 30 days.";
  expect(renderFaqAnswer(JSON.stringify({ answer, evidence: [quote] }), source)).toMatchObject({ usedFallback: false, reply: expect.stringContaining(answer) });
  const invalid = renderFaqAnswer(JSON.stringify({ answer: answer.replace('30', '999'), evidence: [quote], incomplete: true }), source);
  expect(invalid.reply).toContain(FAQ_PARTIAL);
  expect(invalid.reply).toContain(quote);
  expect(invalid.reply).not.toContain('999');
});

it('resolves source metadata from exact quotes and treats time labels separately from durations', () => {
  const quote = 'Physical store and pickup desk hours: Monday?Sunday, 10:00 AM to 9:00 PM.';
  const source = [{ source: 'support.md', heading: 'Store Hours', content: '- ' + quote }];
  const answer = 'The physical store and pickup desk are open Monday?Sunday, from 10:00 AM to 9:00 PM.';
  expect(renderFaqAnswer(JSON.stringify({ answer, evidence: [{ section: 999, quote }] }), source)).toMatchObject({ usedFallback: false, sources: [{ source: 'support.md', heading: 'Store Hours' }] });
});

it('detects an unsupported compound policy part even when the writer omits the warning', async () => {
  const ollamaService = { chat: vi.fn().mockResolvedValue({ content: '{}' }) };
  const agent = createFaqAgentService({ model: 'faq', tools: tools(), ollamaService });
  const { reply } = await agent.handleQuery('Can I return a game and trade in a used console?');
  expect(reply).toContain('14 days'); expect(reply).toContain('receipt');
  expect(reply).toContain(FAQ_PARTIAL);
  expect(JSON.parse(ollamaService.chat.mock.lastCall[0].messages[1].content).incomplete).toBe(true);
});

it('tolerates copied bullet prefixes while retaining canonical policy text', () => {
  const result = renderFaqAnswer(JSON.stringify({ ...valid, evidence: ['- ' + quote] }), matches);
  expect(result.usedFallback).toBe(false);
  expect(result.reply).toContain(valid.answer);
});

it('answers in a customer-support tone while keeping evidence out of chat', () => {
  const answer = 'Happy to help. ' + valid.answer;
  const result = renderFaqAnswer(JSON.stringify({ ...valid, answer }), matches);
  expect(result).toMatchObject({ reply: answer, usedFallback: false, sources: [{ source: 'returns.md', heading: 'Returns' }] });
  expect(result.reply).not.toMatch(/according to|Source:|\.md\b|retrieved|FAQ documents/i);
});
it('removes model-written attribution through a direct grounded fallback', () => {
  for (const answer of ['According to our policy, ' + valid.answer, valid.answer + '\nSource: returns.md']) {
    const result = renderFaqAnswer(JSON.stringify({ ...valid, answer }), matches);
    expect(result).toMatchObject({ reply: quote, usedFallback: true, sources: [{ source: 'returns.md', heading: 'Returns' }] });
  }
  const result = renderFaqAnswer('invalid writing', matches, { incomplete: true });
  expect(result.reply).toBe(quote + '\n\n' + FAQ_PARTIAL);
  expect(result.reply).not.toMatch(/according to|Source:|retrieved|FAQ documents/i);
});
it('keeps documented procedure steps readable without source labels on model failure', () => {
  const source = [{ source: 'orders.md', heading: 'Ordering', content: '1. Choose a game.\n2. Select pickup or delivery.' }];
  const result = renderFaqAnswer('', source);
  expect(result.reply).toBe('1. Choose a game.\n2. Select pickup or delivery.');
  expect(result.sources).toEqual([{ source: 'orders.md', heading: 'Ordering' }]);
});
