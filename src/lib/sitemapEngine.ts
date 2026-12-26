import { regions } from './regional.ts';
import { getContentRedirect } from './contentRedirects.ts';
import { istanbulLineSlug, type StopGroup } from './busDirectory.ts';
import { ADANA_BUS_PATH, adanaBusLinePath, isAdanaBusCode } from './adanaBus.ts';
import { ANKARA_BUS_PATH, ankaraBusLinePath, isEgoLineCode } from './egoBus.ts';
import { IZMIR_BUS_PATH, isEshotLineCode, izmirBusLinePath } from './eshotBus.ts';
import { ESKISEHIR_BUS_PATH, eskisehirBusLinePath, isEskisehirLineSlug } from './eskisehirBus.ts';
import { KONYA_BUS_PATH, isKonyaBusCode, konyaBusLinePath } from './konyaBus.ts';
import { metroLinePath } from './metroRoutes.ts';
import { ankaraMinibusDistricts, ankaraMinibusLines } from './ankaraMinibus.ts';
import { izmirMinibusDistricts, izmirMinibusLines } from './izmirMinibus.ts';
import { walkingRouteCities, walkingRouteCityPath, walkingRoutesPath, walkingRoutesSlug } from './walkingRoutes.ts';

export type SitemapCategory = {
  id: number;
  slug: string;
  parent: number;
  count: number;
};

export type SitemapCmsItem = {
  url: string;
  modified?: string;
  type?: 'post' | 'page';
};

export type SitemapEntry = {
  url: string;
  lastModified?: string;
};

export type SitemapGroup = {
  name: string;
  entries: SitemapEntry[];
  lastModified?: string;
};

export type SitemapFallbackPost = {
  slug: string;
  date_gmt?: string;
  modified_gmt?: string;
  modified?: string;
  categories: number[];
};

const LEGACY_ROOTS = new Set(['blog', 'nasil-giderim']);

function normalizeBaseUrl(baseUrl: string): URL {
  const parsed = new URL(baseUrl);
  parsed.protocol = 'https:';
  parsed.hostname = parsed.hostname.replace(/^www\./i, '');
  parsed.pathname = '/';
  parsed.search = '';
  parsed.hash = '';
  return parsed;
}

function normalizeCanonicalUrl(rawUrl: string, baseUrl: string): string | null {
  try {
    const base = normalizeBaseUrl(baseUrl);
    const parsed = new URL(rawUrl, base);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    if (parsed.hostname.replace(/^www\./i, '').toLowerCase() !== base.hostname.toLowerCase()) return null;

    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments[0] && LEGACY_ROOTS.has(segments[0].toLocaleLowerCase('tr-TR'))) return null;

    let pathname = parsed.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') || '/';
    pathname = getContentRedirect(pathname) ?? pathname;
    if (pathname.split('/').some((s) => LEGACY_ROOTS.has(s.toLowerCase()))) return null;
    if (segments[0] === walkingRoutesSlug && pathname !== walkingRoutesPath) {
      const city = walkingRouteCities.find(({ slug, cmsSlug }) => segments[1] === slug || segments[1] === cmsSlug);
      if (!city || segments.length > 3) return null;
      const cityPath = walkingRouteCityPath(city.slug);
      pathname = segments[2] ? `${cityPath}/${segments[2]}` : cityPath;
    }
    return pathname === '/' ? base.origin : `${base.origin}${pathname}`;
  } catch {
    return null;
  }
}

function toIsoDate(value?: string): string | undefined {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : undefined;
}

function latestDate(values: Array<string | undefined>): string | undefined {
  return values.filter((value): value is string => Boolean(value)).sort().at(-1);
}

function firstPathSegment(url: string): string {
  return new URL(url).pathname.split('/').filter(Boolean)[0] || 'static';
}

function categoryPath(category: SitemapCategory, categoriesById: Map<number, SitemapCategory>): string | null {
  if (!category.parent) return `/${category.slug}`;
  const parent = categoriesById.get(category.parent);
  return parent ? `/${parent.slug}/${category.slug}` : null;
}

