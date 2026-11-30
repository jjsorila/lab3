import { tokenizeFaq } from '../faqDocumentService.js';
const normalize = (value) => value.normalize('NFKC').toLowerCase().replace(/[\u2010-\u2015]/g, '-').replace(/\s+/g, ' ').trim();
export const policyLines = (content) => content.split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-*]|\d+\.)\s+/, '').trim()).filter(Boolean);
const figures = (text) => [...text.matchAll(/\$?\d+(?:[.:]\d+)?/g)].map(([value]) => value);
const units = (text) => [...text.matchAll(/\d+(?:\.\d+)?[ -]*(?:business\s+)?(day|hour|minute|week|month)s?\b|\d{1,2}:\d{2}\s*(AM|PM)\b/gi)].map((match) => (match[1] || match[2]).toLowerCase());
const negative = /\b(not|cannot|can't|aren['’]t|isn['’]t|non-refundable|nonrefundable|never)\b/i;
const conditions = [/\bunopened\b/i, /\bopened\b/i, /\bsealed\b/i, /\breceipt\b/i, /\bdefect\w*\b/i, /\bphysical games?\b/i, /\bdigital\b/i, /\bbusiness\b/i, /\brefundable\b/i, /\bwithin\b/i, /\b(unless|if)\b/i, /\bbefore\b/i, /\bafter\b/i, /\bonce\b/i, /\bover\b/i, /\bunder\b/i, /\bup to\b/i, /\bsame title\b/i];
const cite = (matches) => [...new Set(matches.map(({ source, heading }) => `${source} — ${heading}`))].map((source) => `Source: ${source}`).join('\n');
export function faqExcerpt(matches) {
  if (!matches.length) return '';
  const match = matches[0];
  return `According to the store FAQ:\n\n${policyLines(match.content).map((line) => `- ${line}`).join('\n')}\n\n${cite([match])}`;
}
// Conservative checks catch invalid citations, altered figures, lost conditions and obvious unsupported prose.
// They do not prove arbitrary paraphrases equivalent; rejected replies use the original source instead.
export function renderFaqAnswer(raw, matches, { incomplete = false } = {}) {
  let value;
  const selected = [];
  let verified = false;
  const fallback = () => {
    const excerpt = verified ? 'According to the store FAQ:\n\n' + [...new Set(selected.map(({ quote }) => '- ' + quote))].join('\n') + '\n\n' + cite(selected) : faqExcerpt(matches);
    const warning = incomplete || value?.incomplete === true ? '\n\nThe retrieved FAQ sections do not answer every part of your question.' : '';
    return { reply: excerpt + warning, usedFallback: true };
  };
  try { value = JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')); } catch { return fallback(); }
  if (!value || typeof value.answer !== 'string' || value.answer.length > 4000 || !Array.isArray(value.evidence) || !value.evidence.length || value.evidence.length > 8) return fallback();
  const answer = value.answer.trim();
  if (!answer || /\b(?:I|we) (?:have |will |can )?(?:placed|place|reserved|reserve|cancelled|cancel|charged|charge|processed|process)\b/i.test(answer)) return fallback();
  for (const evidence of value.evidence) {
    const quote = typeof evidence === 'string' ? evidence : evidence?.quote;
    if (typeof quote !== 'string') return fallback();
    const text = quote.replace(/^\s*(?:[-*]|\d+\.)\s+/, '');
    const match = matches.find((item) => policyLines(item.content).some((line) => normalize(line) === normalize(text)));
    if (!match) return fallback();
    selected.push({ ...match, quote: policyLines(match.content).find((line) => normalize(line) === normalize(text)) });
  }
  verified = true;
  const quotes = selected.map(({ quote }) => quote).join(' ');
  const sourceFigures = figures(quotes), answerFigures = figures(answer);
  if (sourceFigures.some((figure) => !answerFigures.includes(figure)) || answerFigures.some((figure) => !sourceFigures.includes(figure))) return fallback();
  const sourceUnits = units(quotes), answerUnits = units(answer);
  if (sourceUnits.some((unit) => !answerUnits.includes(unit)) || answerUnits.some((unit) => !sourceUnits.includes(unit))) return fallback();
  if ([...answer.matchAll(/[\w.+-]+@[\w.-]+|https?:\/\/\S+/g)].some(([contact]) => !quotes.includes(contact))) return fallback();
  if (negative.test(quotes) !== negative.test(answer)) return fallback();
  if (conditions.some((condition) => condition.test(quotes) && !condition.test(answer))) return fallback();
  const sourceTokens = new Set(tokenizeFaq(quotes));
  const answerTokens = tokenizeFaq(answer);
  if (!answerTokens.length || answerTokens.filter((token) => sourceTokens.has(token)).length / answerTokens.length < 0.55) return fallback();
  const extra = incomplete || value.incomplete === true ? '\n\nThe retrieved FAQ sections do not answer every part of your question.' : '';
  return { reply: `${answer}${extra}\n\n${cite(selected)}`, usedFallback: false };
}
export function faqSearchQuery(input, history) {
  if (!/\b(it|its|that|those|them|there|instead)\b|^(?:and\b|what if\b|what about\b|how about\b)/i.test(input)) return input;
  const previous = [...history].reverse().find((message) => message.role === 'user');
  return previous ? `${input}\nPrevious question: ${previous.content}`.slice(0, 1000) : input;
}
