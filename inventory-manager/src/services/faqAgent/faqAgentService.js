import { createGuardrailsService } from '../guardrails.js';
import { createAgentRunnerService } from '../agentRunner.js';
import { buildFaqSystemPrompt } from './prompt.js';

export const FAQ_NOT_FOUND = 'I do not have information on that in our store FAQ documents, so please contact support@gamevaultportal.local for assistance.';
export function createFaqAgentService({ ollamaService, agentRunner, tools, model, env = process.env, guardrails = createGuardrailsService() }) {
  const runner = agentRunner || createAgentRunnerService({ ollamaService: {
    chat: (options) => ollamaService.chat({ ...options, temperature: 0.05 })
  } });
  return {
    id: 'faq_agent', name: 'FAQ Agent',
    get model() { return model || env.FAQ_MODEL; },
    async handleQuery(query, history, { onStatus = () => {}, onTool, signal } = {}) {
      const input = guardrails.validateInput(query);
      const cleanHistory = guardrails.sanitizeHistory(history);
      const currentModel = model || env.FAQ_MODEL;
      if (!currentModel) throw new Error('Set FAQ_MODEL in the root .env.');
      await onStatus({ state: 'active', agent: this.name, model: currentModel, label: `${this.name} - ${currentModel}` });
      const executed = [];
      // Bind searches to the validated question so a rewritten query cannot supply unrelated policy.
      const groundedTools = { ...tools, handlers: { search_faq_docs: () => tools.handlers.search_faq_docs({ query: input }) } };
      const result = await runner.run({ model: currentModel, systemPrompt: buildFaqSystemPrompt(), query: input,
        history: cleanHistory, tools: groundedTools, signal,
        requiredToolCalls: [{ function: { name: 'search_faq_docs', arguments: { query: input } } }],
        shortCircuit: (results) => results.some(({ result }) => !result.found) ? FAQ_NOT_FOUND : null,
        onTool: async (event) => { executed.push(event); await onTool?.(event); }
      });
      if (!executed.length) return result;
      const matches = executed.flatMap(({ result }) => result.matches);
      // Extractive rendering prevents even a successful model synthesis inventing a policy.
      const clauses = [...new Set(matches.flatMap(({ content }) => content.split(/\r?\n/)
        .map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim().replace(/[.!?]+$/, ''))).filter(Boolean))];
      return { ...result, reply: clauses.length ? `${clauses.join('; ')}.` : FAQ_NOT_FOUND };
    }
  };
}
