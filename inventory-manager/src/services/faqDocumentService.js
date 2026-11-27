import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FAQ_PACKAGE_ROOT = fileURLToPath(new URL('../../', import.meta.url));
const stopWords = new Set('a an and are as at be business by can could do does for from game games have how i in is it me my of on or our please policy policies store that the their this title titles to us we what when where which with would you your'.split(' '));
export function tokenizeFaq(text) {
  return [...new Set(String(text).normalize('NFKC').toLowerCase()
    .replace(/[\u2010-\u2015-]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/).filter(Boolean).map((word) => {
      if (word.startsWith('preorder')) return 'preorder';
      if (word === 'shipping') return 'ship';
      if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
      if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
      return word;
    }).filter((word) => !stopWords.has(word) && !/^\d+$/.test(word)))];
}
const inside = (base, target) => {
  const relative = path.relative(base, target);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
};

export function createFaqDocumentService({ docsDir = process.env.FAQ_DOCS_DIR || './docs/faq', fsModule = fs } = {}) {
  const base = fsModule.realpathSync(path.resolve(FAQ_PACKAGE_ROOT, docsDir));
  const sections = [];
  for (const entry of fsModule.readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || path.extname(entry.name) !== '.md') continue;
    const candidate = path.resolve(base, entry.name);
    if (!inside(base, candidate)) continue;
    const resolved = fsModule.realpathSync(candidate);
    if (!inside(base, resolved)) continue;
    const markdown = fsModule.readFileSync(resolved, 'utf8');
    // Only level-two sections enter the index; fenced examples cannot create headings.
    let heading, lines = [], fenced = false;
    const flush = () => {
      const content = lines.join('\n').trim();
      if (heading && content) sections.push({ source: entry.name, heading, content,
        headings: new Set(tokenizeFaq(heading)), tokens: new Set(tokenizeFaq(`${heading} ${content}`)) });
    };
    for (const line of markdown.split(/\r?\n/)) {
      if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
      const match = !fenced && /^##\s+(.+?)\s*#*\s*$/.exec(line);
      if (match) { flush(); heading = match[1]; lines = []; }
      else if (heading) lines.push(line);
    }
    flush();
  }
  const weights = new Map();
  for (const section of sections) for (const token of section.tokens) weights.set(token, (weights.get(token) || 0) + 1);
  return {
    searchFaqDocs(query, topK = 3) {
      if (typeof query !== 'string' || !query.trim()) return { found: false, matches: [] };
      if (!Number.isInteger(topK) || topK < 1 || topK > 10) throw new RangeError('topK must be an integer from 1 to 10.');
      const tokens = tokenizeFaq(query);
      const matches = sections.map((section) => {
        const overlap = tokens.filter((token) => section.tokens.has(token));
        const headingMatch = overlap.some((token) => section.headings.has(token));
        const score = overlap.reduce((sum, token) => sum + Math.log(1 + sections.length / weights.get(token)) * (section.headings.has(token) ? 3 : 1), 0);
        // A lone incidental body word is not enough evidence for an unrelated policy.
        return { source: section.source, heading: section.heading, content: section.content, score,
          relevant: headingMatch || overlap.length >= 2 };
      }).filter((match) => match.relevant && match.score >= 1.5)
        .sort((a, b) => b.score - a.score || a.source.localeCompare(b.source) || a.heading.localeCompare(b.heading))
        .slice(0, topK).map(({ relevant: _relevant, ...match }) => match);
      return { found: matches.length > 0, matches };
    }
  };
}
