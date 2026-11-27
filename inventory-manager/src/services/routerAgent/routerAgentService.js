import { createGuardrailsService } from '../guardrails.js';
import { createRouterTools } from '../../tools/routerTools.js';
import { buildRouterSystemPrompt, buildHybridSynthesisPrompt } from './prompt.js';
import { extractRouteDecision, inferDomainRoute, createRouteCalls, registryRole, hasFaqIntent } from './routing.js';
const fallback = 'I could not safely route that request. Please ask about internal stock or supplier stock, prices, or delivery.';
const greeting = /^(hi|hello|hey|good morning|good afternoon|good evening|thanks|thank you)[\s!.,?]*$/i;
const resultFor = (reply) => ({ reply, toolsUsed: [], routesUsed: [] });
export function createRouterAgentService({ ollamaService, agentRegistry, supplierNames = [], model, env = process.env, guardrails = createGuardrailsService(), onWorkerError = () => {} }) {
  const agent = {
    id: 'router_agent', name: 'Router Agent', agentRegistry,
    get model() { return model || env.ROUTER_MODEL; },
    async handleQuery(query, history, { onStatus = () => {}, onTool, signal } = {}) {
      const input = guardrails.validateInput(query);
      const cleanHistory = guardrails.sanitizeHistory(history);
      const currentModel = model || env.ROUTER_MODEL;
      if (!currentModel) throw new Error('Set ROUTER_MODEL in the root .env.');
      const routerStatus = () => onStatus({ state: 'active', agent: agent.name, model: currentModel, label: `${agent.name} - ${currentModel}` });
      await routerStatus();
      if (greeting.test(input)) return resultFor('Hello! I can help with internal game inventory, supplier stock, wholesale prices, and delivery times.');
      const inferredRoute = inferDomainRoute(input, supplierNames);
      const needsFaq = hasFaqIntent(input) && Object.values(agentRegistry).some((worker) => registryRole(worker) === 'faq');
      if (inferredRoute === 'policy' && !Object.values(agentRegistry).some((worker) => registryRole(worker) === 'faq')) {
        return resultFor('Store policies are within the portal’s scope, but no policy source is configured in this lab. I can verify inventory, wholesale prices, and supplier lead times.');
      }
      const message = await ollamaService.chat({
        modelOverride: currentModel, signal, tools: createRouterTools({ agentRegistry }),
        messages: [{ role: 'system', content: buildRouterSystemPrompt(supplierNames) }, ...cleanHistory, { role: 'user', content: input }]
      });
      let calls = message.tool_calls;
      if (!Array.isArray(calls) || !calls.length) {
        const decision = extractRouteDecision(message.content, Object.values(agentRegistry).map(registryRole));
        const route = needsFaq ? (inferredRoute === 'policy' || !inferredRoute ? 'faq' : inferredRoute) : ['supplier', 'both'].includes(inferredRoute) ? inferredRoute : decision?.route && decision.route !== 'none' ? decision.route : inferredRoute;
        calls = createRouteCalls(route, agentRegistry, input);
        if (!calls.length) return resultFor(inferredRoute ? fallback : 'I can help with game inventory and suppliers. Please ask about stock, prices, comparisons, or delivery times.');
      }
      if (calls.length > 10) return resultFor(fallback);
      const routes = new Map();
      for (const call of calls) {
        const name = call?.function?.name;
        if (!Object.hasOwn(agentRegistry, name)) return resultFor(fallback);
        let args, workerQuery;
        try {
          args = typeof call.function.arguments === 'string' ? JSON.parse(call.function.arguments) : call.function.arguments;
          if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid delegation arguments');
          workerQuery = args.query === undefined ? input : guardrails.validateInput(args.query);
        } catch {
          // A known route remains safe with the already-validated original query.
          workerQuery = input;
        }
        // Repeated delegation to the same specialist becomes one complete request.
        routes.set(name, { name, worker: agentRegistry[name], query: routes.has(name) ? input : workerQuery });
      }
      // Supplier intent outranks even a syntactically valid but incorrect model delegation.
      // Preserve the user's title instead of trusting a rewritten catalog/list subquery.
      if (inferredRoute === 'supplier') {
        routes.clear();
        for (const call of createRouteCalls('supplier', agentRegistry, input)) routes.set(call.function.name, { name: call.function.name, worker: agentRegistry[call.function.name], query: input });
        if (!routes.size) return resultFor(fallback);
      }
      if (inferredRoute === 'both') for (const call of createRouteCalls('both', agentRegistry, input)) {
        const name = call.function.name;
        if (!routes.has(name) || registryRole(agentRegistry[name]) === 'supplier') routes.set(name, { name, worker: agentRegistry[name], query: input });
      }
      if (needsFaq) {
        // Repair omitted policy/stock workers while keeping routing registry-driven.
        const role = inferredRoute === 'policy' || !inferredRoute ? 'faq' : inferredRoute;
        routes.clear();
        for (const route of [...new Set([role, 'faq'])]) for (const call of createRouteCalls(route, agentRegistry, input)) {
          const name = call.function.name;
          routes.set(name, { name, worker: agentRegistry[name], query: input });
        }
      }
      const selected = [...routes.values()];
      const workers = selected.map(({ worker }) => worker);
      const uniqueModels = [...new Set(workers.map((worker) => worker.model))];
      const workerNames = workers.map((worker) => worker.name).join(' + ');
      const label = uniqueModels.length === 1 ? `${workerNames} - ${uniqueModels[0]}` : workers.map((worker) => `${worker.name} (${worker.model})`).join(' + ');
      await onStatus({ state: 'active', agent: workerNames, model: uniqueModels.join(', '), label });
      const results = await Promise.all(selected.map(async ({ worker, query: workerQuery }) => {
        try {
          // The router owns the status label. Concurrent workers never overwrite it.
          return await worker.handleQuery(workerQuery, cleanHistory, { onTool, signal });
        } catch (error) {
          signal?.throwIfAborted();
          onWorkerError(worker, error);
          return { reply: `${worker.name} is unavailable. Its requested facts could not be verified.`, toolsUsed: [], error: true };
        }
      }));
      const toolsUsed = [...new Set(results.flatMap((result) => result.toolsUsed))];
      const routesUsed = selected.map(({ name }) => name);
      if (results.length === 1) return { ...results[0], toolsUsed, routesUsed };
      await routerStatus();
      let synthesisUnavailable = false;
      try {
        await ollamaService.chat({ modelOverride: currentModel, signal, messages: [
          { role: 'system', content: buildHybridSynthesisPrompt(supplierNames) },
          { role: 'user', content: JSON.stringify({ query: input, workers: results.map((result, index) => ({ agent: workers[index].name, reply: result.reply })) }) }
        ] });
      } catch {
        signal?.throwIfAborted();
        synthesisUnavailable = true;
      }
      // Preserve verified worker facts even if small-model synthesis adds numbers or drops a warning.
      const reply = results.map((result) => result.reply.trim().replace(/[.!?]+$/, '')).join('; ') + '.';
      return { reply, toolsUsed, routesUsed, ...(synthesisUnavailable ? { synthesisUnavailable: true } : {}) };
    }
  };
  return agent;
}