export function buildFallbackPostEntries({
  baseUrl,
  categories,
  posts,
}: {
  baseUrl: string;
  categories: SitemapCategory[];
  posts: SitemapFallbackPost[];
}): SitemapCmsItem[] {
  const categoryById = new Map(categories.map((category) => [category.id, category]));

  return posts.flatMap((post): SitemapCmsItem[] => {
    // WP REST returns modified_gmt in UTC without the timezone designator.
    const gmt = post.date_gmt && post.modified_gmt && post.date_gmt > post.modified_gmt
      ? post.date_gmt : post.modified_gmt;
    const modified = gmt && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(gmt)
      ? toIsoDate(gmt + 'Z')
      : toIsoDate([gmt, post.modified].find((value) => value && /(?:Z|[+-]\d\d:\d\d)$/.test(value)));
    const assignedIds = new Set(post.categories);
    const assignedChildren = categories
      .filter((category) => category.parent && assignedIds.has(category.id) && categoryById.has(category.parent))
      .sort((a, b) => a.id - b.id);
    const child = assignedChildren[0];
    if (child) {
      const parent = categoryById.get(child.parent);
      if (!parent) return [];
      return [{
        url: `${normalizeBaseUrl(baseUrl).origin}/${parent.slug}/${child.slug}/${post.slug}`,
        modified,
      }];
    }

    const root = categories
      .filter((category) => !category.parent && assignedIds.has(category.id))
      .sort((a, b) => a.id - b.id)[0];
    return root ? [{
      url: `${normalizeBaseUrl(baseUrl).origin}/${root.slug}/${post.slug}`,
      modified,
    }] : [];
  });
}

