import { validVenueData } from '@/lib/workplaces';

export async function GET() {
  const wp =
    process.env.HU_WORKPLACES_API_ROOT?.trim() ||
    process.env.NEXT_PUBLIC_WP_API_URL?.trim() ||
    'https://cms.hizliulasim.com/wp-json/wp/v2';
  try {
    const url = new URL(wp.replace(/(?:\/wp\/v2)?\/?$/u, '') + '/hizliulasim/v1/istanbul-workplaces');
    if (!['https:', 'http:'].includes(url.protocol) || url.search || url.hash || url.username || url.password)
      throw Error('Invalid endpoint');
    // The CMS proxy can serve old REST data past max-age. Share one key per minute.
    url.searchParams.set('window', String(Math.floor(Date.now() / 60_000)));
    const request = () =>
      fetch(url, {
        signal: AbortSignal.timeout(10000),
        cache: 'no-store',
        redirect: 'error',
        headers: { Accept: 'application/json' },
      });
    let response = await request();
    if (response.ok && !response.headers.get('content-type')?.includes('application/json')) {
      // Some transient proxy failures return an HTML page with status 200.
      await response.body?.cancel();
      url.searchParams.set('retry', '1');
      response = await request();
    }
    if (!response.ok) throw Error('CMS request failed');
    const data: unknown = await response.json();
    if (!validVenueData(data)) throw Error('Invalid response');
    return Response.json(
      { version: data.version, updatedAt: data.updatedAt, items: data.items },
      {
        headers: { 'Cache-Control': 'public, max-age=30, s-maxage=120, stale-while-revalidate=30' },
      },
    );
  } catch {
    return Response.json(
      { error: 'İstanbul mekanları şu anda alınamıyor.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
