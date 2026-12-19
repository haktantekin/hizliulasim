import TurndownService from 'turndown';

const ignore = new Set(['SCRIPT', 'STYLE', 'FORM', 'IFRAME', 'NOSCRIPT', 'NAV', 'BUTTON', 'SVG',
  'IMG', 'VIDEO', 'AUDIO', 'OBJECT', 'EMBED', 'TEMPLATE']);

export function articleMarkdown(html: string, canonical: string) {
  const md = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-' });
  md.addRule('public-link', {
    filter: 'a',
    replacement: (label, node) => {
      const href = node.getAttribute('href');
      if (!href || !label) return label;
      try {
        const url = new URL(href, canonical);
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return label;
        return '[' + label + '](' + url.href.replace(/\(/g, '%28').replace(/\)/g, '%29') + ')';
      } catch {
        return label;
      }
    },
  });
  // Reuse cells from the first pass instead of parsing each timetable cell a second time.
  const cells = new WeakMap<Element, string>();
  md.addRule('timetable-cell', {
    filter: ['td', 'th'],
    replacement: (content, node) => {
      cells.set(node, content.trim().replace(/\s+/g, ' ').replace(/\|/g, '\\|'));
      return '';
    },
  });
  md.addRule('timetable', {
    filter: 'table',
    replacement: (_, node) => {
      const rows = Array.from(node.querySelectorAll('tr:not([hidden])'), row =>
        Array.from(row.querySelectorAll('td, th'), cell => cells.get(cell) ?? ''));
      const width = Math.max(0, ...rows.map(row => row.length));
      if (!width) return '';
      if (!node.querySelector('tr')?.querySelector('th')) rows.unshift(Array(width).fill(''));
      rows.splice(1, 0, Array(width).fill('---'));
      const caption = node.querySelector('caption')?.textContent?.trim();
      return '\n\n' + (caption ? caption + '\n\n' : '') + rows.map(row =>
        '| ' + Array.from({ length: width }, (_, i) => row[i] ?? '').join(' | ') + ' |').join('\n') + '\n\n';
    },
  });
  md.addRule('ignore', {
    filter: node => ignore.has(node.nodeName) || node.hasAttribute('hidden'),
    replacement: () => '',
  });
  return md.turndown(html.replace(/\[map\]/gi, ''));
}
