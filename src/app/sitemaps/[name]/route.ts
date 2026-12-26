import { getIstanbulLines, getStopGroups } from '@/services/bus-directory';
import { getEgoBusLines } from '@/services/ego-bus';
import { getEshotBusLines } from '@/services/eshot-bus';
import { getEskisehirBusLines } from '@/services/eskisehir-bus';
import { catalog } from '@/services/regional';
import { getGaziantepSitemapCodes } from '@/services/gaziantep';
import { getKonyaBusSitemapCodes } from '@/services/konya-bus';
import { getAdanaBusSitemapCodes } from '@/services/adana-bus';
import { getMetroLineCodes } from '@/services/metro';
import { minibusPaths } from '@/services/cityMinibuses';
import { fetchMinibusLines, fetchMinibusDistricts } from '@/services/minibus';
import { istanbulMinibusPaths } from '@/lib/minibusDirectory';
import { loadSitemapGroups } from '@/lib/sitemapData';
import { lineAlternatives } from '@/lib/istanbulLineAlternatives';
import { buildStopSitemap, serializeUrlSet, type SitemapEntry } from '@/lib/sitemapEngine';

export const revalidate = 3600;

function requireCodes(codes: string[]) {
  if (!codes.length) throw new Error('Bus directory unavailable');
  return codes;
}

async function allMinibusPaths() {
  const [provinces, districts, lines] = await Promise.all([
    minibusPaths(), fetchMinibusDistricts(), fetchMinibusLines(),
  ]);
  return [...provinces, ...istanbulMinibusPaths(districts, lines)];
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
        minibusPaths: groupName === 'minibus-hatlari' ? await allMinibusPaths() : [],
        getBusCodes: async () => groupName === 'otobus-hatlari'
          ? [...requireCodes((await getIstanbulLines()).lines.map(({ code }) => code)),
            ...lineAlternatives.map(({ code }) => code)] : [],
        ...(groupName === 'otobus-hatlari' && {
          getAnkaraBusCodes: async () => requireCodes((await getEgoBusLines()).map(({ code }) => code)),
          getIzmirBusCodes: async () => requireCodes((await getEshotBusLines()).map(({ code }) => code)),
          getEskisehirBusSlugs: async () => requireCodes((await getEskisehirBusLines()).map(({ slug }) => slug)),
          getRegionalSlugs: async ()=>(await catalog('kocaeli')).lines.map(l=>l.slug),
          getGaziantepBusCodes: getGaziantepSitemapCodes,
          getKonyaBusCodes: getKonyaBusSitemapCodes,
          getAdanaBusCodes: getAdanaBusSitemapCodes,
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
