import { it, expect } from 'vitest';
import { formatInventoryReply, requiredStatusCalls } from '../../src/services/inventoryAgent/formatReply.js';
const product = { name: 'Game', price: 10, stock: 0, status: 'out_of_stock' };
const format = (name, result) => formatInventoryReply([{ name, result }]);
it('formats verified catalog, status and lookup results including empty and ambiguous matches', () => {
  expect(format('get_product_stock', { found: true, product })).toContain('0 units in stock at $10.00 (Out of Stock)');
  expect(format('get_product_stock', { found: false, message: 'Missing' })).toBe('Missing');
  expect(format('get_product_stock', { found: false, message: 'Ambiguous', matches: ['A', 'B'] })).toContain('Options: A, B.');
  expect(format('list_products', { products: [product] })).toContain('Current catalog');
  expect(format('list_products', { products: [] })).toContain('empty');
  expect(format('get_inventory_by_status', { status: 'low_stock', products: [product] })).toContain('Low Stock:');
  expect(format('get_inventory_by_status', { status: 'in_stock', products: [] })).toContain('No games');
  expect(format('unknown', {})).toBe(''); expect(formatInventoryReply([])).toBe('');
});
it('uses precomputed comparison fields and explains incomplete comparisons', () => {
  const comparisons = [{ productNames: ['Game', 'Other'], higherStock: 'Other', lowerPrice: 'Game', stockDifference: 2, priceDifference: 1.02 }];
  expect(format('compare_inventory_products', { found: true, products: [product], comparisons })).toContain('price difference: $1.02');
  expect(format('compare_inventory_products', { found: false, message: 'Incomplete', results: [{ found: true }, { found: false, message: 'Missing' }] })).toContain('Missing');
});
it('formats totals and all ranking fields, including an empty catalog', () => {
  const result = { totalProducts: 1, totalUnits: 0, totalInventoryValue: 0, outOfStockCount: 1, highestStockItem: product, lowestStockItem: product, mostExpensiveItem: product, cheapestItem: product };
  const text = format('get_inventory_summary', result); expect(text).toContain('Total inventory value: $0.00'); expect(text).toContain('Game ($10.00)'); expect(text).toContain('Game (0 units)');
  for (const key of ['highestStockItem', 'lowestStockItem', 'mostExpensiveItem', 'cheapestItem']) result[key] = null;
  expect(format('get_inventory_summary', result)).toContain('Highest stock: None');
});
it('requires both status calls only for combined explicit status requests', () => {
  expect(requiredStatusCalls('low-stock OR out-of-stock')).toHaveLength(2);
  expect(requiredStatusCalls('low stock')).toEqual([]); expect(requiredStatusCalls('out of stock')).toEqual([]); expect(requiredStatusCalls('summary')).toEqual([]);
});
