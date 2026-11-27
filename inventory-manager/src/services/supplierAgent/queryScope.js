import { normalizeProductName } from '../supplierClientService.js';
export function requestedSupplierProduct(query) {
  const quoted = query.match(/["“]([^"”]+)["”]/);
  const match = quoted || query.match(/\b(?:is|are)\s+(.+?)\s+(?:in stock|available)\b/i)
    || query.match(/\b(?:has|have|carry|sell)\s+(.+?)(?:\s+(?:in\s+)?stock|\s+available|[?!]|$)/i)
    || query.match(/\b(?:for|about|stock of|price of)\s+(.+?)(?:[?!]|$)/i)
    || query.match(/\bcompare\s+(.+?)(?:\s+(?:stock|prices?|across|between|at)|[?!]|$)/i)
    || query.match(/\b(?:low on|restock)\s+(.+?)(?:[—–,;!?]|\s+(?:from|stock)|$)/i)
    || query.match(/^\s*(.+?)\s+(?:stock|availability|wholesale prices?)\b/i);
  if (!match) return null;
  const name = match[1].replace(/^(?:more|any|the|some)\s+/i, '').replace(/\s+(?:stock|availability|wholesale prices?|prices?|lead times?|fastest|quickest|cheapest)[\s.]*$/i, '').replace(/[.,;:]+$/, '').trim();
  if (!name || name.length > 200 || /\b(?:supplier|suppliers|total|totals|inventory|inventories|games|products|catalog|delivery|stock|warehouse|and|versus|list|all|overall|which|who|what|how|where|we|our|your|are|check|can|you|is|do|it)\b|&/i.test(name)) return null;
  return name;
}
export function scopeSupplierResults(results, productName, query = '') {
  if (productName) {
    const matches = results.filter(({ result }) => typeof result.productName === 'string' && normalizeProductName(result.productName) === normalizeProductName(productName));
    // Prefer a metric comparison over a duplicate lookup for the same title.
    const comparison = matches.find((entry) => entry.name === 'compare_supplier_stocks');
    return comparison ? [comparison] : matches.slice(0, 1);
  }
  if (!/\b(?:list|catalog|all|inventories|games|products)\b/i.test(query)) {
    const specific = results.filter(({ result }) => Object.hasOwn(result, 'productName'));
    if (specific.length) return specific;
  }
  return results;
}
