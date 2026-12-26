import {
  buildFallbackPostEntries,
  buildSitemapGroups,
  type SitemapCategory,
  type SitemapCmsItem,
  type SitemapFallbackPost,
  type SitemapGroup,
} from './sitemapEngine.ts';
import { fetchAllWordPressCategories } from './wordpressCategories.ts';
import { archiveSnapshot } from './archiveSnapshot.ts';
import { dutyPharmacyFinderUrl } from './transit/duty-pharmacies.ts';
import { cityRestaurantsPath, istanbulCityRestaurantsPath } from './city-restaurants.ts';
import { transitFarePath } from './transit/fare-contract.ts';
import { walkingRoutesPath } from './walkingRoutes.ts';

const SITE_URL = 'https://hizliulasim.com';
const API_BASE_URL = 'https://cms.hizliulasim.com/wp-json/wp/v2';
const CMS_FEED_URL = 'https://cms.hizliulasim.com/wp-json/hizliulasim/v1/sitemap-feed';
const REVALIDATE_SECONDS = 3600;

const STATIC_PATHS = [
  '/',
  '/yol-tarifi',
  '/kategoriler',
  '/harita',
  '/gezi',
  walkingRoutesPath,
  '/kesfet',
  '/tuvaletler',
  '/saglik-ocaklari',
  '/atmler',
  '/kargo-teslimat-noktalari',
  '/ucretsiz-wifi-noktalari',
  '/halk-ekmek-bufeleri',
  '/taksi-duraklari',
  '/semt-pazarlari',
  '/yakindaki-kutuphaneler',
  '/yakindaki-kafeler',
  '/calisilabilecek-mekanlar',
  transitFarePath,
  dutyPharmacyFinderUrl,
  '/benzin-istasyonlari',
  cityRestaurantsPath,
  istanbulCityRestaurantsPath,
  '/izmir-rayli-sistemler',
  '/vapur-hatlari',
  '/vapur-hatlari/izmir',
  '/vapur-hatlari/istanbul',
  '/gaziantep-kart',
  '/vapur-hatlari/kocaeli',
  '/otopark-ucretleri',
  '/otopark-ucretleri/istanbul',
  '/iletisim',
  '/gizlilik-politikasi',
  '/cerez-politikasi',
  '/kunye',
];

type SitemapFetch = (
  input: string | URL,
  init?: RequestInit & { next?: { revalidate: number } },
) => Promise<Response>;

async function fetchCategories(fetchImpl: SitemapFetch, apiBaseUrl: string): Promise<SitemapCategory[]> {
  try {
    return await fetchAllWordPressCategories({
      endpoint: `${apiBaseUrl}/categories`,
      fetchImpl,
      requestInit: { next: { revalidate: REVALIDATE_SECONDS } },
    });
  } catch {
    return apiBaseUrl === API_BASE_URL ? archiveSnapshot.categories : [];
  }
}

async function fetchCmsItems(fetchImpl: SitemapFetch, cmsFeedUrl: string): Promise<SitemapCmsItem[] | null> {
  try {
    const response = await fetchImpl(cmsFeedUrl, { next: { revalidate: REVALIDATE_SECONDS } });
    if (!response.ok) return null;
    const feed: { items?: SitemapCmsItem[] } = await response.json();
    if (!Array.isArray(feed.items)) return null;
    // Legacy production feed tagged post_modified_gmt as local time.
    // Only correct this known producer. Updated feeds already emit Z.
    return feed.items.map((item) => cmsFeedUrl === CMS_FEED_URL && item.modified?.endsWith('+03:00')
      ? { ...item, modified: item.modified.slice(0, -6) + 'Z' }
      : item);
  } catch {
    return null;
  }
}

