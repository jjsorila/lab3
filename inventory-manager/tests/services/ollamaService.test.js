import { it, expect, vi } from 'vitest';
import { createOllamaService } from '../../src/services/ollamaService.js';
it('sends configurable models, temperature and disabled thinking to Ollama', async () => {
  const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ message: { role: 'assistant', content: 'ok' } }) });
  const env = { OLLAMA_BASE_URL: 'http://ollama', INVENTORY_MODEL: 'local-tool-model', OLLAMA_DISABLE_THINKING: 'true', OLLAMA_TIMEOUT_MS: '10000' };
  const service = createOllamaService({ fetchImpl, env });
  expect(await service.chat({ messages: [], tools: [{ type: 'function' }], modelOverride: 'override', signal: new AbortController().signal })).toMatchObject({ content: 'ok' });
  const [url, options] = fetchImpl.mock.lastCall; expect(url).toBe('http://ollama/api/chat');
  expect(JSON.parse(options.body)).toMatchObject({ model: 'override', think: false, stream: false, options: { temperature: 0.05 }, tools: [{ type: 'function' }] });
  await service.chat({ messages: [] }); expect(JSON.parse(fetchImpl.mock.lastCall[1].body).model).toBe('local-tool-model');
});
it('omits unsupported options when not configured and reports bad responses', async () => {
  const fetchImpl = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ message: {} }) });
  const service = createOllamaService({ fetchImpl, env: { INVENTORY_MODEL: 'test' } });
  await service.chat({ messages: [], tools: [] }); expect(fetchImpl.mock.lastCall[0]).toBe('http://localhost:11434/api/chat');
  const body = JSON.parse(fetchImpl.mock.lastCall[1].body); expect(body).not.toHaveProperty('think'); expect(body).not.toHaveProperty('tools');
  fetchImpl.mockResolvedValue({ ok: false, status: 404 }); await expect(service.chat({ messages: [] })).rejects.toThrow('404');
  fetchImpl.mockResolvedValue({ ok: true, json: async () => ({}) }); await expect(service.chat({ messages: [] })).rejects.toThrow('invalid');
  fetchImpl.mockRejectedValue(new Error('offline')); await expect(service.chat({ messages: [] })).rejects.toThrow('offline');
});
