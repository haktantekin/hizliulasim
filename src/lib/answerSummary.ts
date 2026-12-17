import { normalizeArticleLinks } from './normalizeArticleLinks.ts';

const PARAGRAPH_PATTERN = /<p\b[^>]*>[\s\S]*?<\/p>/gi;
const SHORT_ANSWER = /^kısa cevap\s*[:\-–—]\s*/i;

function paragraphText(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&#(?:x([0-9a-f]+)|(\d+));/gi, (_match, hex: string, decimal: string) => {
      const codePoint = Number.parseInt(hex || decimal, hex ? 16 : 10);
      return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function withoutParagraph(contentHtml: string, index: number, paragraph: string): string {
  return contentHtml.slice(0, index) + contentHtml.slice(index + paragraph.length);
}

// Some guides introduce the same route twice. Limit this to the lead, never
// remove links, media, named anchors or paragraphs further down the page.
function compactLead(html: string, answer: string): string {
  const summary = paragraphText(answer).replace(SHORT_ANSWER, '');
  if (summary.length < 40) return html;
  return html.replace(/^(\s*)(<p\b[^>]*>[\s\S]*?<\/p>)/i, (match, space, paragraph) => {
    if (/<(?!\/?(?:p|b|strong|i|em)\b)|\sid\s*=/i.test(paragraph)) return match;
    const text = paragraphText(paragraph).replace(SHORT_ANSWER, '');
    if (text === summary) return space;

    // Legacy “nasıl gidilir sorusunun … cevabı” intros often repeat a transfer
    // verbatim but still include a useful last step. Keep the full directions.
    if (!/nasıl gidilir sorusunun .*?cevabı/iu.test(text) || !text.includes('aktarma')) return match;
    const words = summary.split(' ');
    for (let i = 0; i + 8 <= words.length; i++) {
      if (text.includes(words.slice(i, i + 8).join(' '))) {
        return space + '<details class="mb-4"><summary class="cursor-pointer py-3 font-semibold text-brand-soft-blue">Aktarma ayrıntıları</summary>'
          + paragraph + '</details>';
      }
    }
    return match;
  });
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanExcerpt(excerpt: string): string {
  return excerpt
    .replace(/\s*\[(?:&hellip;|&#8230;|…|\.\.\.)\]\s*$/i, '')
    .trim();
}

export function extractAnswerSummary(contentHtml: string, excerpt: string, activeLines?: ReadonlySet<string>) {
  contentHtml = normalizeArticleLinks(contentHtml, activeLines);
  const paragraphs = [...contentHtml.matchAll(PARAGRAPH_PATTERN)];
  const explicit = paragraphs.find((match) =>
    SHORT_ANSWER.test(paragraphText(match[0])),
  );
  const selected = explicit ?? paragraphs.find((match) => paragraphText(match[0]).length >= 40);

  if (selected && selected.index !== undefined) {
    return {
      summaryHtml: selected[0],
      contentHtml: compactLead(withoutParagraph(contentHtml, selected.index, selected[0]), selected[0]),
    };
  }

  const fallback = cleanExcerpt(excerpt);
  return {
    summaryHtml: fallback === '' ? '' : `<p>${escapeHtml(fallback)}</p>`,
    contentHtml,
  };
}