async function fetchFallbackPosts(
  fetchImpl: SitemapFetch,
  apiBaseUrl: string,
): Promise<SitemapFallbackPost[] | null> {
  const posts: SitemapFallbackPost[] = [];
  const perPage = 100;

  for (let page = 1; ; page += 1) {
    try {
      const response = await fetchImpl(
        `${apiBaseUrl}/posts?per_page=${perPage}&page=${page}&_fields=slug,date_gmt,modified_gmt,categories`,
        { next: { revalidate: REVALIDATE_SECONDS } },
      );
      if (!response.ok) return null;
      const batch: SitemapFallbackPost[] = await response.json();
      if (!Array.isArray(batch)) return null;
      if (batch.length === 0) break;
      posts.push(...batch);
      if (batch.length < perPage) break;
    } catch {
      return null;
    }
  }
  return posts;
}

export async function loadSitemapGroups({
  baseUrl = SITE_URL,
  apiBaseUrl = API_BASE_URL,
  cmsFeedUrl = CMS_FEED_URL,
  fetchImpl = fetch,
  getBusCodes,
  getAnkaraBusCodes = async () => [],
  getIzmirBusCodes = async () => [],
  getEskisehirBusSlugs = async () => [],
  getRegionalSlugs,
  minibusPaths,
  getGaziantepBusCodes = async () => [],
  getKonyaBusCodes = async () => [],
  getAdanaBusCodes = async () => [],
  getMetroLineCodes,
}: {
  baseUrl?: string;
  apiBaseUrl?: string;
  cmsFeedUrl?: string;
  fetchImpl?: SitemapFetch;
  getBusCodes: () => Promise<string[]>;
  getAnkaraBusCodes?: () => Promise<string[]>;
  getIzmirBusCodes?: () => Promise<string[]>;
  getEskisehirBusSlugs?: () => Promise<string[]>;
  minibusPaths?: string[];
  getRegionalSlugs?: () => Promise<string[]>;
  getGaziantepBusCodes?: () => Promise<string[]>;
  getKonyaBusCodes?: () => Promise<string[]>;
  getAdanaBusCodes?: () => Promise<string[]>;
  getMetroLineCodes?: () => Promise<string[]>;
}): Promise<SitemapGroup[]> {
  const normalizedApiBaseUrl = apiBaseUrl.replace(/\/+$/, '');
  const [
    categories, cmsFeedItems, busCodes, ankaraBusCodes, izmirBusCodes, eskisehirBusSlugs,
    gaziantepBusCodes, konyaBusCodes, adanaBusCodes, metroLineCodes,
  ] = await Promise.all([
    fetchCategories(fetchImpl, normalizedApiBaseUrl),
    fetchCmsItems(fetchImpl, cmsFeedUrl),
    getBusCodes(),
    getAnkaraBusCodes(),
    getIzmirBusCodes(),
    getEskisehirBusSlugs(),
    getGaziantepBusCodes(),
    getKonyaBusCodes(),
    getAdanaBusCodes(),
    getMetroLineCodes?.().catch(() => undefined),
  ]);

  let cmsItems = cmsFeedItems;
  if (!cmsItems) {
    const posts = await fetchFallbackPosts(fetchImpl, normalizedApiBaseUrl);
    // A failed second page is not a complete feed. Keep all public sections discoverable.
    cmsItems = posts === null && normalizedApiBaseUrl === API_BASE_URL && cmsFeedUrl === CMS_FEED_URL
      ? archiveSnapshot.posts.map(({ url, modified }) => ({ url, modified }))
      : buildFallbackPostEntries({ baseUrl, categories, posts: posts ?? [] });
  }

  return buildSitemapGroups({
    baseUrl,
    staticPaths: STATIC_PATHS,
    minibusPaths,
    regionalSlugs: await getRegionalSlugs?.(),
    includeStopDirectory: true,
    gaziantepBusCodes,
    categories,
    cmsItems,
    busCodes,
    ankaraBusCodes,
    izmirBusCodes,
    eskisehirBusSlugs,
    konyaBusCodes,
    adanaBusCodes,
    metroLineCodes,
  });
}
