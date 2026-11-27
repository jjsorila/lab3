const validRoutes = new Set(['inventory', 'supplier', 'both', 'none']);
export function extractRouteDecision(content, additionalRoutes = []) {
  if (typeof content !== 'string' || content.length > 20000) return null;
  const text = content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '');
  // Balanced objects tolerate commentary/fences without confusing braces inside JSON strings.
  for (let start = text.indexOf('{'); start !== -1; start = text.indexOf('{', start + 1)) {
    let depth = 0, quoted = false, escaped = false;
    for (let index = start; index < text.length; index++) {
      const character = text[index];
      if (quoted) {
        if (escaped) escaped = false;
        else if (character === '\\') escaped = true;
        else if (character === '"') quoted = false;
      } else if (character === '"') quoted = true;
      else if (character === '{') depth++;
      else if (character === '}' && --depth === 0) {
        try {
          const value = JSON.parse(text.slice(start, index + 1));
          // Validate the first valid JSON object; never search past a valid but invalid-route object.
          return typeof value.route === 'string' && (validRoutes.has(value.route) || additionalRoutes.includes(value.route)) ? value : null;
        } catch { break; }
      }
    }
  }
  return null;
}
export function inferDomainRoute(query, supplierNames = []) {
  const supplier = /\b(suppl\w*|vendors?|wholesale|lead[\s-]*times?|restock\w*|replenish\w*)\b/i.test(query)
    || supplierNames.some((name) => name.trim() && query.toLowerCase().includes(name.toLowerCase()));
  const inventory = (hasFaqIntent(query) ? /\b(stock|inventor\w*|availability|available)\b/i : /\b(stock|inventor\w*|warehouse|catalog\w*|games?|prices?|pricing|costs?|compar\w*|cheaper|expensive|availability|available|copies|units?)\b/i).test(query);
  const internal = /\b(?:our|my|internal|store|warehouse)(?:['’]s)?\s+(?:stock|inventory|prices?|pricing|catalog|availability)\b/i.test(query)
    || /\b(?:do we have|do you have|we have|check our|in[ -]house|store\s+(?:vs\.?|versus))\b/i.test(query)
    || /\bstock\s+(?:at|in)\s+(?:our\s+)?(?:store|warehouse)\b/i.test(query);
  const policy = hasFaqIntent(query);
  if (policy && !supplier && !inventory) return 'policy';
  if (supplier) return internal && inventory ? 'both' : 'supplier';
  return inventory ? 'inventory' : null;
}
export function hasFaqIntent(query) {
  return /\b(polic\w*|refund\w*|returns?|exchanges?|warrant\w*|pre[ -]?order\w*|order\w*|shipping|pickup|pick[ -]up|payment\w*|digital codes?|age verification|store hours|support|trading|trade[ -]?in)\b/i.test(query)
    || /\bhow\b.*\b(restock|replenish)\b|\brestock\w*\s+polic\w*/i.test(query);
}
export function registryRole(worker) { return worker.id.replace(/_agent$/, ''); }
export function createRouteCalls(route, agentRegistry, query) {
  const roles = route === 'both' ? ['inventory', 'supplier'] : [route === 'policy' ? 'faq' : route];
  const selected = roles.map((role) => Object.entries(agentRegistry).find(([, worker]) => registryRole(worker) === role));
  if (selected.some((entry) => !entry)) return [];
  return selected.map(([name]) => ({ function: { name, arguments: { query } } }));
}
