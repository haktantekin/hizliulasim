import { getIstanbulLines, getStopGroups } from '@/services/bus-directory';
import { getEgoBusLines } from '@/services/ego-bus';
import { getEshotBusLines } from '@/services/eshot-bus';
import { getMetroLineCodes } from '@/services/metro';
import { loadSitemapGroups } from '@/lib/sitemapData';
import { buildStopSitemap, serializeUrlSet, type SitemapEntry } from '@/lib/sitemapEngine';

export const revalidate = 3600;

function requireCodes(lines: readonly { code: string }[]) {
  if (!lines.length) throw new Error('Bus directory unavailable');
  return lines.map(({ code }) => code);
}

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!name.endsWith('.xml')) {
    return new Response('Not found', { status: 404 });
  }

  const groupName = name.slice(0, -4);
  let entries: SitemapEntry[];
  try {
    if (groupName === 'otobus-duraklari') {
      entries = buildStopSitemap('https://hizliulasim.com', await getStopGroups());
    } else {
      const groups = await loadSitemapGroups({
        getBusCodes: async () => groupName === 'otobus-hatlari'
          ? requireCodes((await getIstanbulLines()).lines) : [],
        ...(groupName === 'otobus-hatlari' && {
          getAnkaraBusCodes: async () => requireCodes(await getEgoBusLines()),
          getIzmirBusCodes: async () => requireCodes(await getEshotBusLines()),
        }),
        ...(groupName === 'rayli-sistemler' && { getMetroLineCodes }),
      });
      const group = groups.find((item) => item.name === groupName);
      if (!group) return new Response('Not found', { status: 404 });
      entries = group.entries;
    }
  } catch {
    // Do not replace a good sitemap with a cached, empty catalogue during an outage.
    return new Response('Sitemap temporarily unavailable', {
      status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '300' },
    });
  }

  return new Response(serializeUrlSet(entries), {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
    },
  });
}
