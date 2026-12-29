import { slugify } from './slugify.ts';
import { normalizeArticleTables } from './articleTables.ts';

export interface TocHeading {
  id: string;
  text: string;
  level: number;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, value: string) => String.fromCharCode(Number(value)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, value: string) => String.fromCharCode(parseInt(value, 16)));
}

function extractHeadingText(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

export function buildArticleContent(html: string, title?: string): { html: string; headings: TocHeading[] } {
  const headings: TocHeading[] = [];
  const usedIds = new Map<string, number>();

  // The template already owns the H1. Preserve distinct content as a section.
  const body = title ? html.replace(/<h1\b([^>]*)>([\s\S]*?)<\/h1\s*>/gi, (_, attrs, content) => {
    const duplicate = extractHeadingText(content) === title.replace(/\s+/g, ' ').trim();
    if (duplicate && !/<(?:a|img|video|audio|svg|iframe)\b/i.test(content)) {
      return /\bid\s*=/i.test(attrs) ? `<span${attrs}></span>` : '';
    }
    return `<h2${attrs}>${content}</h2>`;
  }) : html;

  const transformedHtml = body.replace(/<h([2-6])\b([^>]*)>([\s\S]*?)<\/h\1>/gi, (match, level, attrs, innerHtml) => {
    const text = extractHeadingText(innerHtml);
    if (!text) return match;

    const baseId = slugify(text) || `heading-${headings.length + 1}`;
    const currentCount = usedIds.get(baseId) ?? 0;
    usedIds.set(baseId, currentCount + 1);
    const id = currentCount === 0 ? baseId : `${baseId}-${currentCount + 1}`;

    headings.push({ id, text, level: Number(level) });

    const cleanedAttrs = attrs.replace(/\s*id=(['"])[^'"]*\1/i, '').trim();
    const nextAttrs = cleanedAttrs ? ` ${cleanedAttrs}` : '';

    return `<h${level}${nextAttrs} id="${id}">${innerHtml}</h${level}>`;
  });

  return { html: normalizeArticleTables(transformedHtml), headings };
}
