import type { BlogPost, WPPost } from '../types/WordPress';

const author = { name: 'Haktan Tekin', url: 'https://haktantekin.com' };

export function articleAuthor(account: BlogPost['author']) {
  if (account.id !== 1) return undefined;
  const name = account.name.trim().toLocaleLowerCase('tr-TR');
  return name === 'haktan' || name === 'haktan tekin' ? author : undefined;
}

function wpGmt(value: string | undefined): string | undefined {
  if (!value || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ?$/.test(value)) return;
  const iso = value.replace(/Z$/, '') + 'Z';
  const time = Date.parse(iso);
  if (Number.isFinite(time) && new Date(time).toISOString().replace('.000Z', 'Z') === iso) return iso;
}

export function articleDates(post: Pick<WPPost, 'date' | 'date_gmt' | 'modified_gmt'>) {
  const published = wpGmt(post.date_gmt);
  const modified = wpGmt(post.modified_gmt);
  // A scheduled post may have been edited for the last time before it went live.
  return {
    publishedAt: published ?? post.date,
    modifiedAt: published && modified && modified > published ? modified : undefined,
  };
}

const istanbulTime = new Intl.DateTimeFormat('tr-TR', {
  timeZone: 'Europe/Istanbul',
  day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export function articleDateText(value: string): string {
  // The legacy date field is a local wall time. Never reinterpret it in the server's timezone.
  if (!/(Z|[+-]\d\d:\d\d)$/.test(value)) return value.slice(0, 16).replace('T', ' ');
  return istanbulTime.format(new Date(value));
}

export function articleTitle(value: string): string {
  const title = value.replace(/\s*\|\s*Hızlı Ulaşım\s*$/iu, '').trim();
  // Keep shorter titles unchanged. In the 20 px Arial audit, all mode-list
  // titles longer than 53 characters exceeded the preview width with the brand.
  if (title.length <= 53) return title;
  // Only remove a trailing list of travel modes. Keep place names and directions intact.
  return title.replace(/(nasıl gidilir\?)\s+(?:(?:metro|metrobüs|marmaray|otobüs|tramvay|vapur|minibüs|tren|araç)(?:le|la)?(?:,?\s+(?:ve\s+)?|$)){2,}$/iu, '$1');
}

export function guideName(title: string): string {
  return title.replace(/(?:['’](?:a|e|ya|ye|na|ne))?\s+(?:nasıl gidilir|yol tarifi)(?:[\s?:,–—-].*)?$/iu, '').trim() || title;
}
