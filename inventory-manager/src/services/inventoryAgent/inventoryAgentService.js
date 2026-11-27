import { createGuardrailsService } from '../guardrails.js';
import { buildInventorySystemPrompt } from './prompt.js';
import { formatInventoryReply, requiredStatusCalls } from './formatReply.js';
import { requestedSupplierProduct as requestedProduct } from '../supplierAgent/queryScope.js';
export function createInventoryAgentService({ agentRunner, tools, model, env = process.env, guardrails = createGuardrailsService() }) {
  return {
    id: 'inventory_agent', name: 'Inventory Agent',
    get model() { return model || env.INVENTORY_MODEL; },
    async handleQuery(query, history, { onStatus = () => {}, onTool, signal } = {}) {
      const input = guardrails.validateInput(query);
      const cleanHistory = guardrails.sanitizeHistory(history);
      const currentModel = model || env.INVENTORY_MODEL;
      if (!currentModel) throw new Error('Set INVENTORY_MODEL in the root .env.');
      await onStatus({ state: 'active', agent: this.name, model: currentModel, label: `${this.name} - ${currentModel}` });
      const executed = [];
      const productName = /\b(?:low[ -]stock|out[ -]of[ -]stock)\b/i.test(input) ? null : requestedProduct(input);
      const scopedTools = productName ? { ...tools, handlers: { ...tools.handlers,
        get_product_stock: (_args, options) => tools.handlers.get_product_stock({ productName }, options)
      } } : tools;
      const result = await agentRunner.run({ model: currentModel, systemPrompt: buildInventorySystemPrompt(), query: input, history: cleanHistory, tools: scopedTools, signal,
        requiredToolCalls: productName ? [{ function: { name: 'get_product_stock', arguments: { productName } } }] : requiredStatusCalls(input),
        onTool: async (event) => { executed.push(event); await onTool?.(event); }
      });
      return { ...result, reply: formatInventoryReply(productName ? executed.filter(({ name }) => name === 'get_product_stock') : executed) || result.reply };
    }
  };
}
