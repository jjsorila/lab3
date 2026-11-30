import { it, expect, vi } from 'vitest';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createFaqDocumentService, tokenizeFaq, FAQ_PACKAGE_ROOT } from '../../src/services/faqDocumentService.js';

it('retrieves tracked sections with hyphen and plural normalization from any cwd', () => {
  const previous = process.cwd();
  try {
    process.chdir(path.dirname(previous));
    const service = createFaqDocumentService();
    for (const query of ['preorder GTA 6', 'pre-ordering GTA 6', 'preorders', 'pre-orders']) {
      expect(service.searchFaqDocs(query).matches[0]).toMatchObject({ source: 'ordering-and-preorders.md', heading: 'Pre-Ordering Upcoming Releases (e.g., GTA 6)' });
    }
    expect(service.searchFaqDocs('refunds and returns').matches[0].content).toContain('14 days');
    expect(service.searchFaqDocs('shipping').matches[0].content).toContain('2–4 business days');
    expect(service.searchFaqDocs('store hours').matches[0].content).toContain('10:00 AM');
    expect(service.searchFaqDocs('payment methods').matches[0].content).toContain('GCash');
    for (const query of ['What is your policy on trading in used consoles?', 'loyalty discounts', '', null, 'the store policy']) expect(service.searchFaqDocs(query)).toEqual({ found: false, matches: [] });
    expect(tokenizeFaq('pre-ordering refunds returns orders categories express shipping')).toEqual(['preorder', 'refund', 'return', 'order', 'category', 'express', 'ship']);
    expect(service.searchFaqDocs('order preorder payment', 1).matches).toHaveLength(1);
    for (const topK of [0, 11, 1.5, NaN]) expect(() => service.searchFaqDocs('refund', topK)).toThrow(RangeError);
  } finally { process.chdir(previous); }
});

it('indexes once and keeps repeated searches below one millisecond on average', () => {
  const service = createFaqDocumentService();
  for (let index = 0; index < 100; index++) service.searchFaqDocs('preorder GTA 6 online');
  const start = performance.now();
  for (let index = 0; index < 1000; index++) service.searchFaqDocs('preorder GTA 6 online');
  expect((performance.now() - start) / 1000).toBeLessThan(1);
});

it('loads only safe Markdown files, rejects traversal and escaped real paths, and parses sections', () => {
  const entry = (name, file = true) => ({ name, isFile: () => file });
  const base = path.join(FAQ_PACKAGE_ROOT, 'fixtures');
  const fsModule = {
    realpathSync: vi.fn((file) => file.endsWith('escaped.md') ? path.join(FAQ_PACKAGE_ROOT, 'secret.md') : file),
    readdirSync: vi.fn(() => [entry('safe.md'), entry('ignored.json'), entry('folder.md', false), entry('../outside.md'), entry('escaped.md'), entry('empty.md')]),
    readFileSync: vi.fn((file) => file.endsWith('empty.md') ? '# No sections' : '# Header\nPreamble\n## Refunds\nA receipt is needed.\n```md\n## Not a section\n```\n## Empty\n## Shipping\nShips quickly.')
  };
  const service = createFaqDocumentService({ docsDir: './fixtures', fsModule });
  expect(fsModule.readdirSync).toHaveBeenCalledWith(base, { withFileTypes: true });
  expect(fsModule.readFileSync).toHaveBeenCalledTimes(2);
  expect(service.searchFaqDocs('refund').matches[0]).toMatchObject({ source: 'safe.md', heading: 'Refunds', content: expect.stringContaining('## Not a section') });
  expect(service.searchFaqDocs('shipping').matches).toHaveLength(1);
  const reads = fsModule.readFileSync.mock.calls.length;
  service.searchFaqDocs('refund'); expect(fsModule.readFileSync).toHaveBeenCalledTimes(reads);
  expect(createFaqDocumentService({ docsDir: base, fsModule }).searchFaqDocs('shipping').found).toBe(true);
  expect(() => createFaqDocumentService({ docsDir: 'not-a-real-directory' })).toThrow();
});

it('reindexes updated Markdown on manager service creation while keeping the running index stable', () => {
  let content = '## Returns\nSealed games may be returned within 14 days with a receipt.';
  const fsModule = {
    realpathSync: (file) => file,
    readdirSync: () => [{ name: 'current.md', isFile: () => true }],
    readFileSync: () => content
  };
  const first = createFaqDocumentService({ docsDir: './fixtures', fsModule });
  content = '## Returns\nSealed games may be returned within 21 days with a receipt.';
  expect(first.searchFaqDocs('returns').matches[0].content).toContain('14 days');
  const restarted = createFaqDocumentService({ docsDir: './fixtures', fsModule });
  expect(restarted.searchFaqDocs('returns').matches[0].content).toContain('21 days');
});
