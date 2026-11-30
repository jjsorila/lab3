import { createGuardrailsService } from '../guardrails.js';
import { createAgentRunnerService } from '../agentRunner.js';
import { buildFaqSystemPrompt } from './prompt.js';
import { faqSearchQuery, renderFaqAnswer } from './grounding.js';
import { hasFaqIntent } from '../routerAgent/routing.js';

export const FAQ_NOT_FOUND = "I don't have a confirmed policy for that. Please check with the store team before making arrangements.";
export function createFaqAgentService({ ollamaService, agentRunner, tools, model, env = process.env, guardrails = createGuardrailsService() }) {
  return {
    id: 'faq_agent', name: 'FAQ Agent',
    get model() { return model || env.FAQ_MODEL; },
    async handleQuery(query, history, { onStatus = () => {}, onTool, signal } = {}) {
      const input = guardrails.validateInput(query);
      const cleanHistory = guardrails.sanitizeHistory(history);
      const currentModel = model || env.FAQ_MODEL;
      if (!currentModel) throw new Error('Set FAQ_MODEL in the root .env.');
      signal?.throwIfAborted();
      await onStatus({ state: 'active', agent: this.name, model: currentModel, label: `${this.name} - ${currentModel}` });
      const searchQuery = faqSearchQuery(input, cleanHistory);
      let matches = [];
      let incomplete = false;
      const groundedTools = { ...tools, handlers: { search_faq_docs: async () => {
        signal?.throwIfAborted();
        const result = await tools.handlers.search_faq_docs({ query: searchQuery });
        matches = result.matches || [];
        // Check explicit policy subquestions too: one supported part must not hide an undocumented topic.
        const parts = input.split(/\band\b|[?;]/i).map((part) => part.trim()).filter(Boolean);
        if (result.found && parts.length > 1) for (const part of parts.filter(hasFaqIntent)) {
          signal?.throwIfAborted();
          if (!(await tools.handlers.search_faq_docs({ query: part })).found) incomplete = true;
        }
        return { ...result, incomplete };
      } } };
      // The only FAQ tool is mandatory: execute it through the unchanged runner without asking a model to select it.
      const required = { function: { name: 'search_faq_docs', arguments: { query: searchQuery } } };
      const runner = agentRunner || createAgentRunnerService({ ollamaService: { chat: (options) => {
        if (!options.messages.some((message) => message.role === 'tool')) return { tool_calls: [required] };
        return ollamaService.chat({ modelOverride: currentModel, signal, temperature: 0.2, messages: [
          { role: 'system', content: buildFaqSystemPrompt() },
          { role: 'user', content: JSON.stringify({ question: input, context: searchQuery, incomplete, sections: matches }) }
        ] });
      } } });
      let result;
      try {
        result = await runner.run({ model: currentModel, systemPrompt: buildFaqSystemPrompt(), query: input,
          history: [], tools: groundedTools, signal, requiredToolCalls: [required],
          shortCircuit: (results) => results.some(({ result }) => !result.found || !result.matches?.length) ? FAQ_NOT_FOUND : null,
          onTool: async (event) => { matches = event.result.matches || []; await onTool?.(event); }
        });
      } catch (error) {
        signal?.throwIfAborted();
        if (!matches.length) throw error;
        return { ...renderFaqAnswer('', matches, { incomplete }), toolsUsed: ['search_faq_docs'] };
      }
      if (!matches.length) return { ...result, reply: FAQ_NOT_FOUND };
      // No evidence means no answer, even if a matching section was retrieved.
      try {
        const value = JSON.parse(result.reply.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
        if (!incomplete && value?.answer === '' && Array.isArray(value.evidence) && !value.evidence.length) return { ...result, reply: FAQ_NOT_FOUND };
      } catch { /* Invalid model output is handled by the excerpt fallback below. */ }
      return { ...result, ...renderFaqAnswer(result.reply, matches, { incomplete }) };
    }
  };
}
