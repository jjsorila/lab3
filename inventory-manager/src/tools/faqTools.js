export function createFaqTools({ faqDocumentService }) {
  return {
    definitions: [{ type: 'function', function: {
      name: 'search_faq_docs', description: 'Search local store FAQ sections for ordering, preorders, shipping, returns and support policies.',
      parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'], additionalProperties: false }
    } }],
    handlers: { search_faq_docs: ({ query }) => {
      if (typeof query !== 'string' || !query.trim() || query.length > 1000) throw new TypeError('FAQ query must contain 1 to 1000 characters.');
      return faqDocumentService.searchFaqDocs(query);
    } }
  };
}