export function buildSitemapGroups({
  baseUrl,
  staticPaths,
  includeStopDirectory = false,
  categories,
  cmsItems,
  busCodes,
  ankaraBusCodes = [],
  izmirBusCodes = [],
  eskisehirBusSlugs = [],
  minibusPaths = [],
  regionalSlugs = [],
  gaziantepBusCodes = [],
  konyaBusCodes = [],
  adanaBusCodes = [],
  metroLineCodes,
}: {
  baseUrl: string;
  staticPaths: string[];
  includeStopDirectory?: boolean;
  categories: SitemapCategory[];
  cmsItems: SitemapCmsItem[];
  busCodes: string[];
  ankaraBusCodes?: string[];
  izmirBusCodes?: string[];
  eskisehirBusSlugs?: string[];
  minibusPaths?: string[];
  regionalSlugs?: string[];
  gaziantepBusCodes?: string[];
  konyaBusCodes?: string[];
  adanaBusCodes?: string[];
  metroLineCodes?: string[];
}): SitemapGroup[] {
  const staticUrls = new Set(
    staticPaths
      .map((path) => normalizeCanonicalUrl(path, baseUrl))
      .filter((url): url is string => Boolean(url)),
  );
  const records = new Map<string, SitemapEntry & { group: string }>();

  // Only the active route catalogues own detail URLs. WP also contains retired lines.
  const busPaths = new Set(['/otobus-hatlari', ANKARA_BUS_PATH, '/otobus-hatlari/istanbul', IZMIR_BUS_PATH]);
  for (const code of busCodes) {
    const slug = istanbulLineSlug(code);
    if (slug) busPaths.add('/otobus-hatlari/' + slug);
  }
  for (const code of ankaraBusCodes) {
    if (isEgoLineCode(code)) busPaths.add(ankaraBusLinePath(code));
  }
  for (const code of izmirBusCodes) {
    if (isEshotLineCode(code)) busPaths.add(izmirBusLinePath(code));
  }
  for (const slug of eskisehirBusSlugs) {
    if (isEskisehirLineSlug(slug)) {
      busPaths.add(ESKISEHIR_BUS_PATH);
      busPaths.add(eskisehirBusLinePath(slug));
    }
  }
  for(const city of regions) busPaths.add(city.href);
  for(const slug of regionalSlugs) if(/^[a-z0-9-]+$/.test(slug)) busPaths.add('/otobus-hatlari/kocaeli/'+slug);
  for (const code of gaziantepBusCodes) {
    if (/^[a-z0-9-]+$/i.test(code)) {
      busPaths.add('/otobus-hatlari/gaziantep');
      busPaths.add('/otobus-hatlari/gaziantep/' + code.toLowerCase());
    }
  }
  for (const code of konyaBusCodes) {
    if (isKonyaBusCode(code)) {
      busPaths.add(KONYA_BUS_PATH);
      busPaths.add(konyaBusLinePath(code));
    }
  }
  for (const code of adanaBusCodes) {
    if (isAdanaBusCode(code)) {
      busPaths.add(ADANA_BUS_PATH);
      busPaths.add(adanaBusLinePath(code));
    }
  }

  const addEntry = (rawUrl: string, group: string, modified?: string) => {
    const url = normalizeCanonicalUrl(rawUrl, baseUrl);
    if (!url) return;
    const path = new URL(url).pathname;
    if (path.startsWith('/otobus-hatlari/') && !busPaths.has(path)) return;
    if (path.startsWith('/otobus-duraklari/')) return;
    const lastModified = toIsoDate(modified);
    const existing = records.get(url);
    records.set(url, {
      url,
      group: existing?.group || group,
      ...(latestDate([existing?.lastModified, lastModified])
        ? { lastModified: latestDate([existing?.lastModified, lastModified]) }
        : {}),
    });
  };

  for (const url of staticUrls) addEntry(url, 'static');

  const metroPaths = metroLineCodes && new Set(metroLineCodes.map(metroLinePath));
  const normalizedCmsItems = cmsItems.flatMap((item) => {
    const url = normalizeCanonicalUrl(item.url, baseUrl);
    if (!url || (item.type === 'page' && !staticUrls.has(url))) return [];
    const parsed = new URL(url);
    if (parsed.pathname.startsWith('/otobus-hatlari/') && !busPaths.has(parsed.pathname)) return [];
    if (parsed.pathname.startsWith('/otobus-duraklari/')) return [];
    const metroCode = parsed.pathname.match(/^\/rayli-sistemler\/([a-z0-9-]+)$/i)?.[1];
    if (metroCode) {
      const path = metroLinePath(metroCode);
      if (metroPaths && !metroPaths.has(path)) return [];
      return [{ url: `${parsed.origin}${path}`, modified: item.modified }];
    }
    return [{ url, modified: item.modified }];
  });
  for (const item of normalizedCmsItems) {
    addEntry(item.url, staticUrls.has(item.url) ? 'static' : firstPathSegment(item.url), item.modified);
  }

  const categoriesById = new Map(categories.map((category) => [category.id, category]));
  for (const category of categories.filter((item) => item.count > 0)) {
    const path = categoryPath(category, categoriesById);
    if (!path) continue;
    // Only the destination category owns its archive and modification timestamp.
    if (getContentRedirect(path)) continue;
    const url = normalizeCanonicalUrl(path, baseUrl);
    if (!url) continue;
    const categoryLastModified = latestDate(
      normalizedCmsItems
        .filter((item) => item.url.startsWith(`${url}/`))
        .map((item) => toIsoDate(item.modified)),
    );
    addEntry(url, firstPathSegment(url), categoryLastModified);
  }

  for (const path of busPaths) addEntry(path, 'otobus-hatlari');
  addEntry('/minibus-hatlari', 'minibus-hatlari');
  for (const path of minibusPaths) {
    if (/^[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(path)) addEntry('/minibus-hatlari/' + path, 'minibus-hatlari');
  }
  addEntry('/minibus-hatlari/istanbul', 'minibus-hatlari');
  addEntry('/minibus-hatlari/ankara', 'minibus-hatlari');
  for (const { slug } of [...ankaraMinibusDistricts, ...ankaraMinibusLines]) {
    addEntry('/minibus-hatlari/ankara/' + slug, 'minibus-hatlari');
  }
  addEntry('/minibus-hatlari/izmir', 'minibus-hatlari');
  for (const { slug } of [...izmirMinibusDistricts, ...izmirMinibusLines]) {
    addEntry('/minibus-hatlari/izmir/' + slug, 'minibus-hatlari');
  }
  if (includeStopDirectory) addEntry('/otobus-duraklari', 'otobus-duraklari');

  addEntry('/rayli-sistemler', 'rayli-sistemler');
  for (const path of metroPaths ?? []) addEntry(path, 'rayli-sistemler');

  const grouped = new Map<string, SitemapEntry[]>();
  for (const { group, ...entry } of records.values()) {
    if (!grouped.has(group)) grouped.set(group, []);
    grouped.get(group)!.push(entry);
  }

  return [...grouped.entries()]
    .map(([name, entries]): SitemapGroup => {
      entries.sort((a, b) => a.url.localeCompare(b.url));
      const lastModified = latestDate(entries.map((entry) => entry.lastModified));
      return { name, entries, ...(lastModified ? { lastModified } : {}) };
    })
    .filter((group) => group.entries.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function buildStopSitemap(baseUrl: string, groups: readonly StopGroup[]): SitemapEntry[] {
  const origin = normalizeBaseUrl(baseUrl).origin;
  // One URL per validated directory record. Package generation is not a per-stop edit.
  const entries = [{ url: origin + '/otobus-duraklari' }];
  for (const { href, stops } of groups) {
    entries.push({ url: origin + href });
    for (const stop of stops) entries.push({ url: origin + stop.href });
  }
  return entries;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function serializeUrlSet(entries: SitemapEntry[]): string {
  const rows = entries.map((entry) => [
    '  <url>',
    `    <loc>${escapeXml(entry.url)}</loc>`,
    ...(entry.lastModified ? [`    <lastmod>${escapeXml(entry.lastModified)}</lastmod>`] : []),
    '  </url>',
  ].join('\n'));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`;
}

export function serializeSitemapIndex(groups: SitemapGroup[], baseUrl: string): string {
  const origin = normalizeBaseUrl(baseUrl).origin;
  const rows = groups.map((group) => [
    '  <sitemap>',
    `    <loc>${escapeXml(`${origin}/sitemaps/${encodeURIComponent(group.name)}.xml`)}</loc>`,
    ...(group.lastModified ? [`    <lastmod>${escapeXml(group.lastModified)}</lastmod>`] : []),
    '  </sitemap>',
  ].join('\n'));
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</sitemapindex>\n`;
}
