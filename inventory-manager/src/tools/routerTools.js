const descriptions = {
  delegate_to_faq_agent: 'FAQ Agent: documented store ordering, preorders, shipping, pickup, returns, warranty, age verification, restock policies and support hours.',
  delegate_to_inventory_agent: 'Internal store/warehouse stock, retail prices, stock status, game comparisons, totals and rankings. Never supplier wholesale data.',
  delegate_to_supplier_agent: 'External suppliers and vendors, wholesale stock and prices, delivery lead times, supplier comparisons, restocking sources and supplier catalogs.'
};
export function createRouterTools({ agentRegistry }) {
  return Object.entries(agentRegistry).map(([name, worker]) => ({
    type: 'function', function: {
      name, description: descriptions[name] || `Delegate a specialist question to ${worker.name}.`,
      parameters: { type: 'object', properties: { query: { type: 'string', description: 'Self-contained specialist question, keeping game names and requested facts.' } }, required: ['query'], additionalProperties: false }
    }
  }));
}
