const money = (value) => `$${value.toFixed(2)}`;
const metrics = { stock: 'stock', price: 'wholesale price', lead_time: 'delivery lead time' };
export function formatNamedSupplierReply(executed) {
  const clauses = executed.flatMap(({ result }) => {
    const facts = result.suppliers.map((item) => !item.reachable
      ? `${item.supplier} is unavailable (${item.error})`
      : !item.found ? `${item.supplier}: ${item.message.replace(/[.!?]+$/, '')}${item.ambiguous ? ` (options: ${item.matches.join(', ')})` : ''}`
        : `${item.supplier} has ${item.stock} units of ${result.productName}${item.stock === 0 ? ' (Out of Stock)' : ''} at wholesale ${money(item.wholesalePrice)} with a ${item.leadTimeDays}-day lead time`);
    if (result.comparisonComplete) facts.push(`the stock leader is ${result.stockLeader} with a ${result.stockGap}-unit gap, the lowest wholesale price is from ${result.priceLeader}, and the fastest delivery with stock available is ${result.fastestDelivery || 'not available'}`);
    else if (result.message) facts.push(result.message.replace(/[.!?]+$/, ''));
    if (result.metric) facts.push(`the requested ${metrics[result.metric]} leader is ${result.metricLeader || 'not computed (no eligible supplier or incomplete data)'}`);
    return facts;
  });
  return clauses.length ? `${clauses.join('; ')}.` : '';
}
function productLine(item) {
  return `- ${item.name}: ${item.stock} units${item.stock === 0 ? ' (Out of Stock)' : ''}; wholesale ${money(item.wholesalePrice)}; lead time ${item.leadTimeDays} days.`;
}
function productComparison(result) {
  const lines = result.suppliers.map((item) => {
    if (!item.reachable) return `- ${item.supplier}: unavailable (${item.error}).`;
    if (!item.found) return `- ${item.supplier}: ${item.message}${item.ambiguous ? ` Options: ${item.matches.join(', ')}.` : ''}`;
    return `- ${item.supplier}: ${item.stock} units${item.stock === 0 ? ' (Out of Stock)' : ''}; wholesale ${money(item.wholesalePrice)}; lead time ${item.leadTimeDays} days.`;
  });
  return `${result.productName}:\n${lines.join('\n')}\n${result.comparisonComplete
    ? `- Stock leader: ${result.stockLeader}; stock gap: ${result.stockGap} units.\n- Lowest wholesale price: ${result.priceLeader}.\n- Fastest delivery with stock available: ${result.fastestDelivery || 'None (all suppliers out of stock)'}.`
    : result.message}${result.metric ? `\nRequested metric: ${metrics[result.metric]}; leader: ${result.metricLeader || 'Not computed (no eligible supplier or incomplete data)'}.` : ''}`;
}
export function formatSupplierReply(executed) {
  const sections = executed.map(({ name, result }) => {
    if (name === 'get_supplier_product_stock' || name === 'compare_supplier_stocks' && Object.hasOwn(result, 'productName')) return productComparison(result);
    if (!['list_supplier_inventories', 'compare_supplier_stocks'].includes(name)) return '';
    const summaries = result.suppliers.map((supplier) => {
      if (!supplier.reachable) return `${supplier.supplier}: unavailable (${supplier.error}).`;
      const totals = `${supplier.supplier}: ${supplier.totalUnits} total units; ${supplier.inStockCount} games in stock; ${supplier.outOfStockCount} games out of stock.\nAverage wholesale quote: ${supplier.averageWholesalePrice == null ? 'No catalog quotes' : money(supplier.averageWholesalePrice)}; average lead time: ${supplier.averageLeadTimeDays == null ? 'No catalog quotes' : `${supplier.averageLeadTimeDays} days`}.`;
      const outOfStock = result.filterStatus === 'in_stock' ? '' : `\nOut of Stock: ${supplier.outOfStockItems.length ? supplier.outOfStockItems.map((item) => item.name).join(', ') : 'None'}.`;
      const filter = result.filterStatus ? `Showing ${result.filterStatus === 'in_stock' ? 'In Stock' : 'Out of Stock'}: ${supplier.matchedProductCount} matching games. Summary counts and averages describe the full catalog.\n` : '';
      return name === 'list_supplier_inventories' ? `${filter}${totals}${outOfStock}\n${supplier.products.map(productLine).join('\n')}` : `${totals}${outOfStock}`;
    });
    if (name === 'compare_supplier_stocks') summaries.push(
      `Overall stock leader: ${result.overallStockLeader || 'Not computed (supplier data incomplete)'}.`,
      `Lowest average wholesale quote: ${result.overallPriceLeader || 'Not computed (empty or incomplete catalogs)'}.\nLowest average lead time across catalog quotes: ${result.overallFastestDelivery || 'Not computed (empty or incomplete catalogs)'}.`,
      ...(result.metric ? [`Requested catalog metric: ${metrics[result.metric]}; leader: ${result.overallLeader || 'Not computed (empty or incomplete data)'}.`] : []),
      ...result.comparisons.map(productComparison)
    );
    if (!result.complete) summaries.push('Supplier data is incomplete; unavailable catalogs are not counted as zero stock.');
    return summaries.join('\n\n');
  }).filter(Boolean);
  return [...new Set(sections)].join('\n\n');
}
